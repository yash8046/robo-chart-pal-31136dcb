// Per-user, timezone-aware market session reminders.
// Runs every 5 minutes via pg_cron. For each (user, market, slot), checks if
// the current time in the market's local zone matches the slot (±2 min) and
// the user has the slot enabled, then enqueues a push via send-push.
//
// Slot ids match src/lib/marketHours.ts. Honors:
//   - notifications_enabled (global pause)
//   - selected_notification_markets
//   - market_schedule_preferences[market][slot]
//   - quiet_hours_start / quiet_hours_end (in user_timezone)

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

type Market = "IN" | "US";
const MARKETS: Record<Market, { zone: string; openH: number; openM: number; closeH: number; closeM: number; label: string; emoji: string }> = {
  IN: { zone: "Asia/Kolkata",       openH: 9, openM: 15, closeH: 15, closeM: 30, label: "NSE/BSE", emoji: "🇮🇳" },
  US: { zone: "America/New_York",   openH: 9, openM: 30, closeH: 16, closeM: 0,  label: "US Markets", emoji: "🇺🇸" },
};

function partsInZone(ms: number, zone: string) {
  const f = new Intl.DateTimeFormat("en-US", {
    timeZone: zone, hour12: false,
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", weekday: "short",
  }).formatToParts(new Date(ms));
  const out: Record<string, string> = {};
  for (const p of f.parts ?? f) (out as any)[p.type] = p.value;
  // formatToParts returns array directly; above .parts is a safety, fall back:
  return out.year ? out : (() => {
    const o: Record<string, string> = {};
    for (const p of f as any) o[p.type] = p.value;
    return o;
  })();
}

function getZoneInfo(ms: number, zone: string) {
  const arr = new Intl.DateTimeFormat("en-US", {
    timeZone: zone, hour12: false,
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", weekday: "short",
  }).formatToParts(new Date(ms));
  const o: Record<string, string> = {};
  for (const p of arr) o[p.type] = p.value;
  return {
    weekday: o.weekday,
    hour: Number(o.hour) % 24,
    minute: Number(o.minute),
    minutesOfDay: (Number(o.hour) % 24) * 60 + Number(o.minute),
  };
}

function isWeekend(weekday: string) {
  return weekday === "Sat" || weekday === "Sun";
}

interface Slot { id: string; minute: number; title: string; body: string; }

function slotsForMarket(m: Market): Slot[] {
  const { openH, openM, closeH, closeM, label, emoji } = MARKETS[m];
  const open = openH * 60 + openM;
  const close = closeH * 60 + closeM;
  const midday = Math.floor((open + close) / 2);
  return [
    { id: "pre_open_15",  minute: open - 15,    title: `${emoji} ${label} opens soon`,    body: "Market opens in 15 minutes." },
    { id: "open",         minute: open,         title: `${emoji} ${label} is open`,       body: "Trading session has started." },
    { id: "post_open_30", minute: open + 30,    title: `${emoji} ${label} • 30 min in`,   body: "First 30 minutes recap available in-app." },
    { id: "midday",       minute: midday,       title: `${emoji} ${label} midday`,        body: "Halfway through the session." },
    { id: "pre_close_60", minute: close - 60,   title: `${emoji} ${label} closes in 1h`,  body: "Market closes in 1 hour." },
    { id: "close",        minute: close,        title: `${emoji} ${label} closed`,        body: "Session has ended." },
    { id: "eod_summary",  minute: close + 30,   title: `${emoji} ${label} • End-of-day summary`, body: "Tap to see today's recap." },
  ];
}

function hourlyShouldFire(market: Market, minutesOfDay: number): boolean {
  const { openH, openM, closeH, closeM } = MARKETS[market];
  const open = openH * 60 + openM;
  const close = closeH * 60 + closeM;
  if (minutesOfDay <= open || minutesOfDay >= close) return false;
  // Cron runs every 30 min. Fire when within the 30-min window around each
  // hour mark since open (e.g. open=9:15 → fires once per 9:15-10:15, 10:15-11:15...).
  const diff = (minutesOfDay - open) % 60;
  return diff < 30;
}


