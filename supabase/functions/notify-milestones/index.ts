import { rejectUntrustedJobCaller } from "../_shared/auth/cronGuard.ts";
// Nightly milestone sweep — fires push + in-app notification when a user
// crosses a realized-profit or portfolio-value threshold for the first time.
// Idempotent via UNIQUE(user_id, milestone_key) on public.user_milestones.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";
import { startJobRun, must, LookupFailedError, createPushBatcher } from "../_shared/notifications/jobRun.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

type Threshold = { key: string; inr: number; label: string };

// Realized profit (lifetime sum of paper_trades.pnl, in account rupees).
const PROFIT_THRESHOLDS: Threshold[] = [
  { key: "profit_1k",  inr: 1_000,     label: "₹1,000 in profits" },
  { key: "profit_10k", inr: 10_000,    label: "₹10,000 in profits" },
  { key: "profit_1L",  inr: 1_00_000,  label: "₹1 Lakh in profits" },
  { key: "profit_10L", inr: 10_00_000, label: "₹10 Lakh in profits" },
];

// Portfolio value (cash + open positions). Accounts start with ₹1 crore of practice
// cash, so only values above that are something the user achieved.
const PORTFOLIO_THRESHOLDS: Threshold[] = [
  { key: "portfolio_125L", inr: 1_25_00_000, label: "₹1.25 Crore portfolio" },
  { key: "portfolio_150L", inr: 1_50_00_000, label: "₹1.5 Crore portfolio" },
  { key: "portfolio_2Cr",  inr: 2_00_00_000, label: "₹2 Crore portfolio" },
  { key: "portfolio_5Cr",  inr: 5_00_00_000, label: "₹5 Crore portfolio" },
];

// USD→INR for milestone valuation. Never substitutes a hardcoded rate:
// live sources first, then a cached rate no older than RATE_MAX_AGE_MS,
// otherwise "unavailable" and USD-dependent evaluation is deferred.
const RATE_MAX_AGE_MS = 6 * 60 * 60_000;
const RATE_CACHE_KEY = "usd_inr_rate";
const RATE_SOURCES: { name: string; url: string; parse: (d: any) => unknown }[] = [
  { name: "open.er-api.com", url: "https://open.er-api.com/v6/latest/USD", parse: (d) => d?.rates?.INR },
  { name: "fawazahmed0/currency-api", url: "https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.json", parse: (d) => d?.usd?.inr },
];

interface RateInfo {
  status: "live" | "cached" | "unavailable";
  rate: number | null; source: string | null; fetched_at: string | null;
  age_seconds: number | null; errors: string[];
}

async function getUsdInr(supabase: any, opts: { simulateLiveFailure?: boolean; nowMs?: number } = {}): Promise<RateInfo> {
  const errors: string[] = [];
  const now = opts.nowMs ?? Date.now();
  if (!opts.simulateLiveFailure) {
    for (const src of RATE_SOURCES) {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 5000);
      try {
        const r = await fetch(src.url, { signal: ctl.signal });
        if (!r.ok) { errors.push(`${src.name}: HTTP ${r.status}`); continue; }
        const rate = Number(src.parse(await r.json()));
        if (!(rate > 50 && rate < 200)) { errors.push(`${src.name}: implausible rate ${rate}`); continue; }
        const fetched_at = new Date(now).toISOString();
        const { error } = await supabase.from("system_settings")
          .upsert({ key: RATE_CACHE_KEY, value: { rate, source: src.name, fetched_at }, updated_at: fetched_at });
        if (error) errors.push(`cache write: ${error.message}`);
        return { status: "live", rate, source: src.name, fetched_at, age_seconds: 0, errors };
      } catch (e) {
        errors.push(`${src.name}: ${String(e).slice(0, 120)}`);
      } finally { clearTimeout(t); }
    }
  } else errors.push("live sources skipped (simulated failure)");

  const { data, error } = await supabase.from("system_settings").select("value").eq("key", RATE_CACHE_KEY).maybeSingle();
  if (error) errors.push(`cache read: ${error.message}`);
  const v = data?.value;
  const rate = Number(v?.rate);
  const ts = v?.fetched_at ? Date.parse(v.fetched_at) : NaN;
  if (rate > 50 && rate < 200 && Number.isFinite(ts)) {
    const age = now - ts;
    if (age >= 0 && age <= RATE_MAX_AGE_MS) {
      return { status: "cached", rate, source: `cache:${v.source}`, fetched_at: v.fetched_at, age_seconds: Math.round(age / 1000), errors };
    }
    errors.push(`cached rate too old (${Math.round(age / 60000)} min > ${RATE_MAX_AGE_MS / 60000} min)`);
  } else if (!error) errors.push("no cached rate");
  return { status: "unavailable", rate: null, source: null, fetched_at: v?.fetched_at ?? null, age_seconds: Number.isFinite(ts) ? Math.round((now - ts) / 1000) : null, errors };
}

