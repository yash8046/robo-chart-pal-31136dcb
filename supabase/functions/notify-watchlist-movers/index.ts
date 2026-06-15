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

  for (const p of prefs) {
    const userId = p.user_id;
    const { data: wl } = await admin
      .from("user_watchlist")
      .select("symbol")
      .eq("user_id", userId);
    const symbols = (wl || []).map((r: any) => r.symbol).filter(Boolean);
    // Filter to symbols whose market is currently open.
    const open = symbols.filter((s: string) => {
      const r = symbolRegion(s);
      return r === "IN" ? inOpen : usOpen;
    });
    if (open.length === 0) continue;

    const quotes = await fetchQuotes(open);
    const movers = quotes
      .filter((q) => Math.abs(q.changePct) >= MOVE_THRESHOLD)
      .sort((a, b) => Math.abs(b.changePct) - Math.abs(a.changePct))
      .slice(0, PER_USER_MAX);

    if (movers.length === 0) continue;

    const gainers = movers.filter((m) => m.changePct > 0);
    const losers = movers.filter((m) => m.changePct < 0);
    const titleParts: string[] = [];
    if (gainers.length) titleParts.push(`▲ ${gainers.length} up`);
    if (losers.length) titleParts.push(`▼ ${losers.length} down`);
    const title = `Watchlist moving: ${titleParts.join(" · ")}`;
    const body = movers
      .map((m) => `${m.symbol.replace(/\.NS$|\.BO$/, "")} ${m.changePct > 0 ? "+" : ""}${m.changePct.toFixed(2)}%`)
      .join(" · ");

    await sendPush(admin, userId, title, body, "/", `watchlist_movers:${yyyymmddHH}`);
    usersNotified++;
  }

  return new Response(JSON.stringify({ ok: true, users: usersNotified }), {
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
});
