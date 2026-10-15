import { rejectUntrustedJobCaller } from "../_shared/auth/cronGuard.ts";
// Hourly watchlist movers push notifier.
// For each user with notifications_enabled + watchlist_alerts on, fetches their
// watchlist symbols, checks today's % change via yahoo-finance, and sends a push
// for any symbol moving >= ±3%. Skips weekends and exchange holidays. Skips
// users whose relevant markets are all closed right now.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";
import { isTradingDay, type MarketRegion } from "../_shared/tradingCalendar.ts";
import { watchlistCopy } from "../_shared/notificationCopy.ts";
import { startJobRun, must, createPushBatcher } from "../_shared/notifications/jobRun.ts";
import { resolveStockSymbols, providerRegion, displaySymbol } from "../_shared/market/symbols.ts";
import { getBatchStockQuotes, quoteStats } from "../_shared/market/batchQuotes.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const MOVE_THRESHOLD = 3.0; // percent
const PER_USER_MAX = 3;     // max symbols mentioned per push


// Hour in given IANA zone.
function hourIn(zone: string): number {
  const h = new Intl.DateTimeFormat("en-US", { timeZone: zone, hour: "2-digit", hour12: false })
    .format(new Date());
  return Number(h) % 24;
}
function minuteIn(zone: string): number {
  const m = new Intl.DateTimeFormat("en-US", { timeZone: zone, minute: "2-digit" }).format(new Date());
  return Number(m);
}

function isMarketOpenNow(region: MarketRegion): boolean {
  const now = Date.now();
  if (!isTradingDay(now, region)) return false;
  if (region === "IN") {
    const h = hourIn("Asia/Kolkata"), m = minuteIn("Asia/Kolkata");
    const mins = h * 60 + m;
    return mins >= 9 * 60 + 15 && mins <= 15 * 60 + 30;
  }
  // US: 9:30–16:00 ET
  const h = hourIn("America/New_York"), m = minuteIn("America/New_York");
  const mins = h * 60 + m;
  return mins >= 9 * 60 + 30 && mins <= 16 * 60;
}

interface Quote { symbol: string; changePct: number; price: number }

function pushPayload(userId: string, title: string, body: string, deepLink: string, dedupeKey: string) {
  return {
    user_ids: [userId],
    category: "price_alert",
    topic: "watchlist_movers",
    topic_key: dedupeKey,
    title,
    body,
    data: { deep_link: deepLink, url: deepLink, dedupe_key: dedupeKey },
  };
}

