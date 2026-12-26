import { rejectUntrustedJobCaller } from "../_shared/auth/cronGuard.ts";
// Market messages: opening, closing, special sessions such as Muhurat trading, and the summaries a user
// chose in Settings. Runs every 5 minutes. What is due, who gets it and the words are decided in
// _shared/notifications/marketNotices.ts, with the times of the shared calendar.
//
// Dry run, sends nothing: {"dry_run": true, "at": "2027-10-29T17:15:00+05:30"}

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";
import { loadMarketCalendar } from "../_shared/market/calendar.ts";
import { getBatchStockQuotes } from "../_shared/market/batchQuotes.ts";
import { startJobRun, invokeSendPush, must } from "../_shared/notifications/jobRun.ts";
import { dueConditions, dueSlots, factsFor, planNotices, type MarketNotice, type NoticeFacts, type NoticeUser } from "../_shared/notifications/marketNotices.ts";
import type { Mover } from "../_shared/notificationCopy.ts";

const SESSION_PAGE = 500;
const INDEX = { IN: { ticker: "^NSEI", name: "NIFTY 50" }, US: { ticker: "^GSPC", name: "S&P 500" } } as const;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const biggest = (movers: Mover[]): Mover | null =>
  movers.filter((m) => Number.isFinite(m.ch)).sort((a, b) => Math.abs(b.ch) - Math.abs(a.ch))[0] ?? null;

/** Index level and biggest move. Whatever cannot be read is left out of the text. */
// deno-lint-ignore no-explicit-any
async function stockFacts(supabase: any, market: "IN" | "US"): Promise<NoticeFacts> {
  const [quotes, movers] = await Promise.all([
    getBatchStockQuotes([INDEX[market].ticker]).catch(() => null),
    supabase.functions.invoke("market-movers", { body: { market } }).catch(() => null),
  ]);
  const quote = quotes?.quotes.get(INDEX[market].ticker);
  // deno-lint-ignore no-explicit-any
  const rows: Mover[] = [...(movers?.data?.gainers ?? []).slice(0, 3), ...(movers?.data?.losers ?? []).slice(0, 3)].map((s: any) => ({
    sym: String(s.symbol ?? ""), ch: Number(s.change ?? s.changePercent ?? s.change_percent ?? NaN),
  }));
  return {
    index: quote && quote.price > 0 && Number.isFinite(quote.changePct) ? { name: INDEX[market].name, price: quote.price, changePct: quote.changePct } : null,
    mover: biggest(rows),
  };
}

const COINS = new Set([
  "BTC", "ETH", "BNB", "SOL", "XRP", "ADA", "DOGE", "TRX", "TON", "AVAX", "LINK", "DOT", "MATIC", "SHIB", "LTC", "BCH", "NEAR", "UNI", "ATOM", "ICP",
  "APT", "ARB", "OP", "FIL", "HBAR", "INJ", "SUI", "SEI", "TIA", "RNDR", "PEPE", "WIF", "BONK", "FLOKI", "JUP", "PYTH", "ORDI",
]);
async function cryptoFacts(): Promise<NoticeFacts> {
  try {
    const res = await fetch("https://api.binance.com/api/v3/ticker/24hr", { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) return {};
    const rows = (await res.json()) as { symbol: string; priceChangePercent: string }[];
    return { mover: biggest(rows.filter((t) => t.symbol.endsWith("USDT") && COINS.has(t.symbol.slice(0, -4)))
      .map((t) => ({ sym: t.symbol.slice(0, -4), ch: Number(t.priceChangePercent) }))) };
  } catch { return {}; }
}

const HOME: Record<string, string> = { IN: "/", FNO: "/fno", MCX: "/mcx", US: "/stocks/us-market", CRYPTO: "/crypto" };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  // Scheduler only: reject anonymous and ordinary signed-in callers.
  const denied = await rejectUntrustedJobCaller(req, corsHeaders);
  if (denied) return denied;

  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const body = await req.json().catch(() => ({}));
  const dryRun = body?.dry_run === true;
  const at = dryRun && body?.at ? Date.parse(String(body.at)) : NaN;
  const now = Number.isFinite(at) ? at : Date.now();

  await loadMarketCalendar(supabase);
  // Most runs end here, without reading a single user.
  const due = dueSlots(now);
  if (!due.length) return json({ ok: true, skipped: "no_slot_due" });

  const conditions = dueConditions(now);
  const run = await startJobRun(supabase, "notify-market-sessions", { dry_run: dryRun, at: new Date(now).toISOString(), due_conditions: conditions });
  const c = run.counters;
  try {
    const need = factsFor(due);
    const [IN, US, CRYPTO] = await Promise.all([
      need.IN ? stockFacts(supabase, "IN") : {}, need.US ? stockFacts(supabase, "US") : {}, need.CRYPTO ? cryptoFacts() : {},
    ]);

    const sends: { notice: MarketNotice; count: number }[] = [];
    let bucketErrors = 0;
    let after: string | null = null;
    for (;;) {
      const users: NoticeUser[] = must("market_session_due_users", await supabase.rpc("market_session_due_users", { p_conds: conditions, p_after: after, p_limit: SESSION_PAGE }));
      if (!users.length) break;
      c.records_examined += users.length;
      const notices = planNotices(now, users, { IN, US, CRYPTO });
      for (const notice of notices) {
        c.recipients_found += notice.userIds.length;
        const known = sends.find((s) => s.notice.key === notice.key);
        if (known) known.count += notice.userIds.length; else sends.push({ notice, count: notice.userIds.length });
      }
      if (!dryRun) {
        await Promise.all(notices.map(async (notice) => {
          const link = HOME[notice.markets[0]];
          try {
            const r = await invokeSendPush(supabase, {
              user_ids: notice.userIds, title: notice.title, body: notice.body, category: "market_session", market_region: notice.markets[0],
              data: {
                market: notice.markets[0], slot: notice.slot, preference_category: notice.preference, type: notice.preference,
                dedupe_key: notice.dedupeKey, deep_link: link, url: link,
              },
              ignore_daily_cap: true,
            });
            c.notifications_queued += notice.userIds.length;
            c.sent += r?.sent ?? 0;
            c.failed += r?.failed ?? 0;
            c.devices_found += r?.devices ?? 0;
          } catch (e) { bucketErrors++; console.error("[nms] send failed", notice.key, String(e)); }
        }));
      }
      after = users[users.length - 1].user_id;
      if (users.length < SESSION_PAGE) break;
    }

    const summary = {
      dry_run: dryRun, at: new Date(now).toISOString(), users: c.records_examined, bucket_errors: bucketErrors,
      messages: sends.map(({ notice, count }) => ({ slot: `${notice.markets.join("+")}_${notice.slot}`, users: count, title: notice.title, body: notice.body })),
    };
    if (bucketErrors) await run.fail(new Error(`${bucketErrors} send(s) failed`), summary);
    else await run.complete(summary);
    return json({ ok: bucketErrors === 0, ...summary }, bucketErrors ? 500 : 200);
  } catch (e) {
    console.error("[nms] failed", String(e));
    await run.fail(e, { users: c.records_examined });
    return json({ status: "failed", error: "The market messages could not be sent." }, 500);
  }
});
