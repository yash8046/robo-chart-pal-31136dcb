// Hourly watchlist movers push notifier.
// For each user with notifications_enabled + watchlist_alerts on, fetches their
// watchlist symbols, checks today's % change via yahoo-finance, and sends a push
// for any symbol moving >= ±3%. Skips weekends and exchange holidays. Skips
// users whose relevant markets are all closed right now.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";
import { isTradingDay, type MarketRegion } from "../_shared/tradingCalendar.ts";
import { watchlistCopy } from "../_shared/notificationCopy.ts";
import { startJobRun, invokeSendPush, must } from "../_shared/notifications/jobRun.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") || "";

const MOVE_THRESHOLD = 3.0; // percent
const PER_USER_MAX = 3;     // max symbols mentioned per push

const INDIAN_INDICES = new Set(["^NSEI", "^BSESN", "^NSEBANK"]);
function symbolRegion(symbol: string): MarketRegion {
  if (!symbol) return "US";
  if (symbol.endsWith(".NS") || symbol.endsWith(".BO") || INDIAN_INDICES.has(symbol)) return "IN";
  return "US";
}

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

let lastQuoteError: string | null = null;

interface Quote { symbol: string; changePct: number; price: number; name?: string }

async function fetchQuotes(symbols: string[]): Promise<Quote[]> {
  if (symbols.length === 0) return [];
  try {
    const url = `${SUPABASE_URL}/functions/v1/yahoo-finance`;
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: SUPABASE_ANON_KEY },
      body: JSON.stringify({ symbols, action: "quote" }),
    });
    if (!res.ok) {
      lastQuoteError = `quote service HTTP ${res.status}: ${(await res.text()).slice(0, 160)}`;
      return [];
    }
    const data = await res.json();
    const list = Array.isArray(data) ? data : data?.quotes || data?.results || [];
    return list.map((q: any) => ({
      symbol: q.symbol || q.ticker,
      price: Number(q.price ?? q.regularMarketPrice ?? 0),
      changePct: Number(q.changePercent ?? q.regularMarketChangePercent ?? q.change_percent ?? 0),
      name: q.name || q.shortName || q.longName,
    })).filter((q: Quote) => q.symbol);
  } catch (e) {
    console.warn("[watchlist-movers] fetchQuotes failed", e);
    lastQuoteError = `quote fetch threw: ${String(e)}`;
    return [];
  }
}

async function sendPush(admin: any, userId: string, title: string, body: string, deepLink: string, dedupeKey: string) {
  // Throws on failure so the run counts it instead of reporting a silent success.
  return await invokeSendPush(admin, {
    user_ids: [userId],
    category: "price_alert",
    topic: "watchlist_movers",
    topic_key: dedupeKey,
    title,
    body,
    data: { deep_link: deepLink, dedupe_key: dedupeKey },
  });
}

const PAGE = 500;