const PAGE = 500;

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

  const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false },
  });
  let reqBody: any = {};
  try { reqBody = await req.json(); } catch { /* cron sends {} */ }
  const dryRun = reqBody?.dry_run === true;

  // Skip when both markets are closed.
  // Dry-run-only overrides for testing outside market hours / thresholds.
  const forceOpen = dryRun && reqBody?.force_open === true;
  const inOpen = forceOpen || isMarketOpenNow("IN");
  const usOpen = forceOpen || isMarketOpenNow("US");
  const threshold = dryRun && Number.isFinite(Number(reqBody?.threshold)) ? Number(reqBody.threshold) : MOVE_THRESHOLD;
  if (!inOpen && !usOpen) {
    return json({ skipped: "all-markets-closed" });
  }

  const run = await startJobRun(admin, "notify-watchlist-movers", { dry_run: dryRun, inOpen, usOpen });
  const c = run.counters;
  const batcher = createPushBatcher(admin, c, "watchlist-movers");
  try {
    // 1) Symbols watched by eligible users (bounded by the symbol universe).
    const symRows = must("watchlist_alert_symbols", await admin.rpc("watchlist_alert_symbols")) as any[];
    const rawSymbols = symRows.map((r) => String(r.symbol || "")).filter(Boolean);
    if (!rawSymbols.length) {
      await run.complete({ reason: "no eligible watchlist symbols" });
      return json({ ok: true, users: 0, reason: "no eligible watchlist symbols" });
    }

    // 2) Canonical resolution: raw -> provider symbol via the stock master.
    const resolution = await resolveStockSymbols(admin, rawSymbols);
    const toYahoo = (raw: string) => resolution.map.get(raw) || "";

    // 3) Batched quote fetch (<=20 symbols/request) for open-market symbols only.
    const openYahoo = new Set<string>();
    for (const raw of rawSymbols) {
      const ys = toYahoo(raw);
      if (ys && (providerRegion(ys) === "IN" ? inOpen : usOpen)) openYahoo.add(ys);
    }
    const qr = await getBatchStockQuotes(openYahoo);
    const priceLookup = { ...quoteStats(qr), unresolved_symbols: resolution.unresolved };
    // A failed price lookup is a failure, never "no movers".
    if (qr.all_failed) {
      await run.fail(new Error("price_lookup_failed"), { price_lookup: priceLookup });
      return json({ status: "price_lookup_failed", price_lookup: priceLookup }, 502);
    }
    const quoteMap = qr.quotes;
    const allQuotes = [...quoteMap.values()];
    const moverRaw = rawSymbols.filter((raw) => {
      const ys = toYahoo(raw);
      if (!openYahoo.has(ys)) return false;
      const q = quoteMap.get(ys);
      return !!q && Math.abs(q.changePct) >= threshold;
    });
    c.records_examined = rawSymbols.length;
    if (!moverRaw.length) {
      await run.complete({ symbols_watched: rawSymbols.length, quotes: allQuotes.length, movers: 0, price_lookup: priceLookup });
      return json({ ok: true, users: 0, symbols_watched: rawSymbols.length, quotes: allQuotes.length, movers: 0, price_lookup: priceLookup });
    }

    // 4) Only users who watch a moving symbol, keyset-paged in the database.
    const yyyymmddHH = new Date().toISOString().slice(0, 13); // dedupe per hour
    let after: string | null = null, pages = 0;
    const evaluated: { user_id: string; movers: string[] }[] = [];
    let ineligible = 0;
    for (;;) {
      // Two-step page: ids from the symbol index first, then eligibility +
      // symbols for that page only. Ineligible ids still advance the cursor.
      const rows = must("watchlist_mover_subscribers_page", await admin.rpc("watchlist_mover_subscribers_page", {
        p_symbols: moverRaw.map((s) => s.trim().toUpperCase()), p_after: after, p_limit: PAGE,
      })) as any[];
      if (!rows.length) break;
      pages++;
      for (const row of rows) {
        if (!row.eligible) { ineligible++; continue; }
        c.recipients_found++;
        const seen = new Set<string>();
        const movers: Quote[] = [];
        for (const raw of (row.symbols || []) as string[]) {
          const ys = toYahoo(raw);
          if (seen.has(ys)) continue;
          seen.add(ys);
          const q = quoteMap.get(ys);
          if (q && Math.abs(q.changePct) >= threshold && openYahoo.has(ys)) movers.push(q);
        }
        movers.sort((a, b) => Math.abs(b.changePct) - Math.abs(a.changePct));
        const top = movers.slice(0, PER_USER_MAX);
        if (!top.length) continue;
        c.records_processed++;
        if (dryRun) evaluated.push({ user_id: row.user_id, movers: top.map((m) => m.symbol) });
        const { title, body } = watchlistCopy(
          top.map((m) => ({ display: displaySymbol(m.symbol), changePct: m.changePct })),
        );
        if (dryRun) { c.notifications_queued++; continue; }
        // Tapping opens the biggest mover named in the alert.
        await batcher.add(pushPayload(row.user_id, title, body, `/stock/${encodeURIComponent(top[0].symbol)}`, `watchlist_movers:${yyyymmddHH}`), (ok, r) => { if (ok && r?.skipped) c.suppressed++; });
      }
      after = rows[rows.length - 1].user_id;
      if (rows.length < PAGE) break;
    }

    await batcher.flush();
    const extra: Record<string, unknown> = { send_push_calls: batcher.calls, symbols_watched: rawSymbols.length, quotes: allQuotes.length, movers: moverRaw.length, mover_symbols: [...new Set(moverRaw.map(toYahoo))], pages, watchers_not_eligible: ineligible, price_lookup: priceLookup, price_lookup_partial: qr.missing.length > 0 };
    if (dryRun) extra.evaluated_users = evaluated.slice(0, 200);
    await run.complete(extra);
    return json({ ok: true, users: c.records_processed, ...c, ...extra, dry_run: dryRun });
  } catch (e) {
    console.error("[watchlist-movers]", String(e));
    // Deliver anything already queued (e.g. inserted milestone rows) before failing the run.
    try { await batcher.flush(); } catch (fe) { console.warn("flush on failure threw", String(fe)); }
    await run.fail(e);
    return json({ status: "failed", error: String((e as any)?.message || e) }, 500);
  }
});