function inQuietHours(localHour: number, qStart: number, qEnd: number): boolean {
  if (qStart === qEnd) return false;
  if (qStart < qEnd) return localHour >= qStart && localHour < qEnd;
  // wraps midnight
  return localHour >= qStart || localHour < qEnd;
}

// --- Live market snapshot used for hourly/midday/eod push bodies ----------
// Fetches once per invocation per market and reuses across all users so we
// don't hammer the movers function with N parallel calls.
type MarketSnapshot = { body: string; topSymbol?: string; topChange?: number };
const snapshotCache = new Map<Market, Promise<MarketSnapshot | null>>();

async function buildMarketSnapshot(supabase: any, market: Market): Promise<MarketSnapshot | null> {
  if (snapshotCache.has(market)) return snapshotCache.get(market)!;
  const p = (async (): Promise<MarketSnapshot | null> => {
    try {
      const { data, error } = await supabase.functions.invoke("market-movers", {
        body: { region: market },
      });
      if (error || !data) return null;
      const norm = (s: any) => {
        const sym = (s.symbol || "").replace(/\.NS$/, "");
        const raw = s.change ?? s.changePercent ?? s.change_percent ?? 0;
        const ch = typeof raw === "number" ? raw : Number(raw || 0);
        return { sym, ch };
      };
      const fmt = (n: { sym: string; ch: number }) => `${n.sym} ${n.ch >= 0 ? "+" : ""}${n.ch.toFixed(2)}%`;
      const gainers = (data.gainers || []).slice(0, 3).map(norm);
      const losers = (data.losers || []).slice(0, 3).map(norm);
      if (!gainers.length && !losers.length) return null;
      const parts: string[] = [];
      if (gainers.length) parts.push(`▲ ${gainers.map(fmt).join(", ")}`);
      if (losers.length) parts.push(`▼ ${losers.map(fmt).join(", ")}`);
      const top = gainers[0] && losers[0]
        ? (Math.abs(gainers[0].ch) >= Math.abs(losers[0].ch) ? gainers[0] : losers[0])
        : (gainers[0] || losers[0]);
      return { body: parts.join(" · "), topSymbol: top?.sym, topChange: top?.ch };
    } catch {
      return null;
    }
  })();
  snapshotCache.set(market, p);
  return p;
}

// --- Live crypto snapshot (Binance public 24h ticker) ---------------------
let cryptoSnapshotPromise: Promise<MarketSnapshot | null> | null = null;
const ALLOWED_CRYPTO_BASES = new Set([
  "BTC","ETH","BNB","SOL","XRP","ADA","DOGE","TRX","TON","AVAX",
  "LINK","DOT","MATIC","SHIB","LTC","BCH","NEAR","UNI","ATOM","ICP",
  "APT","ARB","OP","FIL","HBAR","INJ","SUI","SEI","TIA","RNDR",
  "PEPE","WIF","BONK","FLOKI","JUP","PYTH","ORDI",
]);