Deno.serve(async (req) => {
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
  const inOpen = isMarketOpenNow("IN");
  const usOpen = isMarketOpenNow("US");
  if (!inOpen && !usOpen && !(dryRun && reqBody?.force_open === true)) {
    return json({ skipped: "all-markets-closed" });
  }

  const run = await startJobRun(admin, "notify-watchlist-movers", { dry_run: dryRun, inOpen, usOpen });
  const c = run.counters;
  try {
    // 1) Symbols watched by eligible users (bounded by the symbol universe).
    const symRows = must("watchlist_alert_symbols", await admin.rpc("watchlist_alert_symbols")) as any[];
    const rawSymbols = symRows.map((r) => String(r.symbol || "")).filter(Boolean);
    if (!rawSymbols.length) {
      await run.complete({ reason: "no eligible watchlist symbols" });
      return json({ ok: true, users: 0, reason: "no eligible watchlist symbols" });
    }

    // 2) Resolve raw -> Yahoo symbol (e.g. HDFCBANK -> HDFCBANK.NS).
    const needsResolve = rawSymbols.filter((s) => !s.includes(".") && !s.startsWith("^"));
    const yahooMap = new Map<string, string>();
    for (let i = 0; i < needsResolve.length; i += 150) {
      const meta = must("watchlist_stocks", await admin
        .from("watchlist_stocks").select("symbol, yahoo_symbol")
        .in("symbol", needsResolve.slice(i, i + 150))) as any[];
      for (const m of meta) if (m.yahoo_symbol) yahooMap.set(m.symbol, m.yahoo_symbol);
    }
    const toYahoo = (raw: string) => yahooMap.get(raw) || raw;

    // 3) One quote fetch for open-market symbols, then keep only real movers.
    const openYahoo = new Set<string>();
    for (const raw of rawSymbols) {
      const ys = toYahoo(raw);
      if (symbolRegion(ys) === "IN" ? inOpen : usOpen) openYahoo.add(ys);
    }
    lastQuoteError = null;
    const allQuotes = openYahoo.size ? await fetchQuotes([...openYahoo]) : [];
    // A failed price lookup is a failure, not "no movers".
    if (lastQuoteError) throw new Error(`lookup_failed: quotes: ${lastQuoteError}`);
    const quoteMap = new Map<string, Quote>();
    for (const q of allQuotes) quoteMap.set(q.symbol, q);
    const moverRaw = rawSymbols.filter((raw) => {
      const ys = toYahoo(raw);
      if (!openYahoo.has(ys)) return false;
      const q = quoteMap.get(ys);
      return !!q && Math.abs(q.changePct) >= MOVE_THRESHOLD;
    });
    c.records_examined = rawSymbols.length;
    if (!moverRaw.length) {
      await run.complete({ symbols_watched: rawSymbols.length, quotes: allQuotes.length, movers: 0 });
      return json({ ok: true, users: 0, symbols_watched: rawSymbols.length, quotes: allQuotes.length, movers: 0 });
    }

    // 4) Only users who watch a moving symbol, keyset-paged in the database.
    const yyyymmddHH = new Date().toISOString().slice(0, 13); // dedupe per hour
    let after: string | null = null, pages = 0;
    for (;;) {
      const rows = must("watchlist_mover_subscribers", await admin.rpc("watchlist_mover_subscribers", {
        p_symbols: moverRaw, p_after: after, p_limit: PAGE,
      })) as any[];
      if (!rows.length) break;
      pages++;
      for (const row of rows) {
        c.recipients_found++;
        const seen = new Set<string>();
        const movers: Quote[] = [];
        for (const raw of (row.symbols || []) as string[]) {
          const ys = toYahoo(raw);
          if (seen.has(ys)) continue;
          seen.add(ys);
          const q = quoteMap.get(ys);
          if (q && Math.abs(q.changePct) >= MOVE_THRESHOLD && openYahoo.has(ys)) movers.push(q);
        }
        movers.sort((a, b) => Math.abs(b.changePct) - Math.abs(a.changePct));
        const top = movers.slice(0, PER_USER_MAX);
        if (!top.length) continue;
        c.records_processed++;
        const { title, body } = watchlistCopy(
          top.map((m) => ({ display: m.symbol.replace(/\.NS$|\.BO$/i, ""), changePct: m.changePct })),
        );
        if (dryRun) { c.notifications_queued++; continue; }
        try {
          const r = await sendPush(admin, row.user_id, title, body, "/", `watchlist_movers:${yyyymmddHH}`);
          c.notifications_queued++;
          c.sent += r?.sent ?? 0;
          c.failed += r?.failed ?? 0;
          c.devices_found += r?.devices ?? 0;
          if (r?.skipped) c.suppressed++;
        } catch (e) {
          c.failed++;
          console.warn("[watchlist-movers] send failed", row.user_id, String(e));
        }
      }
      after = rows[rows.length - 1].user_id;
      if (rows.length < PAGE) break;
    }

    const extra = { symbols_watched: rawSymbols.length, quotes: allQuotes.length, movers: moverRaw.length, pages };
    await run.complete(extra);
    return json({ ok: true, users: c.records_processed, ...c, ...extra, dry_run: dryRun });
  } catch (e) {
    console.error("[watchlist-movers]", String(e));
    await run.fail(e);
    return json({ status: "failed", error: String((e as any)?.message || e) }, 500);
  }
});
