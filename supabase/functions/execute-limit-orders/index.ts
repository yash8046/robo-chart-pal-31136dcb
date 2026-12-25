import { rejectUntrustedJobCaller } from "../_shared/auth/cronGuard.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";
import { getYahooBase } from "../_shared/apiSettings.ts";
import { providerSymbol } from "../_shared/market/symbols.ts";
import { orderEndsAt } from "../_shared/market/orderLifetime.ts";
import { holidayRowsToMap } from "../_shared/options/settings.ts";
import { isTradingDay, setIndianHolidays } from "../_shared/tradingCalendar.ts";
import { orderEndedCopy, orderFillCopy } from "../_shared/notificationCopy.ts";
import { createPushBatcher, type JobCounters } from "../_shared/notifications/jobRun.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const PRICE_TIMEOUT_MS = 4500;

type RunCounters = {
  triggered: number;
  filled: number;
  failed: number;
  skipped: number;
  errors: number;
};

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

// M2 FIX: Use Intl.DateTimeFormat.formatToParts instead of locale-fragile
// `new Date(toLocaleString(...))` — the latter mis-parses in non-US locales
// and around DST boundaries, which can wrongly toggle market-open windows.
function nowInTz(tz: string): { day: number; mins: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(new Date());
  const wd = parts.find((p) => p.type === "weekday")?.value || "Mon";
  const hour = Number(parts.find((p) => p.type === "hour")?.value || 0) % 24;
  const minute = Number(parts.find((p) => p.type === "minute")?.value || 0);
  const dayMap: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return { day: dayMap[wd] ?? 1, mins: hour * 60 + minute };
}

function isIndianMarketOpen(): boolean {
  const now = Date.now();
  if (!isTradingDay(now, "IN")) return false;
  const { day, mins } = nowInTz("Asia/Kolkata");
  if (day === 0 || day === 6) return false;
  return mins >= 555 && mins <= 930;
}

// US regular session is 9:30am – 4:00pm ET (570 – 960 mins).
// We intentionally delay limit-order execution for the first 5 minutes after
// the opening bell so the market can stabilise (auction imbalances, opening
// spikes, thin liquidity). Orders stay queued and execute from 9:35am ET.
const US_OPEN_STABILISATION_MINS = 5;
function isUSMarketOpen(): boolean {
  const now = Date.now();
  if (!isTradingDay(now, "US")) return false;
  const { day, mins } = nowInTz("America/New_York");
  if (day === 0 || day === 6) return false;
  return mins >= 570 + US_OPEN_STABILISATION_MINS && mins <= 960;
}


function isIndianSymbol(yahooSymbol: string): boolean {
  return yahooSymbol.endsWith(".NS") || yahooSymbol.endsWith(".BO") || yahooSymbol.startsWith("^");
}

function isCryptoSymbol(yahooSymbol: string): boolean {
  // L6 FIX: only treat USD-quoted crypto pairs as crypto. A `*-INR` pair would
  // already be in INR and must not be FX-converted a second time downstream.
  return /-(USD|USDT)$/i.test(yahooSymbol);
}

// Returns the epoch-ms of the start of the current trading day in the asset's
// local timezone (00:00 IST for India, 00:00 ET for US). Used to restrict
// candle-replay to today only — never fill against yesterday's wicks.
function startOfTradingDayMs(isIndian: boolean): number {
  const tz = isIndian ? "Asia/Kolkata" : "America/New_York";
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false,
  }).formatToParts(new Date());
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value || 0);
  const y = get("year"), mo = get("month"), d = get("day");
  const h = get("hour"), mi = get("minute"), s = get("second");
  // Difference between "now" and "now-in-tz" gives the tz offset; subtract today's
  // wall-clock h/m/s to get midnight in the asset's local timezone.
  return Date.now() - (h * 3600 + mi * 60 + s) * 1000
    // No-op references so y/mo/d are not flagged as unused while keeping logic clear.
    + (y && mo && d ? 0 : 0);
}