async function buildCryptoSnapshot(): Promise<MarketSnapshot | null> {
  if (cryptoSnapshotPromise) return cryptoSnapshotPromise;
  cryptoSnapshotPromise = (async (): Promise<MarketSnapshot | null> => {
    try {
      const res = await fetch("https://api.binance.com/api/v3/ticker/24hr");
      if (!res.ok) return null;
      const data = await res.json();
      const movers: { base: string; change: number; price: number }[] = [];
      for (const t of data) {
        const sym = String(t.symbol || "");
        if (!sym.endsWith("USDT")) continue;
        const base = sym.slice(0, -4);
        if (!ALLOWED_CRYPTO_BASES.has(base)) continue;
        const change = parseFloat(t.priceChangePercent);
        const price = parseFloat(t.lastPrice);
        if (!isFinite(change) || !isFinite(price)) continue;
        movers.push({ base, change, price });
      }
      if (!movers.length) return null;
      const gainers = [...movers].sort((a, b) => b.change - a.change).slice(0, 3);
      const losers = [...movers].sort((a, b) => a.change - b.change).slice(0, 3);
      const fmt = (m: { base: string; change: number }) => `${m.base} ${m.change >= 0 ? "+" : ""}${m.change.toFixed(2)}%`;
      const parts: string[] = [];
      parts.push(`▲ ${gainers.map(fmt).join(", ")}`);
      parts.push(`▼ ${losers.map(fmt).join(", ")}`);
      const top = Math.abs(gainers[0].change) >= Math.abs(losers[0].change) ? gainers[0] : losers[0];
      return { body: parts.join(" · "), topSymbol: top.base, topChange: top.change };
    } catch {
      return null;
    }
  })();
  return cryptoSnapshotPromise;
}

