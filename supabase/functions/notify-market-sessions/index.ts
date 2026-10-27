import { rejectUntrustedJobCaller } from "../_shared/auth/cronGuard.ts";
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
import { marketSlotCopy, hourlyMoversCopy, cryptoSlotCopy } from "../_shared/notificationCopy.ts";
import { isTradingDay, getHolidayName } from "../_shared/tradingCalendar.ts";
import { startJobRun, invokeSendPush, must } from "../_shared/notifications/jobRun.ts";
import { stockMiddayMinute } from "../_shared/notifications/timing.ts";

const SESSION_PAGE = 500;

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
  for (const p of ((f as any).parts ?? f)) (out as any)[p.type] = p.value;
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

interface Slot { id: string; minute: number; }

function slotsForMarket(m: Market): Slot[] {
  const { openH, openM, closeH, closeM } = MARKETS[m];
  const open = openH * 60 + openM;
  const close = closeH * 60 + closeM;
  const midday = stockMiddayMinute(m, open, close);
  return [
    { id: "pre_open_15",  minute: open - 15 },
    { id: "open",         minute: open },
    { id: "post_open_30", minute: open + 30 },
    { id: "midday",       minute: midday },
    { id: "pre_close_60", minute: close - 60 },
    { id: "close",        minute: close },
    { id: "eod_summary",  minute: close + 30 },
  ];
}