function cleanPrice(value: unknown): number | null {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

async function fetchYahooPrice(symbol: string): Promise<{ price: number | null; error?: string }> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), PRICE_TIMEOUT_MS);
  try {
    const url = `${await getYahooBase()}/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1m&range=1d&includePrePost=false&_=${Date.now()}`;
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36" },
    });
    const text = await res.text();
    if (!res.ok) return { price: null, error: `Yahoo ${res.status}: ${text.slice(0, 160)}` };
    const data = JSON.parse(text);
    const meta = data?.chart?.result?.[0]?.meta;
    const price = cleanPrice(meta?.regularMarketPrice ?? meta?.previousClose);
    return { price, error: price ? undefined : "Yahoo price missing/invalid" };
  } catch (e) {
    return { price: null, error: e instanceof Error ? e.message : String(e) };
  } finally {
    clearTimeout(timeout);
  }
}

// Fetches highest-high, lowest-low and last close over the last ~hour.
// Used for "candle replay" trigger detection: if an order's limit was touched
// at ANY point during the past hour (wick included), we fill at the limit price.
// Works 24/7 for stocks (returns last available band when market is closed)
// and for crypto (BTC-USD, ETH-USD, etc. via Yahoo).
type Candle = { ts: number; open: number; high: number; low: number; close: number };
type Band = { high: number | null; low: number | null; last: number | null; candles: Candle[]; metaPrice: number | null; error?: string };

async function fetchYahooBand(symbol: string): Promise<Band> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), PRICE_TIMEOUT_MS);
  try {
    // 2m interval × 1d range → covers latest session. We filter per-order by created_at below.
    const url = `${await getYahooBase()}/v8/finance/chart/${encodeURIComponent(symbol)}?interval=2m&range=1d&includePrePost=false&_=${Date.now()}`;
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36" },
    });
    const text = await res.text();
    if (!res.ok) return { high: null, low: null, last: null, candles: [], metaPrice: null, error: `Yahoo ${res.status}: ${text.slice(0, 160)}` };
    const data = JSON.parse(text);
    const result = data?.chart?.result?.[0];
    const meta = result?.meta;
    const ts: number[] = (result?.timestamp ?? []) as number[];
    const quote = result?.indicators?.quote?.[0];
    const hi = quote?.high ?? [];
    const lo = quote?.low ?? [];
    const cl = quote?.close ?? [];
    const op = quote?.open ?? [];
    const candles: Candle[] = [];
    for (let i = 0; i < ts.length; i++) {
      const h = Number(hi[i]); const l = Number(lo[i]); const c = Number(cl[i]); const o = Number(op[i]);
      if (Number.isFinite(h) && Number.isFinite(l) && h > 0 && l > 0) {
        const close = Number.isFinite(c) && c > 0 ? c : (h + l) / 2;
        candles.push({ ts: Number(ts[i]) * 1000, open: Number.isFinite(o) && o > 0 ? o : close, high: h, low: l, close });
      }
    }
    const metaPrice = cleanPrice(meta?.regularMarketPrice ?? meta?.previousClose);
    if (!candles.length) {
      if (metaPrice) return { high: metaPrice, low: metaPrice, last: metaPrice, candles: [], metaPrice };
      return { high: null, low: null, last: null, candles: [], metaPrice: null, error: "no candles and no meta price" };
    }
    const high = Math.max(...candles.map((c) => c.high));
    const low = Math.min(...candles.map((c) => c.low));
    const last = candles[candles.length - 1].close;
    return { high, low, last, candles, metaPrice };
  } catch (e) {
    return { high: null, low: null, last: null, candles: [], metaPrice: null, error: e instanceof Error ? e.message : String(e) };
  } finally {
    clearTimeout(timeout);
  }
}

