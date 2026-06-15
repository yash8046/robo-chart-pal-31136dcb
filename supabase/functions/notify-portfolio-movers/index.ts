// Hourly portfolio movers push notifier.
// For each user with notifications_enabled + portfolio_updates on, looks at
// their holdings (paper_positions + sip_holdings), checks today's % change,
// and pushes for any holding moving >= ±3%. Stocks via yahoo-finance, crypto
// via Binance 24h ticker. Skips notifications when relevant markets are
// closed.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";
import { isTradingDay, type MarketRegion } from "../_shared/tradingCalendar.ts";
import { portfolioCopy } from "../_shared/notificationCopy.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") || "";

const MOVE_THRESHOLD = 3.0;
const PER_USER_MAX = 4;

function hourIn(zone: string): number {
  return Number(new Intl.DateTimeFormat("en-US", { timeZone: zone, hour: "2-digit", hour12: false }).format(new Date())) % 24;
}
function minuteIn(zone: string): number {
  return Number(new Intl.DateTimeFormat("en-US", { timeZone: zone, minute: "2-digit" }).format(new Date()));
}
function isMarketOpenNow(region: MarketRegion): boolean {
  const now = Date.now();
  if (!isTradingDay(now, region)) return false;
  if (region === "IN") {
    const mins = hourIn("Asia/Kolkata") * 60 + minuteIn("Asia/Kolkata");
    return mins >= 9 * 60 + 15 && mins <= 15 * 60 + 30;
  }
  const mins = hourIn("America/New_York") * 60 + minuteIn("America/New_York");
  return mins >= 9 * 60 + 30 && mins <= 16 * 60;
}

interface Quote { symbol: string; changePct: number; price: number }

async function fetchYahooQuotes(symbols: string[]): Promise<Map<string, Quote>> {
  const out = new Map<string, Quote>();
  if (!symbols.length) return out;
  try {
    const res = await fetch(`${SUPABASE_URL}/functions/v1/yahoo-finance`, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: SUPABASE_ANON_KEY },
      body: JSON.stringify({ symbols, action: "quote" }),
    });
    if (!res.ok) return out;
    const data = await res.json();
    const list = Array.isArray(data) ? data : data?.quotes || data?.results || [];
    for (const q of list) {
      const sym = q.symbol || q.ticker;
      if (!sym) continue;
      const price = Number(q.price ?? q.regularMarketPrice ?? 0);
      const changePct = Number(q.changePercent ?? q.regularMarketChangePercent ?? q.change_percent ?? 0);
      if (!Number.isFinite(changePct) || !Number.isFinite(price) || price <= 0) continue;
      out.set(sym, { symbol: sym, price, changePct });
    }
  } catch (e) {
    console.warn("[portfolio-movers] yahoo fetch failed", e);
  }
  return out;
}

async function fetchBinanceQuotes(bases: string[]): Promise<Map<string, Quote>> {
  const out = new Map<string, Quote>();
  if (!bases.length) return out;
  try {
    const res = await fetch("https://api.binance.com/api/v3/ticker/24hr");
    if (!res.ok) return out;
    const data = await res.json();
    const want = new Set(bases.map((b) => b.toUpperCase()));
    for (const t of data) {
      const sym = String(t.symbol || "");
      if (!sym.endsWith("USDT")) continue;
      const base = sym.slice(0, -4);
      if (!want.has(base)) continue;
      const price = parseFloat(t.lastPrice);
      const change = parseFloat(t.priceChangePercent);
      if (!isFinite(price) || !isFinite(change)) continue;
      out.set(base, { symbol: base, price, changePct: change });
    }
  } catch (e) {
    console.warn("[portfolio-movers] binance fetch failed", e);
  }
  return out;
}