function hourlyShouldFire(market: Market, minutesOfDay: number): boolean {
  const { openH, openM, closeH, closeM } = MARKETS[market];
  const open = openH * 60 + openM;
  const close = closeH * 60 + closeM;
  // Skip the opening window entirely — the "open" slot already covers it,
  // otherwise users get the hourly + opening-bell pushes back-to-back.
  if (minutesOfDay <= open + 5 || minutesOfDay >= close) return false;
  const diff = (minutesOfDay - open) % 60;
  return diff <= 2;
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
type Snap = { topSymbol?: string; topChange?: number };
const snapshotCache = new Map<Market, Promise<Snap | null>>();

async function buildMarketSnapshot(supabase: any, market: Market): Promise<Snap | null> {
  if (snapshotCache.has(market)) return snapshotCache.get(market)!;
  const p = (async (): Promise<Snap | null> => {
    try {
      const { data, error } = await supabase.functions.invoke("market-movers", {
        body: { market },
      });
      if (error || !data) return null;
      const norm = (s: any) => {
        const sym = (s.symbol || "").replace(/\.NS$/, "");
        const raw = s.change ?? s.changePercent ?? s.change_percent ?? 0;
        const ch = typeof raw === "number" ? raw : Number(raw || 0);
        return { sym, ch };
      };
      const gainers = (data.gainers || []).slice(0, 3).map(norm);
      const losers = (data.losers || []).slice(0, 3).map(norm);
      if (!gainers.length && !losers.length) return null;
      const top = gainers[0] && losers[0]
        ? (Math.abs(gainers[0].ch) >= Math.abs(losers[0].ch) ? gainers[0] : losers[0])
        : (gainers[0] || losers[0]);
      return { topSymbol: top?.sym, topChange: top?.ch };
    } catch {
      return null;
    }
  })();
  snapshotCache.set(market, p);
  return p;
}

// --- Live crypto snapshot (Binance public 24h ticker) ---------------------
let cryptoSnapshotPromise: Promise<Snap | null> | null = null;
const ALLOWED_CRYPTO_BASES = new Set([
  "BTC","ETH","BNB","SOL","XRP","ADA","DOGE","TRX","TON","AVAX",
  "LINK","DOT","MATIC","SHIB","LTC","BCH","NEAR","UNI","ATOM","ICP",
  "APT","ARB","OP","FIL","HBAR","INJ","SUI","SEI","TIA","RNDR",
  "PEPE","WIF","BONK","FLOKI","JUP","PYTH","ORDI",
]);

async function buildCryptoSnapshot(): Promise<Snap | null> {
  if (cryptoSnapshotPromise) return cryptoSnapshotPromise;
  cryptoSnapshotPromise = (async (): Promise<Snap | null> => {
    try {
      const res = await fetch("https://api.binance.com/api/v3/ticker/24hr");
      if (!res.ok) return null;
      const data = await res.json();
      const movers: { base: string; change: number }[] = [];
      for (const t of data) {
        const sym = String(t.symbol || "");
        if (!sym.endsWith("USDT")) continue;
        const base = sym.slice(0, -4);
        if (!ALLOWED_CRYPTO_BASES.has(base)) continue;
        const change = parseFloat(t.priceChangePercent);
        if (!isFinite(change)) continue;
        movers.push({ base, change });
      }
      if (!movers.length) return null;
      const gainers = [...movers].sort((a, b) => b.change - a.change);
      const losers = [...movers].sort((a, b) => a.change - b.change);
      const top = Math.abs(gainers[0].change) >= Math.abs(losers[0].change) ? gainers[0] : losers[0];
      return { topSymbol: top.base, topChange: top.change };
    } catch {
      return null;
    }
  })();
  return cryptoSnapshotPromise;
}

function snapToMover(s: Snap | null) {
  if (!s?.topSymbol || s.topChange === undefined) return null;
  return { sym: s.topSymbol, ch: s.topChange };
}

Deno.serve(async (req) => {
  // Scheduler/backend-only job: reject anonymous and ordinary signed-in callers.
  if (req.method !== "OPTIONS") {
    const denied = await rejectUntrustedJobCaller(req, corsHeaders);
    if (denied) return denied;
  }
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const supabase = createClient(SUPABASE_URL, SERVICE_ROLE);
  let reqBody: any = {};
  try { reqBody = await req.json(); } catch { /* cron sends {} */ }
  // Dry run: evaluate targeting at an optional instant, compare against the
  // legacy full scan, and never send.
  const dryRun = reqBody?.dry_run === true;
  const atMs = dryRun && reqBody?.at ? Date.parse(String(reqBody.at)) : NaN;
  const now = Number.isFinite(atMs) ? atMs : Date.now();
  // Cron now runs every 5 minutes. Keep tolerance tight so a slot labelled
  // 8:30 fires around 8:30 — never at the neighbouring 9:00/9:15 slot.
  const TOLERANCE = 2; // minutes

  // INDEPENDENT per-market status. Logged so we can verify that a holiday in
  // one exchange never leaks into another's notification gating.
  const marketStatus: Record<Market, { trading: boolean; holiday: string | null }> = {
    IN: { trading: isTradingDay(now, "IN"), holiday: getHolidayName(now, "IN") },
    US: { trading: isTradingDay(now, "US"), holiday: getHolidayName(now, "US") },
  };
  console.log("[nms] market status", JSON.stringify(marketStatus));

  // Must match src/lib/marketHours.ts CRYPTO_SCHEDULED_SLOTS exactly.
  // Anchored in IST below, so 8:30 IST → morning brief at the user-facing
  // time advertised in Settings / Onboarding.
  const CRYPTO_SLOTS: { id: string; minute: number }[] = [
    { id: "morning_brief", minute:  8 * 60 + 30 },
    { id: "midday",        minute: 12 * 60 },
    { id: "eod_summary",   minute: 21 * 60 },
  ];

  // Group eligible recipients per (market, slot). One send-push call per group.
  const stockBuckets = new Map<string, { market: Market; slot: Slot; userIds: string[] }>();
  const hourlyBuckets = new Map<string, { market: Market; bucket: number; userIds: string[] }>();
  const cryptoBuckets = new Map<string, { slot: { id: string; minute: number }; userIds: string[] }>();

  // Date string (UTC) for dedupe-key uniqueness across days.
  const dateKey = new Date(now).toISOString().slice(0, 10);

  // Cheap pre-check: every slot is anchored to a market/IST clock (not the
  // user's), so if nothing is due right now no user can match — skip the
  // database entirely. Most 5-minute runs end here.
  const slotDueNow = (() => {
    for (const m of ["IN", "US"] as Market[]) {
      const info = getZoneInfo(now, MARKETS[m].zone);
      if (slotsForMarket(m).some((s) => Math.abs(info.minutesOfDay - s.minute) <= TOLERANCE)) return true;
      if (hourlyShouldFire(m, info.minutesOfDay)) return true;
    }
    const ist = getZoneInfo(now, "Asia/Kolkata");
    return CRYPTO_SLOTS.some((s) => Math.abs(ist.minutesOfDay - s.minute) <= TOLERANCE);
  })();
  if (!slotDueNow) {
    return new Response(JSON.stringify({ ok: true, skipped: "no_slot_due" }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  // Due-slot conditions -> the database returns only users whose saved
  // schedule matches something due now (slots use exchange/IST clocks).
  const conds: { kind: string; market: string; pref: string }[] = [];
  for (const m of ["IN", "US"] as Market[]) {
    const info = getZoneInfo(now, MARKETS[m].zone);
    for (const s of slotsForMarket(m)) {
      if (Math.abs(info.minutesOfDay - s.minute) <= TOLERANCE) {
        conds.push({ kind: "stock", market: m, pref: s.id }, { kind: "sub", market: m, pref: s.id });
      }
    }
    if (hourlyShouldFire(m, info.minutesOfDay)) conds.push({ kind: "stock", market: m, pref: "hourly" });
  }
  {
    const ist = getZoneInfo(now, "Asia/Kolkata");
    for (const s of CRYPTO_SLOTS) if (Math.abs(ist.minutesOfDay - s.minute) <= TOLERANCE) conds.push({ kind: "crypto", market: "CRYPTO", pref: s.id });
  }
  const useLegacyScan = dryRun && reqBody?.legacy === true;

  const run = await startJobRun(supabase, "notify-market-sessions", { market_status: marketStatus, dry_run: dryRun, at: new Date(now).toISOString(), due_conditions: conds, targeting: useLegacyScan ? "legacy_full_scan" : "due_users" });
  const c = run.counters;
  let usersScanned = 0, pages = 0;
  try {
  let after: string | null = null;
  for (;;) {
    const users = (useLegacyScan
      ? must("market_session_users", await supabase.rpc("market_session_users", { p_after: after, p_limit: SESSION_PAGE }))
      : must("market_session_due_users", await supabase.rpc("market_session_due_users", { p_conds: conds, p_after: after, p_limit: SESSION_PAGE }))) as any[];
    if (!users.length) break;
    pages++;
    usersScanned += users.length;

    for (const u of users) {
    const selected: string[] = u.selected_notification_markets || [];
    const stockMarkets: Market[] = selected.filter((m: string) => m === "IN" || m === "US") as Market[];
    const wantsCrypto = selected.includes("CRYPTO");
    if (!stockMarkets.length && !wantsCrypto) continue;
    const userTz = u.user_timezone || "Asia/Kolkata";
    const userLocal = getZoneInfo(now, userTz);
    // Quiet hours feature was removed from the app — no longer enforced here.

    // Determine which stock markets are *actually trading today* (weekend +
    // exchange-holiday aware). Closed markets are skipped entirely and, if the
    // user also has crypto enabled, their stock slots are replaced with a
    // crypto push at the same slot time so the user still gets a useful
    // notification instead of a misleading "Market opening in 15 minutes".
    const closedStockMarkets: Market[] = [];

    for (const m of stockMarkets) {
      const info = getZoneInfo(now, MARKETS[m].zone);
      const tradingToday = !isWeekend(info.weekday) && isTradingDay(now, m);
      if (!tradingToday) {
        closedStockMarkets.push(m);
        continue;
      }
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
      // F-05: crypto is 24x7 and global — anchor slots to a fixed reference
      // timezone (IST) instead of each user's local zone. Otherwise the same
      // user who travels (or whose device TZ changes) gets a second
      // `morning_brief` in the same calendar day.
      const cryptoLocal = getZoneInfo(now, "Asia/Kolkata");
      const cryptoPrefs = (u.market_schedule_preferences || {}).CRYPTO || {};
      for (const s of CRYPTO_SLOTS) {
        if (cryptoPrefs[s.id] === false) continue;
        if (Math.abs(cryptoLocal.minutesOfDay - s.minute) > TOLERANCE) continue;
        const key = `CRYPTO__${s.id}`;
        if (!cryptoBuckets.has(key)) cryptoBuckets.set(key, { slot: s, userIds: [] });
        cryptoBuckets.get(key)!.userIds.push(u.user_id);
      }

      // ── Crypto substitution for closed stock markets ──
      // If a stock market the user follows is closed today (weekend/holiday),
      // surface a crypto-flavoured push at each of that market's scheduled
      // slot times so the time slot isn't silent and we never claim a closed
      // exchange is "opening" or having a "midday summary".
      for (const m of closedStockMarkets) {
        const info = getZoneInfo(now, MARKETS[m].zone);
        const prefs = (u.market_schedule_preferences || {})[m] || {};
        for (const s of slotsForMarket(m)) {
          if (!prefs[s.id]) continue;
          if (Math.abs(info.minutesOfDay - s.minute) > TOLERANCE) continue;
          const key = `CRYPTO_SUB__${m}__${s.id}`;
          // Reuse the cryptoBuckets shape with a synthetic slot id so the
          // dedupe key is unique per replaced stock slot.
          if (!cryptoBuckets.has(key)) {
            cryptoBuckets.set(key, {
              slot: { id: `sub_${m.toLowerCase()}_${s.id}`, minute: s.minute },
              userIds: [],
            });
          }
          cryptoBuckets.get(key)!.userIds.push(u.user_id);
        }
      }
    }
  }

    after = users[users.length - 1].user_id;
    if (users.length < SESSION_PAGE) break;
  }
  } catch (e) {
    console.error("[nms] targeting failed", String(e));
    await run.fail(e, { users_scanned: usersScanned, pages });
    return new Response(JSON.stringify({ status: "failed", error: String((e as any)?.message || e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
  c.records_examined = usersScanned;
  if (dryRun) {
    const summarize = (m: Map<string, { userIds: string[] }>) =>
      Object.fromEntries([...m].map(([k, v]) => [k, { count: v.userIds.length, ids_hash: [...v.userIds].sort().join(",").length + ":" + [...v.userIds].sort().slice(0, 3).join(",") }]));
    const out = { dry_run: true, at: new Date(now).toISOString(), targeting: useLegacyScan ? "legacy_full_scan" : "due_users", users_scanned: usersScanned, pages, stock: summarize(stockBuckets), hourly: summarize(hourlyBuckets), crypto: summarize(cryptoBuckets) };
    await run.complete(out);
    return new Response(JSON.stringify(out), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }

  // Map a per-slot id to the top-level Notification-types preference column
  // so each Settings toggle (Market open reminder / Market close reminder /
  // Daily market summary) independently gates delivery. The cron has already
  // enforced the per-slot toggle in `market_schedule_preferences`; this
  // secondary gate makes sure disabling a category in Settings also stops
  // the corresponding slots from going out.
  const slotCategory = (slotId: string): string => {
    if (slotId === "pre_close_60" || slotId === "close") return "market_close";
    if (slotId === "midday" || slotId === "eod_summary") return "daily_summary";
    // pre_open_15, open, post_open_30, morning_brief, hourly
    return "market_open";
  };

  const sessionData = (market: Market | "CRYPTO", slotId: string, dedupeKey: string, deepLink?: string) => {
    const preferenceCategory = slotCategory(slotId);
    const base: Record<string, any> = {
      market,
      slot: slotId,
      preference_category: preferenceCategory,
      type: preferenceCategory,
      dedupe_key: dedupeKey,
    };
    if (deepLink) {
      base.deep_link = deepLink;
      base.url = deepLink;
    }
    return base;
  };

  const stockDeepLink = (market: Market, snap: Snap | null): string => {
    if (snap?.topSymbol) {
      const sym = market === "IN" && !/\.NS$|\.BO$/i.test(snap.topSymbol)
        ? `${snap.topSymbol}.NS`
        : snap.topSymbol;
      return `/stock/${encodeURIComponent(sym)}`;
    }
    return market === "US" ? "/stocks/us-market" : "/";
  };
  const cryptoDeepLink = (snap: Snap | null): string => {
    if (snap?.topSymbol) return `/crypto/${encodeURIComponent(snap.topSymbol + "USDT")}`;
    return "/crypto";
  };

  // Fan out — one invoke per bucket chunk; failures are counted, not hidden.
  const tasks: Promise<any>[] = [];
  let pushed = 0, bucketErrors = 0;
  const pushChunks = async (ids: string[], body: Record<string, unknown>) => {
    for (let i = 0; i < ids.length; i += SESSION_PAGE) {
      const slice = ids.slice(i, i + SESSION_PAGE);
      c.recipients_found += slice.length;
      const r = await invokeSendPush(supabase, { ...body, user_ids: slice });
      pushed += slice.length;
      c.notifications_queued += slice.length;
      c.sent += r?.sent ?? 0;
      c.failed += r?.failed ?? 0;
      c.devices_found += r?.devices ?? 0;
    }
  };

  for (const { market, slot, userIds } of stockBuckets.values()) {
    if (!userIds.length) continue;
    tasks.push((async () => {
      const snap = await buildMarketSnapshot(supabase, market);
      const { title, body } = marketSlotCopy(slot.id, MARKETS[market], snapToMover(snap));
      const dedupeKey = `${market}_${slot.id}_${dateKey}`;
      const deepLink = stockDeepLink(market, snap);
      await pushChunks(userIds, { title, body, category: "market_session",
                market_region: market,
                data: sessionData(market, slot.id, dedupeKey, deepLink),
                ignore_daily_cap: true });
    })().catch((e) => { bucketErrors++; console.error("[nms] stock bucket err", market, slot.id, String(e)); }));
  }

  for (const { market, bucket, userIds } of hourlyBuckets.values()) {
    if (!userIds.length) continue;
    tasks.push((async () => {
      const snap = await buildMarketSnapshot(supabase, market);
      const { title, body } = hourlyMoversCopy(MARKETS[market], snapToMover(snap));
      const dedupeKey = `${market}_hourly_${dateKey}_${bucket}`;
      const deepLink = stockDeepLink(market, snap);
      await pushChunks(userIds, { title, body, category: "market_session",
                market_region: market,
                data: sessionData(market, "hourly", dedupeKey, deepLink),
                ignore_daily_cap: true });
    })().catch((e) => { bucketErrors++; console.error("[nms] hourly bucket err", market, bucket, String(e)); }));
  }

  for (const { slot, userIds } of cryptoBuckets.values()) {
    if (!userIds.length) continue;
    tasks.push((async () => {
      const snap = await buildCryptoSnapshot();
      const { title, body } = cryptoSlotCopy(slot.id, snapToMover(snap));
      const dedupeKey = `CRYPTO_${slot.id}_${dateKey}`;
      const deepLink = cryptoDeepLink(snap);
      await pushChunks(userIds, { title, body, category: "market_session",
                market_region: "CRYPTO",
                data: sessionData("CRYPTO", slot.id, dedupeKey, deepLink),
                ignore_daily_cap: true });
    })().catch((e) => { bucketErrors++; console.error("[nms] crypto bucket err", slot.id, String(e)); }));
  }




  await Promise.all(tasks);

  const summary = {
    users: usersScanned, pages,
    buckets: { stock: stockBuckets.size, hourly: hourlyBuckets.size, crypto: cryptoBuckets.size },
    pushed, bucket_errors: bucketErrors,
  };
  if (bucketErrors) await run.fail(new Error(`${bucketErrors} bucket send(s) failed`), summary);
  else await run.complete(summary);
  return new Response(JSON.stringify({ ok: bucketErrors === 0, ...summary }), {
    status: bucketErrors ? 500 : 200,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
});
