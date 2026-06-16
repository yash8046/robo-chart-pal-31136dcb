// Hourly watchlist movers push notifier.
// For each user with notifications_enabled + watchlist_alerts on, fetches their
// watchlist symbols, checks today's % change via yahoo-finance, and sends a push
// for any symbol moving >= ±3%. Skips weekends and exchange holidays. Skips
// users whose relevant markets are all closed right now.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";
import { isTradingDay, type MarketRegion } from "../_shared/tradingCalendar.ts";
import { watchlistCopy } from "../_shared/notificationCopy.ts";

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
    if (!res.ok) return [];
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
    return [];
  }
}

async function sendPush(admin: any, userId: string, title: string, body: string, deepLink: string, dedupeKey: string) {
  try {
    await admin.functions.invoke("send-push", {
      body: {
        user_ids: [userId],
        category: "price_alert",
        topic: "watchlist_movers",
        topic_key: dedupeKey,
        title,
        body,
        data: { deep_link: deepLink, dedupe_key: dedupeKey },
      },
    });
  } catch (e) {
    console.warn("[watchlist-movers] send-push failed", e);
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false },
  });

  // Skip when both markets are closed.
  const inOpen = isMarketOpenNow("IN");
  const usOpen = isMarketOpenNow("US");
  if (!inOpen && !usOpen) {
    return new Response(JSON.stringify({ skipped: "all-markets-closed" }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  // Eligible users: notifications enabled and watchlist_alerts on.
  const { data: prefs } = await admin
    .from("notification_preferences")
    .select("user_id")
    .eq("notifications_enabled", true)
    .eq("watchlist_alerts", true);

  if (!prefs?.length) {
    return new Response(JSON.stringify({ users: 0 }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const yyyymmddHH = new Date().toISOString().slice(0, 13); // dedupe per hour
  let usersNotified = 0;

  // Aggregate watchlist symbols across ALL users with a single fetch — the
  // per-user fan-out was tripping yahoo-finance's rate limiter so every call
  // returned 0 movers and no pushes were ever delivered. Also resolve to the
  // proper Yahoo symbol (e.g. HDFCBANK -> HDFCBANK.NS) so we don't accidentally
  // match a US ADR with a completely different prevClose.
  const userIds = prefs.map((p: any) => p.user_id);
  const { data: allWl } = await admin
    .from("user_watchlist")
    .select("user_id, symbol")
    .in("user_id", userIds);

  // Resolve raw symbol -> Yahoo symbol via watchlist_stocks (only for rows
  // that aren't already a Yahoo-formatted ticker).
  const rawSymbols = Array.from(new Set(
    (allWl || [])
      .map((r: any) => (typeof r.symbol === "string" ? r.symbol.trim().toUpperCase() : ""))
      .filter(Boolean)
  ));
  const needsResolve = rawSymbols.filter((s) => !s.includes(".") && !s.startsWith("^"));
  const yahooMap = new Map<string, string>(); // raw -> yahoo
  if (needsResolve.length) {
    const { data: meta } = await admin
      .from("watchlist_stocks")
      .select("symbol, yahoo_symbol")
      .in("symbol", needsResolve);
    for (const m of (meta || [])) {
      if (m.yahoo_symbol) yahooMap.set(m.symbol, m.yahoo_symbol);
    }
  }
  const toYahoo = (raw: string) => yahooMap.get(raw) || raw;

  // Build per-user open-market symbol lists + the global fetch list.
  const userOpenSymbols = new Map<string, string[]>(); // userId -> [yahoo syms]
  const globalSet = new Set<string>();
  const byUser = new Map<string, Set<string>>();
  for (const row of (allWl || [])) {
    const raw = typeof row.symbol === "string" ? row.symbol.trim().toUpperCase() : "";
    if (!raw) continue;
    let s = byUser.get(row.user_id);
    if (!s) { s = new Set(); byUser.set(row.user_id, s); }
    s.add(raw);
  }
  for (const [uid, syms] of byUser) {
    const open: string[] = [];
    for (const raw of syms) {
      const ys = toYahoo(raw);
      const r = symbolRegion(ys);
      if (r === "IN" ? inOpen : usOpen) {
        open.push(ys);
        globalSet.add(ys);
      }
    }
    if (open.length) userOpenSymbols.set(uid, open);
  }

  const allQuotes = globalSet.size ? await fetchQuotes([...globalSet]) : [];
  const quoteMap = new Map<string, Quote>();
  for (const q of allQuotes) quoteMap.set(q.symbol, q);

  for (const p of prefs) {
    const userId = p.user_id;
    const open = userOpenSymbols.get(userId);
    if (!open?.length) continue;
    const movers = open
      .map((sym) => quoteMap.get(sym))
      .filter((q): q is Quote => !!q && Math.abs(q.changePct) >= MOVE_THRESHOLD)
      .sort((a, b) => Math.abs(b.changePct) - Math.abs(a.changePct))
      .slice(0, PER_USER_MAX);

    if (movers.length === 0) continue;

    const { title, body } = watchlistCopy(
      movers.map((m) => ({ display: m.symbol.replace(/\.NS$|\.BO$/i, ""), changePct: m.changePct })),
    );

    await sendPush(admin, userId, title, body, "/", `watchlist_movers:${yyyymmddHH}`);
    usersNotified++;
  }

  return new Response(JSON.stringify({ ok: true, users: usersNotified }), {
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
});