async function sendPush(admin: any, userId: string, title: string, body: string, deepLink: string, dedupeKey: string) {
  try {
    await admin.functions.invoke("send-push", {
      body: {
        user_ids: [userId],
        category: "portfolio_update",
        topic: "portfolio_movers",
        topic_key: dedupeKey,
        title,
        body,
        data: { deep_link: deepLink, dedupe_key: dedupeKey },
      },
    });
  } catch (e) {
    console.warn("[portfolio-movers] send-push failed", e);
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });

  const inOpen = isMarketOpenNow("IN");
  const usOpen = isMarketOpenNow("US");
  // Crypto trades 24/7 — always considered open.

  const { data: prefs } = await admin
    .from("notification_preferences")
    .select("user_id, selected_notification_markets")
    .eq("notifications_enabled", true)
    .eq("portfolio_updates", true);

  if (!prefs?.length) {
    return new Response(JSON.stringify({ users: 0 }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }

  const yyyymmddHH = new Date().toISOString().slice(0, 13);
  let usersNotified = 0;

  for (const p of prefs as any[]) {
    const userId = p.user_id;
    const markets: string[] = p.selected_notification_markets || ["IN", "US", "CRYPTO"];

    const [{ data: pos }, { data: sip }] = await Promise.all([
      admin.from("paper_positions").select("symbol, market").eq("user_id", userId),
      admin.from("sip_holdings").select("symbol, asset_type").eq("user_id", userId),
    ]);

    // Aggregate unique holdings into stock / crypto buckets.
    const stockSyms = new Set<string>();
    const cryptoBases = new Set<string>();
    const collect = (sym: string, kind: string) => {
      if (!sym) return;
      if (kind === "crypto") {
        const base = sym.endsWith("USDT") ? sym.slice(0, -4) : sym.toUpperCase();
        cryptoBases.add(base);
      } else {
        stockSyms.add(sym);
      }
    };
    for (const r of (pos || [])) collect(r.symbol, r.market);
    for (const r of (sip || [])) collect(r.symbol, r.asset_type);

    // Crypto fetch (skip if user disabled CRYPTO market).
    const cryptoQuotes = markets.includes("CRYPTO") ? await fetchBinanceQuotes([...cryptoBases]) : new Map<string, Quote>();

    // Stock fetch — try as-is and with .NS suffix, then keep whichever resolved.
    const stockList = [...stockSyms];
    const candidates: string[] = [];
    for (const s of stockList) {
      if (markets.includes("US")) candidates.push(s);
      if (markets.includes("IN")) candidates.push(`${s}.NS`);
    }
    const stockQuoteMap = await fetchYahooQuotes(candidates);

    type Mover = { display: string; changePct: number; region: "IN" | "US" | "CRYPTO" };
    const movers: Mover[] = [];

    for (const s of stockList) {
      const us = stockQuoteMap.get(s);
      const inq = stockQuoteMap.get(`${s}.NS`);
      // Prefer Indian match when both — Indian symbols rarely clash with US tickers,
      // but if both resolve, take the one with movement above threshold first, else IN.
      const pick = (inq && Math.abs(inq.changePct) >= MOVE_THRESHOLD) ? { q: inq, region: "IN" as const }
        : (us && Math.abs(us.changePct) >= MOVE_THRESHOLD) ? { q: us, region: "US" as const }
        : inq ? { q: inq, region: "IN" as const }
        : us ? { q: us, region: "US" as const }
        : null;
      if (!pick) continue;
      if (pick.region === "IN" && !inOpen) continue;
      if (pick.region === "US" && !usOpen) continue;
      if (Math.abs(pick.q.changePct) < MOVE_THRESHOLD) continue;
      movers.push({ display: s, changePct: pick.q.changePct, region: pick.region });
    }
    for (const base of cryptoBases) {
      const q = cryptoQuotes.get(base);
      if (!q) continue;
      if (Math.abs(q.changePct) < MOVE_THRESHOLD) continue;
      movers.push({ display: base, changePct: q.changePct, region: "CRYPTO" });
    }

    if (!movers.length) continue;

    movers.sort((a, b) => Math.abs(b.changePct) - Math.abs(a.changePct));
    const top = movers.slice(0, PER_USER_MAX);
    const gainers = top.filter((m) => m.changePct > 0);
    const losers = top.filter((m) => m.changePct < 0);
    const titleParts: string[] = [];
    if (gainers.length) titleParts.push(`▲ ${gainers.length} up`);
    if (losers.length) titleParts.push(`▼ ${losers.length} down`);
    const title = `Portfolio moving: ${titleParts.join(" · ")}`;
    const body = top
      .map((m) => `${m.display} ${m.changePct > 0 ? "+" : ""}${m.changePct.toFixed(2)}%`)
      .join(" · ");

    await sendPush(admin, userId, title, body, "/#/portfolio", `portfolio_movers:${yyyymmddHH}`);
    usersNotified++;
  }

  return new Response(JSON.stringify({ ok: true, users: usersNotified }), {
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
});
