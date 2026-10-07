// Nightly milestone sweep — fires push + in-app notification when a user
// crosses a realized-profit or portfolio-value threshold for the first time.
// Idempotent via UNIQUE(user_id, milestone_key) on public.user_milestones.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";
import { startJobRun, invokeSendPush, must, LookupFailedError } from "../_shared/notifications/jobRun.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

type Threshold = { key: string; inr: number; label: string };

// Realized profit (lifetime sum of paper_trades.realized_pnl, converted to INR).
const PROFIT_THRESHOLDS: Threshold[] = [
  { key: "profit_1k",  inr: 1_000,     label: "₹1,000 in profits" },
  { key: "profit_10k", inr: 10_000,    label: "₹10,000 in profits" },
  { key: "profit_1L",  inr: 1_00_000,  label: "₹1 Lakh in profits" },
  { key: "profit_10L", inr: 10_00_000, label: "₹10 Lakh in profits" },
];

// Portfolio value (cash balance + open-position market value, all in INR).
const PORTFOLIO_THRESHOLDS: Threshold[] = [
  { key: "portfolio_1L",  inr: 1_00_000,    label: "₹1 Lakh portfolio" },
  { key: "portfolio_5L",  inr: 5_00_000,    label: "₹5 Lakh portfolio" },
  { key: "portfolio_10L", inr: 10_00_000,   label: "₹10 Lakh portfolio" },
  { key: "portfolio_50L", inr: 50_00_000,   label: "₹50 Lakh portfolio" },
  { key: "portfolio_1Cr", inr: 1_00_00_000, label: "₹1 Crore portfolio" },
];

async function fetchUsdInr(): Promise<number> {
  try {
    const r = await fetch("https://open.er-api.com/v6/latest/USD");
    if (r.ok) {
      const d = await r.json();
      const rate = Number(d?.rates?.INR);
      if (rate > 50 && rate < 200) return rate;
    }
  } catch (_) { /* ignore */ }
  return 85.5;
}

function toInr(amount: number, currency: string | null | undefined, usdInr: number): number {
  const n = Number(amount) || 0;
  if (!currency) return n;
  const c = String(currency).toUpperCase();
  return c === "USD" ? n * usdInr : n;
}

const PAGE = 500;
const JOB = "notify-milestones";
// Trades newer than this are left for the next run so a late-committing insert
// with an earlier created_at can never fall behind the checkpoint.
const SETTLE_MS = 5 * 60_000;

Deno.serve(async (req) => {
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

  // Insert the milestone row first (race-safe via UNIQUE). If the push then
  // fails, remove the row so the next run retries instead of losing it.
  const fire = async (uid: string, t: Threshold, value: number, emoji: string) => {
    c.records_processed++;
    if (dryRun) { c.notifications_queued++; return; }
    const { error: insErr } = await supabase
      .from("user_milestones")
      .insert({ user_id: uid, milestone_key: t.key, value_inr: value });
    if (insErr) {
      if ((insErr as any).code === "23505") return; // already fired elsewhere
      throw new LookupFailedError("user_milestones insert", insErr);
    }
    try {
      const r = await invokeSendPush(supabase, {
        user_ids: [uid],
        title: `${emoji} Milestone unlocked!`,
        body: `You crossed ${t.label}. Keep going!`,
        category: "announcement",
        ignore_daily_cap: true,
        data: {
          type: "milestone",
          milestone_key: t.key,
          value_inr: String(value),
          dedupe_key: `milestone:${t.key}`,
          url: "/portfolio",
        },
      });
      fired++;
      c.notifications_queued++;
      c.sent += r?.sent ?? 0;
      c.devices_found += r?.devices ?? 0;
    } catch (e) {
      pushFailed++;
      c.failed++;
      console.error(`[notify-milestones] push failed for ${uid}/${t.key}`, String(e));
      await supabase.from("user_milestones").delete().eq("user_id", uid).eq("milestone_key", t.key);
    }
  };

  try {
    const usdInr = await fetchUsdInr();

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
        const realized = (Number(r.realized_native) || 0) + (Number(r.realized_usd) || 0) * usdInr;
        for (const t of PROFIT_THRESHOLDS) {
          if (realized >= t.inr && !existing.has(t.key)) await fire(r.user_id, t, realized, "💰");
        }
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
        const value = (Number(r.bal_native) || 0) + (Number(r.bal_usd) || 0) * usdInr
          + (Number(r.pos_native) || 0) + (Number(r.pos_usd) || 0) * usdInr;
        for (const t of PORTFOLIO_THRESHOLDS) {
          if (value >= t.inr && !existing.has(t.key)) await fire(r.user_id, t, value, "🏆");
        }
      }
      after = rows[rows.length - 1].user_id;
      if (rows.length < PAGE) break;
    }

    c.records_examined = profitUsers + portfolioUsers;
    c.recipients_found = c.records_processed;
    const extra = { since, until, profit_users: profitUsers, profit_pages: profitPages, portfolio_users: portfolioUsers, portfolio_pages: portfolioPages, fired, push_failed: pushFailed };

    // Advance the checkpoint only after a fully successful pass. Failed pushes
    // were un-recorded above, but their users would not reappear in the next
    // incremental window, so hold the checkpoint back when any push failed.
    if (!dryRun && pushFailed === 0) {
      must("checkpoint write", await supabase.from("notification_job_checkpoints")
        .upsert({ job: JOB, cursor_at: until, updated_at: new Date().toISOString() }));
    }
    await run.complete({ ...extra, checkpoint_advanced: !dryRun && pushFailed === 0 });
    console.log(`[notify-milestones] ${JSON.stringify(extra)}`);
    return json({ users: profitUsers + portfolioUsers, fired, ...extra, dry_run: dryRun });
  } catch (err) {
    console.error("[notify-milestones]", err);
    await run.fail(err, { fired });
    return json({ status: "failed", error: String((err as any)?.message || err) }, 500);
  }
});