// Compute the high/low band ONLY from candles formed strictly after a reference time
// (typically the order's created_at). This prevents a limit placed during off-hours
// from being immediately filled against stale intraday wicks from earlier in the day.
function bandSince(band: Band, sinceMs: number): { high: number | null; low: number | null; last: number | null; candles: Candle[] } {
  const eligible = band.candles.filter((c) => c.ts > sinceMs);
  if (!eligible.length) return { high: null, low: null, last: null, candles: [] };
  return {
    high: Math.max(...eligible.map((c) => c.high)),
    low: Math.min(...eligible.map((c) => c.low)),
    last: eligible[eligible.length - 1].close,
    candles: eligible,
  };
}

/**
 * Realistic fill price with price improvement.
 *
 * A limit order must never fill WORSE than its limit, but it should fill at the
 * actual traded price when that price is BETTER:
 *   SELL limit 10, market trading at 11 → sold at 11 (not 10)
 *   BUY  limit 10, market trading at 9  → bought at 9 (not 10)
 *
 * We replay the eligible candles, find the first one that touched the limit,
 * and use that candle's open when it already sits on the favourable side
 * (a gap / marketable order); otherwise the limit is exactly where the fill
 * happened intrabar.
 * `mode`: "protective" (stop-loss) fills at the trigger or worse (gap through).
 */
function resolveFillPrice(
  side: "buy" | "sell",
  limit: number,
  candlesInr: { open: number; high: number; low: number; close: number }[],
  mode: "limit" | "protective" = "limit",
): number {
  const better = (a: number, b: number) => (side === "sell" ? Math.max(a, b) : Math.min(a, b));
  const worse = (a: number, b: number) => (side === "sell" ? Math.min(a, b) : Math.max(a, b));
  const touched = (c: { high: number; low: number }) =>
    mode === "protective"
      ? (side === "sell" ? c.low <= limit : c.high >= limit)
      : (side === "sell" ? c.high >= limit : c.low <= limit);
  for (const c of candlesInr) {
    if (!touched(c)) continue;
    // Protective (SL) orders slip in the unfavourable direction on a gap.
    return mode === "protective" ? worse(limit, c.open) : better(limit, c.open);
  }
  return limit;
}

// BUG-05 fix: persist the live FX in system_settings and fall back to the last
// stored value during an FX-API outage instead of a frozen 85.5 constant.
async function fetchUsdToInr(supabase: ReturnType<typeof createClient>): Promise<number> {
  const { price } = await fetchYahooPrice("USDINR=X");
  if (price && price > 50 && price < 200) {
    // Best effort — never block the cron on this write.
    supabase.from("system_settings").upsert({
      key: "usd_inr_rate",
      value: { rate: price, source: "yahoo", updated_at: new Date().toISOString() },
      updated_at: new Date().toISOString(),
    }, { onConflict: "key" }).then(() => {}, () => {});
    return price;
  }
  // Read last-known rate from DB; fall back to 85.5 only if even that is missing.
  try {
    const { data } = await supabase.from("system_settings").select("value").eq("key", "usd_inr_rate").maybeSingle();
    const stored = Number((data?.value as { rate?: number } | null)?.rate);
    if (stored && stored > 50 && stored < 200) return stored;
  } catch { /* ignore */ }
  return 85.5;
}

function logTrace(payload: Record<string, unknown>) {
  console.log(JSON.stringify({ service: "execute-limit-orders", ts: new Date().toISOString(), ...payload }));
}