const PAGE = 500;
const JOB = "notify-milestones";
// Trades newer than this are left for the next run so a late-committing insert
// with an earlier created_at can never fall behind the checkpoint.
const SETTLE_MS = 5 * 60_000;

Deno.serve(async (req) => {
  // Scheduler/backend-only job: reject anonymous and ordinary signed-in callers.
  if (req.method !== "OPTIONS") {
    const denied = await rejectUntrustedJobCaller(req, corsHeaders);
    if (denied) return denied;
  }
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), {
    status, headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

  const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
  const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const supabase = createClient(SUPABASE_URL, SERVICE_ROLE);
  let reqBody: any = {};
  try { reqBody = await req.json(); } catch { /* cron sends {} */ }
  const dryRun = reqBody?.dry_run === true;

  const run = await startJobRun(supabase, JOB, { dry_run: dryRun });
  const c = run.counters;
  let fired = 0, pushFailed = 0;
  const batcher = createPushBatcher(supabase, c, "notify-milestones");

  // Records every threshold the user passed, but announces only the highest one.
  // Rows go in first (race-safe via UNIQUE). If the push then fails, the announced
  // row is removed so the next run retries instead of losing it.
  const fire = async (uid: string, passed: Threshold[], value: number, emoji: string) => {
    if (!passed.length) return;
    c.records_processed++;
    if (dryRun) { c.notifications_queued++; return; }
    const t = passed[passed.length - 1];
    const { data: added, error: insErr } = await supabase
      .from("user_milestones")
      .upsert(passed.map((p) => ({ user_id: uid, milestone_key: p.key, value_inr: value })),
        { onConflict: "user_id,milestone_key", ignoreDuplicates: true })
      .select("milestone_key");
    if (insErr) throw new LookupFailedError("user_milestones insert", insErr);
    if (!added?.some((row) => row.milestone_key === t.key)) return; // already fired elsewhere
    await batcher.add({
      user_ids: [uid],
      title: `${emoji} Milestone unlocked!`,
      body: `You crossed ${t.label}. Keep going!`,
      // Settings lists milestones under "SIP & portfolio" (sip_updates).
      category: "sip_update",
      ignore_daily_cap: true,
      data: {
        type: "milestone",
        milestone_key: t.key,
        value_inr: String(value),
        dedupe_key: `milestone:${t.key}`,
        url: "/portfolio",
      },
    }, async (ok) => {
      if (ok) { fired++; return; }
      pushFailed++;
      console.error(`[notify-milestones] push failed for ${uid}/${t.key}`);
      await supabase.from("user_milestones").delete().eq("user_id", uid).eq("milestone_key", t.key);
    });
  };

  try {
    const rateInfo = await getUsdInr(supabase, {
      simulateLiveFailure: dryRun && reqBody?.simulate_rate_failure === true,
      nowMs: dryRun && reqBody?.simulate_now ? Date.parse(String(reqBody.simulate_now)) : undefined,
    });
    const usdInr = rateInfo.rate; // null => USD-dependent evaluation is deferred
    let deferredProfit = 0, deferredPortfolio = 0;

    // ── Profit milestones: incremental. Only users with trades since the last
    // successful checkpoint; their totals are summed in the database.
    const cp = must("checkpoint read", await supabase
      .from("notification_job_checkpoints").select("cursor_at").eq("job", JOB).maybeSingle()) as any;
    const since: string | null = cp?.cursor_at ?? null;
    const until = new Date(Date.now() - SETTLE_MS).toISOString();
    let after: string | null = null, profitPages = 0, profitUsers = 0;
    for (;;) {
      const rows = must("milestone_profit_candidates", await supabase.rpc("milestone_profit_candidates", {
        p_since: since, p_until: until, p_after: after, p_limit: PAGE,
      })) as any[];
      if (!rows.length) break;
      profitPages++;
      for (const r of rows) {
        profitUsers++;
        const existing = new Set<string>(r.existing_keys || []);
        const usdPart = Number(r.realized_usd) || 0;
        if (usdPart !== 0 && usdInr === null) { deferredProfit++; continue; }
        const realized = (Number(r.realized_native) || 0) + usdPart * (usdInr ?? 0);
        await fire(r.user_id, PROFIT_THRESHOLDS.filter((t) => realized >= t.inr && !existing.has(t.key)), realized, "💰");
      }
      after = rows[rows.length - 1].user_id;
      if (rows.length < PAGE) break;
    }

    // ── Portfolio-value milestones: values move with prices for every holder,
    // so all portfolios are evaluated — but summed per user in the database,
    // keyset-paged, never as raw rows.
    after = null;
    let portfolioPages = 0, portfolioUsers = 0;
    for (;;) {
      const rows = must("milestone_portfolio_candidates", await supabase.rpc("milestone_portfolio_candidates", {
        p_after: after, p_limit: PAGE,
      })) as any[];
      if (!rows.length) break;
      portfolioPages++;
      for (const r of rows) {
        portfolioUsers++;
        const existing = new Set<string>(r.existing_keys || []);
        const usdPart = (Number(r.bal_usd) || 0) + (Number(r.pos_usd) || 0);
        if (usdPart !== 0 && usdInr === null) { deferredPortfolio++; continue; }
        const value = (Number(r.bal_native) || 0) + (Number(r.pos_native) || 0) + usdPart * (usdInr ?? 0);
        await fire(r.user_id, PORTFOLIO_THRESHOLDS.filter((t) => value >= t.inr && !existing.has(t.key)), value, "🏆");
      }
      after = rows[rows.length - 1].user_id;
      if (rows.length < PAGE) break;
    }

    await batcher.flush(); // must precede the checkpoint decision (pushFailed)
    c.records_examined = profitUsers + portfolioUsers;
    c.recipients_found = c.records_processed;
    const extra = { since, until, profit_users: profitUsers, profit_pages: profitPages, portfolio_users: portfolioUsers, portfolio_pages: portfolioPages, fired, push_failed: pushFailed, send_push_calls: batcher.calls,
      exchange_rate: rateInfo, deferred_usd_profit_users: deferredProfit, deferred_usd_portfolio_users: deferredPortfolio };
    // Deferred profit users would fall out of the incremental window, so the
    // checkpoint also holds when any were deferred.
    const advance = !dryRun && pushFailed === 0 && deferredProfit === 0;

    // Advance the checkpoint only after a fully successful pass. Failed pushes
    // were un-recorded above, but their users would not reappear in the next
    // incremental window, so hold the checkpoint back when any push failed.
    if (advance) {
      must("checkpoint write", await supabase.from("notification_job_checkpoints")
        .upsert({ job: JOB, cursor_at: until, updated_at: new Date().toISOString() }));
    }
    await run.complete({ ...extra, checkpoint_advanced: advance });
    console.log(`[notify-milestones] ${JSON.stringify(extra)}`);
    return json({ users: profitUsers + portfolioUsers, ...extra, checkpoint_advanced: advance, dry_run: dryRun });
  } catch (err) {
    console.error("[notify-milestones]", err);
    // Deliver anything already queued (e.g. inserted milestone rows) before failing the run.
    try { await batcher.flush(); } catch (fe) { console.warn("flush on failure threw", String(fe)); }
    await run.fail(err, { fired });
    return json({ status: "failed", error: String((err as any)?.message || err) }, 500);
  }
});