function dynamicTitle(baseTitle: string, snap: MarketSnapshot | null): string {
  if (!snap?.topSymbol || snap.topChange === undefined) return baseTitle;
  const sign = snap.topChange >= 0 ? "+" : "";
  const arrow = snap.topChange >= 0 ? "▲" : "▼";
  return `${baseTitle} · ${arrow} ${snap.topSymbol} ${sign}${snap.topChange.toFixed(2)}%`;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const supabase = createClient(SUPABASE_URL, SERVICE_ROLE);
  const now = Date.now();
  const TOLERANCE = 15; // minutes — must be >= half the cron interval (*/30)

  const { data: users, error } = await supabase
    .from("notification_preferences")
    .select("user_id, user_timezone, notifications_enabled, selected_notification_markets, market_schedule_preferences, quiet_hours_start, quiet_hours_end")
    .eq("notifications_enabled", true);

  if (error) {
    return new Response(JSON.stringify({ error: error.message }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }

  const CRYPTO_SLOTS: { id: string; minute: number; title: string; body: string }[] = [
    { id: "morning_brief", minute:  9 * 60, title: "₿ Crypto morning brief", body: "Top movers and your watchlist overnight." },
    { id: "midday",        minute: 12 * 60, title: "₿ Crypto midday summary", body: "Halfway through the day — see what's moving." },
    { id: "eod_summary",   minute: 21 * 60, title: "₿ Crypto end-of-day summary", body: "Tap to see today's biggest moves." },
  ];

  // Group eligible recipients per (market, slot). One send-push call per group.
  const stockBuckets = new Map<string, { market: Market; slot: Slot; userIds: string[] }>();
  const hourlyBuckets = new Map<string, { market: Market; bucket: number; userIds: string[] }>();
  const cryptoBuckets = new Map<string, { slot: { id: string; title: string; body: string }; userIds: string[] }>();

  // Date string (UTC) for dedupe-key uniqueness across days.
  const dateKey = new Date(now).toISOString().slice(0, 10);

  for (const u of users || []) {
    const selected: string[] = u.selected_notification_markets || [];
    const stockMarkets: Market[] = selected.filter((m: string) => m === "IN" || m === "US") as Market[];
    const wantsCrypto = selected.includes("CRYPTO");
    if (!stockMarkets.length && !wantsCrypto) continue;
    const userTz = u.user_timezone || "Asia/Kolkata";
    const userLocal = getZoneInfo(now, userTz);
    if (inQuietHours(userLocal.hour, u.quiet_hours_start ?? 22, u.quiet_hours_end ?? 7)) continue;

    for (const m of stockMarkets) {
      const info = getZoneInfo(now, MARKETS[m].zone);
      if (isWeekend(info.weekday)) continue;
      const prefs = (u.market_schedule_preferences || {})[m] || {};

      for (const s of slotsForMarket(m)) {
        if (!prefs[s.id]) continue;
        if (Math.abs(info.minutesOfDay - s.minute) > TOLERANCE) continue;
        const key = `${m}__${s.id}`;
        if (!stockBuckets.has(key)) stockBuckets.set(key, { market: m, slot: s, userIds: [] });
        stockBuckets.get(key)!.userIds.push(u.user_id);
      }

      if (prefs.hourly && hourlyShouldFire(m, info.minutesOfDay)) {
        const openMin = MARKETS[m].openH * 60 + MARKETS[m].openM;
        const hourBucket = Math.floor((info.minutesOfDay - openMin) / 60);
        const key = `${m}__hourly__${hourBucket}`;
        if (!hourlyBuckets.has(key)) hourlyBuckets.set(key, { market: m, bucket: hourBucket, userIds: [] });
        hourlyBuckets.get(key)!.userIds.push(u.user_id);
      }
    }

    if (wantsCrypto) {
      const cryptoPrefs = (u.market_schedule_preferences || {}).CRYPTO || {};
      for (const s of CRYPTO_SLOTS) {
        if (cryptoPrefs[s.id] === false) continue;
        if (Math.abs(userLocal.minutesOfDay - s.minute) > TOLERANCE) continue;
        const key = `CRYPTO__${s.id}`;
        if (!cryptoBuckets.has(key)) cryptoBuckets.set(key, { slot: s, userIds: [] });
        cryptoBuckets.get(key)!.userIds.push(u.user_id);
      }
    }
  }

  // Fan out — one invoke per bucket, all in parallel.
  const tasks: Promise<any>[] = [];
  let pushed = 0;

  for (const { market, slot, userIds } of stockBuckets.values()) {
    if (!userIds.length) continue;
    tasks.push((async () => {
      // Always try a live snapshot so every notification has real data; fall
      // back to the slot's static body if the movers fetch fails.
      let body = slot.body;
      const snap = await buildMarketSnapshot(supabase, market);
      if (snap?.body) body = `${slot.body} ${snap.body}`;
      await supabase.functions.invoke("send-push", {
        body: { user_ids: userIds, title: slot.title, body, category: "market_session",
                data: { market, slot: slot.id, dedupe_key: `${market}_${slot.id}_${dateKey}` } },
      });
      pushed += userIds.length;
    })().catch((e) => console.error("[nms] stock bucket err", market, slot.id, String(e))));
  }

  for (const { market, bucket, userIds } of hourlyBuckets.values()) {
    if (!userIds.length) continue;
    tasks.push((async () => {
      const snap = await buildMarketSnapshot(supabase, market);
      const body = snap?.body || "Tap to see the latest movers and your watchlist.";
      await supabase.functions.invoke("send-push", {
        body: { user_ids: userIds, title: `${MARKETS[market].emoji} ${MARKETS[market].label} • Top movers`, body, category: "market_session",
                data: { market, slot: "hourly", dedupe_key: `${market}_hourly_${dateKey}_${bucket}` } },
      });
      pushed += userIds.length;
    })().catch((e) => console.error("[nms] hourly bucket err", market, bucket, String(e))));
  }

  for (const { slot, userIds } of cryptoBuckets.values()) {
    if (!userIds.length) continue;
    tasks.push((async () => {
      // Pull live Binance top gainers/losers so crypto briefs carry real data.
      const snap = await buildCryptoSnapshot();
      const body = snap?.body ? `${slot.body} ${snap.body}` : slot.body;
      await supabase.functions.invoke("send-push", {
        body: { user_ids: userIds, title: slot.title, body, category: "market_session",
                data: { market: "CRYPTO", slot: slot.id, dedupe_key: `CRYPTO_${slot.id}_${dateKey}` } },
      });
      pushed += userIds.length;
    })().catch((e) => console.error("[nms] crypto bucket err", slot.id, String(e))));
  }

  await Promise.all(tasks);

  return new Response(JSON.stringify({
    ok: true,
    users: users?.length ?? 0,
    buckets: { stock: stockBuckets.size, hourly: hourlyBuckets.size, crypto: cryptoBuckets.size },
    pushed,
  }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
});