Deno.serve(async (req) => {
  // Scheduler/backend-only job: reject anonymous and ordinary signed-in callers.
  if (req.method !== "OPTIONS") {
    const denied = await rejectUntrustedJobCaller(req, corsHeaders);
    if (denied) return denied;
  }
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  const url = new URL(req.url);
  let requestBody: Record<string, unknown> = {};
  try {
    const rawBody = await req.text();
    requestBody = rawBody.trim() ? JSON.parse(rawBody) : {};
  } catch {
    requestBody = {};
  }
  const force = url.searchParams.get("force") === "true" || requestBody.force === true || requestBody.force === "true";
  const authHeader = req.headers.get("authorization") || "";
  const apiKeyHeader = req.headers.get("apikey") || "";
  const executionTokenHeader = req.headers.get("x-execution-token") || "";
  const executionTokenBody = typeof requestBody.execution_token === "string" ? requestBody.execution_token : "";
  const isTrustedBackendCall = authHeader === `Bearer ${SUPABASE_SERVICE_ROLE_KEY}` || apiKeyHeader === SUPABASE_SERVICE_ROLE_KEY || executionTokenHeader === SUPABASE_SERVICE_ROLE_KEY || executionTokenBody === SUPABASE_SERVICE_ROLE_KEY;

  if (force && !isTrustedBackendCall) {
    logTrace({ stage: "force_rejected", error: "missing_service_role_authorization" });
    return jsonResponse({ error: "force execution requires trusted authorization" }, 401);
  }

  const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
  const { data: holidays } = await supabase.from("trading_holidays")
    .select("holiday_date,exchange,name,is_full_day").eq("exchange", "NSE");
  if (holidays) setIndianHolidays(holidayRowsToMap(holidays));
  const indianOpen = isIndianMarketOpen();
  const usOpen = isUSMarketOpen();

  // COST OPTIMIZATION: when both exchanges are closed (nights, weekends, holidays)
  // skip the entire run — no order reads, no Yahoo calls, no FX fetches.
  if (!force && !indianOpen && !usOpen) {
    logTrace({ stage: "run_skipped_markets_closed" });
    return jsonResponse({ skipped: true, reason: "all_markets_closed" });
  }

  const counters: RunCounters = { triggered: 0, filled: 0, failed: 0, skipped: 0, errors: 0 };
  const results: string[] = [];
  let runId: string | null = null;
  let pendingCount = 0;

  // COST OPTIMIZATION: Only persist meaningful events to DB.
  // High-frequency noise (market_check, trigger_compare not_triggered, price_fetch,
  // fx_rate, pending_orders_loaded, market_closed_skip, ioc_*, expiry, timeout_no_fill)
  // is logged to console only. This eliminates ~95% of order_execution_events writes.
  const PERSIST_STAGES = new Set([
    "rpc_result",
    "notification_sent",
    "notification_error",
    "price_invalid",
    "order_unhandled_error",
    "force_rejected",
  ]);
  const PERSIST_TRIGGER_RESULTS = new Set(["triggered", "filled", "failed"]);

  const trace = async (payload: Record<string, unknown>) => {
    logTrace({ run_id: runId, ...payload });
    if (!runId) return;
    const stage = String(payload.stage || "unknown");
    const trig = payload.trigger_result ? String(payload.trigger_result) : "";
    const shouldPersist =
      PERSIST_STAGES.has(stage) ||
      PERSIST_TRIGGER_RESULTS.has(trig) ||
      !!payload.error;
    if (!shouldPersist) return;
    try {
      await supabase.from("order_execution_events").insert({
        run_id: runId,
        order_id: payload.order_id ?? null,
        user_id: payload.user_id ?? null,
        stage,
        symbol: payload.symbol ?? null,
        yahoo_symbol: payload.yahoo_symbol ?? null,
        side: payload.side ?? null,
        order_category: payload.order_category ?? null,
        current_price: payload.current_price ?? null,
        limit_price: payload.limit_price ?? null,
        market_open: payload.market_open ?? null,
        trigger_result: payload.trigger_result ?? null,
        rpc_name: payload.rpc_name ?? null,
        rpc_result: payload.rpc_result ?? null,
        error: payload.error ? String(payload.error) : null,
        metadata: payload,
      });
    } catch (e) {
      console.warn("order_execution_events insert failed", e);
    }
  };

  try {
    // Cheap early-exit: if there are literally zero actionable orders, skip
    // creating an order_execution_runs row entirely. Previously every no-op
    // cron tick wrote a run row (288/day of pure noise).
    const { data: existsCheck } = await supabase
      .from("limit_orders")
      .select("id")
      .in("status", ["pending", "open", "triggered"])
      .limit(1);
    if (!force && (!existsCheck || existsCheck.length === 0)) {
      return jsonResponse({ message: "No pending orders (early exit)", run_id: null, results: [] });
    }

    const { data: runRow } = await supabase
      .from("order_execution_runs")
      .insert({
        source: force ? "manual_force" : "cron",
        force,
        indian_market_open: indianOpen,
        us_market_open: usOpen,
        status: "running",
      })
      .select("id")
      .single();
    runId = runRow?.id ?? null;

    await trace({ stage: "cron_start", force, indian_market_open: indianOpen, us_market_open: usOpen });


    // NOTE: Runs 24/7 — uses last-hour OHLC band to fill orders that were
    // triggered intra-hour for stocks (when market was open) AND crypto (always live).
    // No market-open gating here; the candle replay handles closed-market windows
    // by returning a single-point band (last close), which simply won't trigger
    // anything new.



    // BUG-06 fix: paginate through all active orders instead of capping at 500.
    // Previously, orders beyond #500 (sorted by created_at ASC) would starve
    // and never fill. We now loop in pages until exhausted.
    const PAGE_SIZE = 500;
    const HARD_CAP = 10000; // safety upper bound per cron run
    const allOrders: any[] = [];
    let pageFrom = 0;
    while (allOrders.length < HARD_CAP) {
      const { data: page, error: fetchErr } = await supabase
        .from("limit_orders")
        .select("*")
        .in("status", ["pending", "open", "triggered"])
        .order("created_at", { ascending: true })
        .range(pageFrom, pageFrom + PAGE_SIZE - 1);
      if (fetchErr) throw fetchErr;
      if (!page || page.length === 0) break;
      allOrders.push(...page);
      if (page.length < PAGE_SIZE) break;
      pageFrom += PAGE_SIZE;
    }
    const orders = allOrders;
    pendingCount = orders.length;
    results.push(`Found ${pendingCount} active order(s)`);
    await trace({ stage: "pending_orders_loaded", pending_count: pendingCount });

    if (!orders.length) {
      await supabase.from("order_execution_runs").update({
        finished_at: new Date().toISOString(),
        pending_count: 0,
        status: "success",
      }).eq("id", runId);
      return jsonResponse({ message: "No pending orders", run_id: runId, results: [] });
    }

    const usdToInr = await fetchUsdToInr(supabase);
    results.push(`USD/INR rate: ${usdToInr}`);
    await trace({ stage: "fx_rate", symbol: "USDINR=X", current_price: usdToInr });

    const now = Date.now();
    const bandCache = new Map<string, Band>();
    const getBand = async (symbol: string) => {
      if (bandCache.has(symbol)) return bandCache.get(symbol)!;
      const band = await fetchYahooBand(symbol);
      bandCache.set(symbol, band);
      await trace({ stage: "price_fetch", symbol, current_price: band.last, error: band.error });
      return band;
    };

    // Sent together at the end: single calls are limited to about 30 per run.
    // server_track is needed because the database has already written the inbox row of a fill,
    // and send-push took that row as proof that the push had been sent. No fill was ever pushed.
    const pushCounters = { notifications_queued: 0, sent: 0, failed: 0, devices_found: 0 } as JobCounters;
    const pushes = createPushBatcher(supabase, pushCounters, "execute-limit-orders");
    const linkOf = (symbol: string) => /(USDT|USDC|BUSD|FDUSD|TUSD)$/i.test(symbol)
      ? `/crypto/${encodeURIComponent(symbol)}` : `/stock/${encodeURIComponent(symbol)}`;
    /** Amounts in the currency the order was placed in, at the rate of that moment. */
    const formatterFor = async (order: { user_id: string; price_currency?: string | null; fx_rate_at_placement?: number | string | null }) => {
      let currency = String(order.price_currency || "").toUpperCase();
      const placedAt = Number(order.fx_rate_at_placement) || 0;
      if (currency !== "USD" && currency !== "INR") { // placed before the currency was stored
        const { data: prof } = await supabase.from("profiles").select("display_currency").eq("id", order.user_id).maybeSingle();
        currency = prof?.display_currency === "USD" ? "USD" : "INR";
      }
      const fx = placedAt > 50 && placedAt < 200 ? placedAt : usdToInr;
      return (inr: number) => {
        const usd = currency === "USD";
        const amount = Math.abs(usd ? inr / fx : inr).toLocaleString(usd ? "en-US" : "en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        return `${inr < 0 ? "-" : ""}${usd ? "$" : "₹"}${amount}`;
      };
    };

    for (const order of orders) {
      try {
        const fetchSymbol = providerSymbol(order.yahoo_symbol || order.symbol);
        const isIndian = isIndianSymbol(fetchSymbol);
        const isCrypto = isCryptoSymbol(fetchSymbol);
        const base = {
          order_id: order.id,
          user_id: order.user_id,
          symbol: order.symbol,
          yahoo_symbol: fetchSymbol,
          side: order.side,
          order_category: order.order_category,
          limit_price: order.limit_price,
          market_open: true, // 24/7 mode: candle replay always evaluates
        };
        const expire = async (reason: string, stage: string, price: number | null = null) => {
          const { data, error } = await supabase.rpc("expire_limit_order", { _user_id: order.user_id, _order_id: order.id, _reason: reason });
          const failure = error?.message ?? data?.error;
          if (failure) counters.errors++;
          else counters.skipped++;
          await trace({ ...base, stage, current_price: price, trigger_result: failure ? null : "expired", error: failure });
          // A stop-loss or target that ends is part of its position, not an order of its own.
          if (failure || order.order_category === "stop_loss" || order.order_category === "target") return;
          const { title, body } = orderEndedCopy({
            symbol: order.stock_name || order.symbol, side: order.side, quantity: Number(order.quantity),
            priceText: (await formatterFor(order))(Number(order.limit_price)), reason,
          });
          await pushes.add({
            user_ids: [order.user_id], category: "limit_filled", server_track: true, title, body,
            data: { type: "limit_order_ended", symbol: order.symbol, orderId: order.id, dedupe_key: `limit_ended:${order.id}`, url: linkOf(order.symbol) },
          });
        };

        // The end of an order needs neither a price nor an open market. Checking it
        // first releases the cash even when the share can no longer be quoted.
        const endsAt = isCrypto ? null : orderEndsAt(order, isIndian ? "IN" : "US");
        if (endsAt !== null && now >= endsAt && !force) {
          await expire("expired_eod", "expiry");
          continue;
        }

        // Per-asset market-open gate. Crypto trades 24/7; stocks must be in session.
        const marketOpenForOrder = isCrypto ? true : (isIndian ? indianOpen : usOpen);
        if (!marketOpenForOrder && !force) {
          counters.skipped++;
          await trace({ ...base, stage: "market_closed_skip", market_open: false, trigger_result: "market_closed" });
          continue;
        }

        const band = await getBand(fetchSymbol);
        if (band.high == null || band.low == null || band.last == null) {
          counters.errors++;
          results.push(`${order.symbol}: no price data`);
          await trace({ ...base, stage: "price_invalid", trigger_result: "no_price", error: band.error });
          continue;
        }

        // Eligible candles = formed AFTER order creation AND inside today's session
        // for the asset's local timezone. Never fill against prior-day wicks.
        const createdMs = order.created_at ? new Date(order.created_at).getTime() : 0;
        const sessionStartMs = isCrypto ? 0 : startOfTradingDayMs(isIndian);
        const cutoffMs = Math.max(createdMs, sessionStartMs);
        const eligible = bandSince(band, cutoffMs);
        const fx = isIndian ? 1 : usdToInr;
        const fullHighInr = band.high * fx;
        const fullLowInr = band.low * fx;
        const lastInr = band.last * fx;
        const highInr = eligible.high != null ? eligible.high * fx : NaN;
        const lowInr = eligible.low != null ? eligible.low * fx : NaN;
        const eligibleLastInr = eligible.last != null ? eligible.last * fx : lastInr;
        if (!Number.isFinite(lastInr) || lastInr <= 0) {
          counters.errors++;
          await trace({ ...base, stage: "price_invalid", current_price: lastInr, trigger_result: "nan_or_zero" });
          continue;
        }

        const expiresAtReached = !!order.expires_at && now >= new Date(order.expires_at).getTime();

        let triggered = false;
        let reason = "limit_triggered";
        let fillPrice = eligibleLastInr;
        let rpcName = order.order_kind === "sip_sell"
          ? "execute_sip_sell_order"
          : (order.side === "sell" ? "execute_limit_sell_order" : "execute_limit_buy_order");

        const hasEligibleCandle = Number.isFinite(highInr) && Number.isFinite(lowInr);
        // Eligible candles converted into account currency (INR) for fill math.
        const eligibleCandlesInr = eligible.candles.map((c) => ({
          open: c.open * fx, high: c.high * fx, low: c.low * fx, close: c.close * fx,
        }));


        // Candle-replay trigger: did a candle that formed AFTER this order was placed
        // touch the limit? BUY/LONG fills when low <= limit. SELL/SHORT when high >= limit.
        if (order.order_category === "stop_loss" || order.order_category === "target") {
          rpcName = "execute_bracket_leg";
          if (hasEligibleCandle) {
            if (order.order_category === "stop_loss") {
              triggered = order.side === "sell" ? lowInr <= order.limit_price : highInr >= order.limit_price;
            } else {
              triggered = order.side === "sell" ? highInr >= order.limit_price : lowInr <= order.limit_price;
            }
          }
          reason = `${order.order_category}_triggered`;
          if (triggered) {
            fillPrice = resolveFillPrice(
              order.side === "sell" ? "sell" : "buy",
              Number(order.limit_price),
              eligibleCandlesInr,
              order.order_category === "stop_loss" ? "protective" : "limit",
            );
          }
        } else {
          const limitTriggered = hasEligibleCandle
            && (order.side === "sell" ? highInr >= order.limit_price : lowInr <= order.limit_price);
          // Treat expires_at as an implicit timeout for DAY orders with
          // allow_market_fallback so they fill at market at close instead of
          // silently expiring.
          const timedOut = (!!order.timeout_at && now >= new Date(order.timeout_at).getTime()) || expiresAtReached;
          const isIOC = order.time_in_force === "IOC";
          const useFallback = !limitTriggered && (timedOut || isIOC) && order.allow_market_fallback;
          triggered = force || limitTriggered || useFallback;
          reason = force ? "force_fill" : useFallback ? (timedOut ? "timeout_market_fill" : "market_fallback") : "limit_triggered";
          // Price improvement: fill at the traded price when it is better than
          // the limit (e.g. SELL limit ₹10 while the stock trades at ₹11 → ₹11),
          // never worse.
          if (limitTriggered && !force) {
            fillPrice = resolveFillPrice(
              order.side === "sell" ? "sell" : "buy",
              Number(order.limit_price),
              eligibleCandlesInr,
              "limit",
            );
          }
          // force or market fallback → fill at current last price (lastInr already set above)
          if (useFallback || force) fillPrice = lastInr;

          if (!triggered && isIOC) {
            await expire("ioc_not_triggered", "ioc_not_triggered", lastInr);
            continue;
          }
          if (!triggered && timedOut && !order.allow_market_fallback) {
            await expire("timeout_no_fill", "timeout_no_fill", lastInr);
            continue;
          }
        }

        await trace({ ...base, stage: "trigger_compare", current_price: fillPrice, trigger_result: triggered ? "triggered" : "not_triggered", metadata: { eligible_high: highInr, eligible_low: lowInr, last: lastInr, full_high: fullHighInr, full_low: fullLowInr, has_eligible_candle: hasEligibleCandle, order_created_at: order.created_at } } as any);

        if (!triggered) {
          counters.skipped++;
          const bandLabel = hasEligibleCandle ? `[${lowInr.toFixed(2)}–${highInr.toFixed(2)}]` : "no candles since order placed";
          results.push(`${order.symbol}: limit ₹${order.limit_price} vs ${bandLabel} — not triggered`);
          continue;
        }



        counters.triggered++;
        const { data: result, error } = await supabase.rpc(rpcName, {
          _user_id: order.user_id,
          _order_id: order.id,
          _current_price: fillPrice,
          _reason: reason,
        });

        const filled = result?.result === "success";
        if (filled) counters.filled++;
        else counters.failed++;
        results.push(`${order.symbol}: ${rpcName} @ ₹${fillPrice.toFixed(2)} → ${filled ? "FILLED" : "FAILED"} (${reason}) ${error ? `ERR: ${error.message}` : ""}`);
        await trace({ ...base, stage: "rpc_result", current_price: fillPrice, trigger_result: filled ? "filled" : "failed", rpc_name: rpcName, rpc_result: result, error: error?.message });

        if (!filled) continue;

        try {
          const isBracket = order.order_category === "stop_loss" || order.order_category === "target";
          const fmt = await formatterFor(order);
          const pnlText = result?.pnl != null ? fmt(Number(result.pnl)) : null;
          const { title, body } = orderFillCopy({
            category: order.order_category as any,
            symbol: order.stock_name || order.symbol,
            side: order.side,
            quantity: Number(order.quantity),
            fillPriceText: fmt(fillPrice),
            pnlText,
          });


          // The category decides which switch in Settings applies.
          const pushCategory =
            order.order_category === "stop_loss" ? "stop_loss_hit"
              : order.order_category === "target" ? "take_profit_hit"
              : "limit_filled";
          await pushes.add({
            user_ids: [order.user_id], category: pushCategory, server_track: true, title, body,
            data: {
              type: isBracket ? "bracket_order_filled" : "limit_order_filled",
              symbol: order.symbol, category: order.order_category, price: String(fillPrice), orderId: order.id,
              dedupe_key: `${isBracket ? "bracket" : "limit"}_fill:${order.id}`, url: linkOf(order.symbol),
            },
          });
        } catch (e) {
          counters.errors++;
          results.push(`${order.symbol}: notification failed: ${e}`);
          await trace({ ...base, stage: "notification_error", current_price: fillPrice, error: e instanceof Error ? e.message : String(e) });
        }
      } catch (orderErr) {
        counters.errors++;
        await trace({ stage: "order_unhandled_error", order_id: order?.id, symbol: order?.symbol, error: orderErr instanceof Error ? orderErr.message : String(orderErr) });
      }
    }

    await pushes.flush();
    if (pushCounters.notifications_queued || pushCounters.failed) {
      await trace({ stage: "notification_sent", rpc_result: { queued: pushCounters.notifications_queued, sent: pushCounters.sent, failed: pushCounters.failed } });
    }
    await trace({ stage: "cron_end", ...counters });
    await supabase.from("order_execution_runs").update({
      finished_at: new Date().toISOString(),
      pending_count: pendingCount,
      triggered_count: counters.triggered,
      filled_count: counters.filled,
      failed_count: counters.failed,
      skipped_count: counters.skipped,
      error_count: counters.errors,
      status: counters.errors || counters.failed ? "completed_with_errors" : "success",
    }).eq("id", runId);

    return jsonResponse({ message: "Done", run_id: runId, counters, results });
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    console.error("execute-limit-orders error:", err);
    if (runId) {
      await supabase.from("order_execution_runs").update({
        finished_at: new Date().toISOString(),
        pending_count: pendingCount,
        triggered_count: counters.triggered,
        filled_count: counters.filled,
        failed_count: counters.failed,
        skipped_count: counters.skipped,
        error_count: counters.errors + 1,
        status: "failed",
        error,
      }).eq("id", runId);
    }
    return jsonResponse({ error, run_id: runId, counters, results }, 500);
  }
});
