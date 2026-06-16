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

  // Pre-fetch ALL holdings in one query per table, then aggregate symbols
  // globally so we hit Yahoo / Binance only ONCE total — not once per user.
  // Per-user fan-out previously tripped yahoo-finance's rate limiter and the
  // function returned zero movers for everyone.
  const userIds = (prefs as any[]).map((p) => p.user_id);
  const [{ data: allPos }, { data: allSip }] = await Promise.all([
    admin.from("paper_positions").select("user_id, symbol, market").in("user_id", userIds),
    admin.from("sip_holdings").select("user_id, symbol, asset_type").in("user_id", userIds),
  ]);

  const holdingsByUser = new Map<string, { stocks: Set<string>; crypto: Set<string> }>();
  const ensure = (uid: string) => {
    let h = holdingsByUser.get(uid);
    if (!h) { h = { stocks: new Set(), crypto: new Set() }; holdingsByUser.set(uid, h); }
    return h;
  };
  const addHolding = (uid: string, sym: string, kind: string) => {
    if (!sym) return;
    const h = ensure(uid);
    if (kind === "crypto") {
      const base = sym.endsWith("USDT") ? sym.slice(0, -4) : sym.toUpperCase();
      h.crypto.add(base);
    } else {
      h.stocks.add(sym);
    }
  };
  for (const r of (allPos || [])) addHolding(r.user_id, r.symbol, r.market);
  for (const r of (allSip || [])) addHolding(r.user_id, r.symbol, r.asset_type);

  // Build the global symbol universe.
  const allStocks = new Set<string>();
  const allCrypto = new Set<string>();
  for (const h of holdingsByUser.values()) {
    for (const s of h.stocks) allStocks.add(s);
    for (const c of h.crypto) allCrypto.add(c);
  }

  const stockCandidates: string[] = [];
  for (const s of allStocks) { stockCandidates.push(s); stockCandidates.push(`${s}.NS`); }
  const [stockQuoteMap, cryptoQuotes] = await Promise.all([
    stockCandidates.length ? fetchYahooQuotes(stockCandidates) : Promise.resolve(new Map<string, Quote>()),
    allCrypto.size ? fetchBinanceQuotes([...allCrypto]) : Promise.resolve(new Map<string, Quote>()),
  ]);

  for (const p of prefs as any[]) {
    const userId = p.user_id;
    const markets: string[] = p.selected_notification_markets || ["IN", "US", "CRYPTO"];
    const h = holdingsByUser.get(userId);
    if (!h) continue;

    type Mover = { display: string; changePct: number; region: "IN" | "US" | "CRYPTO" };
    const movers: Mover[] = [];

    for (const s of h.stocks) {
      const us = markets.includes("US") ? stockQuoteMap.get(s) : undefined;
      const inq = markets.includes("IN") ? stockQuoteMap.get(`${s}.NS`) : undefined;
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
    if (markets.includes("CRYPTO")) {
      for (const base of h.crypto) {
        const q = cryptoQuotes.get(base);
        if (!q) continue;
        if (Math.abs(q.changePct) < MOVE_THRESHOLD) continue;
        movers.push({ display: base, changePct: q.changePct, region: "CRYPTO" });
      }
    }

    if (!movers.length) continue;

    movers.sort((a, b) => Math.abs(b.changePct) - Math.abs(a.changePct));
    const top = movers.slice(0, PER_USER_MAX);
    const { title, body } = portfolioCopy(top.map((m) => ({ display: m.display, changePct: m.changePct })));

    await sendPush(admin, userId, title, body, "/#/portfolio", `portfolio_movers:${yyyymmddHH}`);
    usersNotified++;
  }

  return new Response(JSON.stringify({ ok: true, users: usersNotified }), {
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
});
