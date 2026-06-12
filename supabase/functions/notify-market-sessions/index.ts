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
type MarketSnapshot = { body: string };
const snapshotCache = new Map<Market, Promise<MarketSnapshot | null>>();

async function buildMarketSnapshot(supabase: any, market: Market): Promise<MarketSnapshot | null> {
  if (snapshotCache.has(market)) return snapshotCache.get(market)!;
  const p = (async (): Promise<MarketSnapshot | null> => {
    try {
      const { data, error } = await supabase.functions.invoke("market-movers", {
        body: { region: market },
      });
      if (error || !data) return null;
      const fmt = (s: any) => {
        const sym = (s.symbol || "").replace(/\.NS$/, "");
        const raw = s.change ?? s.changePercent ?? s.change_percent ?? 0;
        const ch = typeof raw === "number" ? raw : Number(raw || 0);
        const sign = ch >= 0 ? "+" : "";
        return `${sym} ${sign}${ch.toFixed(2)}%`;
      };
      const gainers = (data.gainers || []).slice(0, 2).map(fmt);
      const losers = (data.losers || []).slice(0, 2).map(fmt);
      if (!gainers.length && !losers.length) return null;
      const parts: string[] = [];
      if (gainers.length) parts.push(`▲ ${gainers.join(", ")}`);
      if (losers.length) parts.push(`▼ ${losers.join(", ")}`);
      return { body: parts.join(" · ") };
    } catch {
      return null;
    }
  })();
  snapshotCache.set(market, p);
  return p;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const supabase = createClient(SUPABASE_URL, SERVICE_ROLE);
  const now = Date.now();
  const TOLERANCE = 15; // minutes — must be >= half the cron interval (*/30)

  // Pull all users who have notifications enabled & at least one market selected.
  const { data: users, error } = await supabase
    .from("notification_preferences")
    .select("user_id, user_timezone, notifications_enabled, selected_notification_markets, market_schedule_preferences, quiet_hours_start, quiet_hours_end")
    .eq("notifications_enabled", true);

  if (error) {
    return new Response(JSON.stringify({ error: error.message }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }

  let pushed = 0;
  const skipped: any[] = [];

  // Crypto daily slots fire at the user's local time (24/7 market).
  const CRYPTO_SLOTS: { id: string; minute: number; title: string; body: string }[] = [
    { id: "morning_brief", minute:  9 * 60, title: "₿ Crypto morning brief", body: "Top movers and your watchlist overnight." },
    { id: "midday",        minute: 12 * 60, title: "₿ Crypto midday summary", body: "Halfway through the day — see what's moving." },
    { id: "eod_summary",   minute: 21 * 60, title: "₿ Crypto end-of-day summary", body: "Tap to see today's biggest moves." },
  ];

  const DEBUG_USER = "d78c74f7-67f0-4707-ae52-a85bae581dc4";
  const dlog = (...a: any[]) => console.log("[nms]", ...a);

  for (const u of users || []) {
    const isDbg = u.user_id === DEBUG_USER;
    const selected: string[] = u.selected_notification_markets || [];
    const stockMarkets: Market[] = selected.filter((m: string) => m === "IN" || m === "US") as Market[];
    const wantsCrypto = selected.includes("CRYPTO");
    if (!stockMarkets.length && !wantsCrypto) { if (isDbg) dlog("dbg: no markets selected"); continue; }
    const userTz = u.user_timezone || "Asia/Kolkata";
    const userLocal = getZoneInfo(now, userTz);
    if (inQuietHours(userLocal.hour, u.quiet_hours_start ?? 22, u.quiet_hours_end ?? 7)) { if (isDbg) dlog("dbg: quiet hours"); continue; }
    if (isDbg) dlog("dbg: user reached loop", { stockMarkets, wantsCrypto, userLocal });


    for (const m of stockMarkets) {
      const info = getZoneInfo(now, MARKETS[m].zone);
      if (isWeekend(info.weekday)) continue;

      const prefs = (u.market_schedule_preferences || {})[m] || {};
      const slots = slotsForMarket(m);

      // Discrete slots — enrich midday and eod_summary with live movers.
      for (const s of slots) {
        if (!prefs[s.id]) { if (isDbg) dlog("dbg slot off", m, s.id); continue; }
        const diff = Math.abs(info.minutesOfDay - s.minute);
        if (diff > TOLERANCE) { if (isDbg) dlog("dbg slot out-of-window", m, s.id, "diff", diff, "now", info.minutesOfDay, "slotMin", s.minute); continue; }
        if (isDbg) dlog("dbg FIRING slot", m, s.id);
        let body = s.body;
        if (s.id === "midday" || s.id === "eod_summary") {
          const snap = await buildMarketSnapshot(supabase, m);
          if (snap?.body) body = snap.body;
        }
        try {
          const res = await supabase.functions.invoke("send-push", {
            body: { user_ids: [u.user_id], title: s.title, body, category: "market_session", data: { market: m, slot: s.id, dedupe_key: `${m}_${s.id}` } },
          });
          if (isDbg) dlog("dbg send-push result", m, s.id, JSON.stringify(res));
          pushed++;
        } catch (e) {
          if (isDbg) dlog("dbg send-push ERR", m, s.id, String(e));
          skipped.push({ user: u.user_id, slot: s.id, err: String(e) });
        }
      }


      // Hourly during session — fetch real top movers so the push is actionable.
      // Bucket = which whole hour since open (stable across cron ticks → dedupes correctly).
      if (prefs.hourly && hourlyShouldFire(m, info.minutesOfDay)) {
        const openMin = MARKETS[m].openH * 60 + MARKETS[m].openM;
        const hourBucket = Math.floor((info.minutesOfDay - openMin) / 60);
        const snap = await buildMarketSnapshot(supabase, m);
        const body = snap?.body || "Tap to see the latest movers and your watchlist.";
        try {
          await supabase.functions.invoke("send-push", {
            body: { user_ids: [u.user_id], title: `${MARKETS[m].emoji} ${MARKETS[m].label} • Top movers`, body, category: "market_session", data: { market: m, slot: "hourly", dedupe_key: `${m}_hourly_${hourBucket}` } },
          });
          pushed++;
        } catch (e) {
          skipped.push({ user: u.user_id, slot: "hourly", err: String(e) });
        }

      }
    }

    // Crypto — anchored to the user's own timezone (24/7, no weekend filter).
    if (wantsCrypto) {
      const cryptoPrefs = (u.market_schedule_preferences || {}).CRYPTO || {};
      for (const s of CRYPTO_SLOTS) {
        if (cryptoPrefs[s.id] === false) continue; // default ON
        if (Math.abs(userLocal.minutesOfDay - s.minute) > TOLERANCE) continue;
        try {
          await supabase.functions.invoke("send-push", {
            body: { user_ids: [u.user_id], title: s.title, body: s.body, category: "market_session", data: { market: "CRYPTO", slot: s.id, dedupe_key: `CRYPTO_${s.id}` } },
          });
          pushed++;
        } catch (e) {
          skipped.push({ user: u.user_id, slot: `CRYPTO_${s.id}`, err: String(e) });
        }
      }
    }
  }

  return new Response(JSON.stringify({ ok: true, users: users?.length ?? 0, pushed, skipped: skipped.length }), {
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
});
