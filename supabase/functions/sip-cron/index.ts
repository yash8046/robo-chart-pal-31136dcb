// @ts-nocheck
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";
import { getBinanceBase } from "../_shared/apiSettings.ts";
import { BINANCE_BASES, freshCryptoUsd } from "../_shared/market/cryptoPrice.ts";
import {
  isStockSessionOpen,
  setIndianHolidays,
  getNextTradingDay,
  computeNextMonthlyTarget,
  targetDateToRunAt,
  ymdLocal,
  type MarketRegion,
} from "../_shared/tradingCalendar.ts";
import { holidayRowsToMap } from "../_shared/options/settings.ts";
import { calculateCharges, type ChargeMarket } from "../_shared/tradingCharges.ts";
import { formatMoney } from "../_shared/format-money.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;

/**
 * Supabase refuses more than about 30 calls a minute from one run to other functions.
 * A plan needs up to four: price, email, the email's sender, push. Above that the price
 * could not be read and the plan failed although the market was open.
 */
const PLANS_PER_RUN = 6;

async function fetchUsdToInr(): Promise<number> {
  try {
    const r = await fetch("https://open.er-api.com/v6/latest/USD");
    if (r.ok) {
      const d = await r.json();
      const rate = Number(d?.rates?.INR);
      if (rate > 50 && rate < 200) return rate;
    }
  } catch (e) { console.error("FX fetch failed:", e); }
  try {
    const r = await fetch("https://api.coingecko.com/api/v3/simple/price?ids=tether&vs_currencies=inr");
    if (r.ok) {
      const d = await r.json();
      const rate = Number(d?.tether?.inr);
      if (rate > 50 && rate < 200) return rate;
    }
  } catch (e) { console.error("FX fallback failed:", e); }
  return 85.5;
}

// BUG-11 fix: compare the last candle's date in the ASSET's local market timezone,
// not always IST. Previously a US-region SIP would silently fail/skip whenever
// today's IST date diverged from today's ET date.
function isSameLocalDate(a: Date, b: Date, market: "IN" | "US"): boolean {
  const tz = market === "US" ? "America/New_York" : "Asia/Kolkata";
  const fmt = (d: Date) => new Intl.DateTimeFormat("en-CA", {
    timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit",
  }).format(d);
  return fmt(a) === fmt(b);
}

async function fetchLivePrice(symbol: string, assetType: string, stockMarket: "IN" | "US" = "IN"): Promise<{ price: number; marketOpen: boolean; source: string }> {
  try {
    if (assetType === "crypto") {
      const pair = symbol.endsWith("USDT") ? symbol : `${symbol}USDT`;
      // Ten minutes: small coins do not trade every minute.
      const quote = await freshCryptoUsd(pair, { maxAgeMs: 10 * 60_000, bases: [...new Set([await getBinanceBase(), ...BINANCE_BASES])] });
      if ("usd" in quote) {
        // Convert USD → INR so quantity matches the INR monthly_budget
        const fx = await fetchUsdToInr();
        return { price: quote.usd * fx, marketOpen: true, source: `binance@${fx.toFixed(2)}` };
      }
    } else {
      const ySymbol = symbol.includes(".") || symbol.startsWith("^") ? symbol : (stockMarket === "US" ? symbol : `${symbol}.NS`);
      const fnUrl = `${supabaseUrl}/functions/v1/yahoo-finance`;
      const r = await fetch(fnUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${serviceKey}`,
          "apikey": serviceKey,
        },
        body: JSON.stringify({ symbol: ySymbol, interval: "1d", range: "7d", symbolIsYahoo: true }),
      });
      if (r.ok) {
        const d = await r.json();
        const lastCandle = d?.candles?.length ? d.candles[d.candles.length - 1] : null;
        const rawPrice = Number(d?.regularMarketPrice || lastCandle?.close || 0);
        // BUG-11: compare candle date in the asset's market timezone, not always IST.
        const marketOpen = Boolean(lastCandle?.time && isSameLocalDate(new Date(lastCandle.time * 1000), new Date(), stockMarket));
        if (!rawPrice) console.error(`[fetchLivePrice] ${ySymbol} returned 0 price. keys=${Object.keys(d || {}).join(',')}`);
        // US-stock prices come back in USD; convert to INR so the per-unit
        // price matches the INR monthly_budget (same treatment as crypto).
        if (stockMarket === "US" && rawPrice > 0) {
          const fx = await fetchUsdToInr();
          return { price: rawPrice * fx, marketOpen, source: `yahoo-finance@${fx.toFixed(2)}` };
        }
        return { price: rawPrice, marketOpen, source: "yahoo-finance" };
      }
      console.error(`[fetchLivePrice] ${ySymbol} HTTP ${r.status} from yahoo-finance`);
    }
  } catch (e) {
    console.error(`Price fetch failed for ${symbol}:`, e);
  }
  return { price: 0, marketOpen: false, source: "unavailable" };
}

function getSipMarket(plan: Record<string, unknown>): "IN" | "US" {
  const strategy = typeof plan.strategy === "string" ? plan.strategy : "";
  return strategy.includes("market:US") ? "US" : "IN";
}

function toYahooStockSymbol(symbol: string, market: "IN" | "US"): string {
  const s = symbol.trim().toUpperCase();
  if (s.includes(".") || s.startsWith("^")) return s;
  return market === "US" ? s : `${s}.NS`;
}

function getIstParts(date: Date) {
  const ist = new Date(date.getTime() + 5.5 * 3600 * 1000);
  return { year: ist.getUTCFullYear(), month: ist.getUTCMonth(), day: ist.getUTCDate(), weekday: ist.getUTCDay() };
}

function isSameIstDate(a: Date, b: Date): boolean {
  const x = getIstParts(a);
  const y = getIstParts(b);
  return x.year === y.year && x.month === y.month && x.day === y.day;
}

function isWeekendIst(date: Date): boolean {
  const { weekday } = getIstParts(date);
  return weekday === 0 || weekday === 6;
}

// ---- Market-hours gate (mirrors src/lib/tradePriceSafety.ts) ----
function zonedParts(timeZone: string, timestamp: number) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
    hour12: false, weekday: "short",
  }).formatToParts(new Date(timestamp));
  const get = (t: string) => parts.find((p) => p.type === t)?.value || "";
  return {
    hour: Number(get("hour")),
    minute: Number(get("minute")),
    weekday: get("weekday"),
  };
}

function computeExecutionKey(planId: string, dueAt: string | null | undefined): string {
  const basis = dueAt || new Date().toISOString();
  return `${planId}:${basis.slice(0, 10)}`;
}

/**
 * UTC ms of 00:00 local-time on (year, month, day) for the given timezone.
 * Handles DST and any IANA zone via Intl. (Kept for local use; new helpers
 * live in _shared/tradingCalendar.ts.)
 */
function startOfDayUtcInZone(year: number, month: number, day: number, timeZone: string): number {
  const noonUtc = Date.UTC(year, month, day, 12, 0, 0);
  const p = zonedParts(timeZone, noonUtc);
  return noonUtc - (p.hour * 60 + p.minute) * 60_000;
}

/**
 * Decide the next monthly target (unshifted, in market-local calendar) for a
 * plan based on the cycle currently being executed.
 *
 *  - `prevTargetYmd` is the IST calendar date the cycle just executed was due on
 *    (the unshifted anchor). Cycle N+1 = +1 month from there, clamped to month-end.
 *  - Always anchored on `originalDay` so weekend/holiday shifts NEVER compound.
 */
function nextTargetYmd(prevTargetYmd: string, originalDay: number, region: MarketRegion): string {
  const [py, pmRaw] = prevTargetYmd.split("-").map(Number);
  // Build a stable UTC anchor at the prev target's date noon — calendar math only.
  const anchorMs = Date.UTC(py, pmRaw - 1, 15, 12, 0, 0); // mid-day, mid-month, immune to TZ wobble
  return computeNextMonthlyTarget(anchorMs, originalDay, region);
}

async function processSip(
  supabase: ReturnType<typeof createClient>,
  plan: Record<string, unknown>,
): Promise<{ result: "success" | "failed"; reason?: string; price?: number; quantity?: number; /** made no calls to other functions */ idle?: boolean }> {
  const planId = String(plan.id);
  try {
    const market = plan.asset_type === "crypto" ? "crypto" : "stock";
    const monthlyBudget = Number(plan.monthly_budget);
    const symbol = String(plan.symbol);
    const assetType = String(plan.asset_type);
    const userId = String(plan.user_id);
    const sipMarket = getSipMarket(plan) as MarketRegion;

    // Region-aware money formatter for push notifications. Reads the user's
    // `display_currency` (INR → ₹, USD → $) so SIP push/in-app bodies match
    // the user's account region instead of always showing ₹. Virtual cash is
    // pegged at 1 USD = ₹100 across the app, so we use that peg here too —
    // do NOT use the live FX rate or the displayed amount will drift away
    // from the user's cash balance.
    const { data: prof } = await supabase
      .from("profiles").select("display_currency").eq("id", userId).maybeSingle();
    const isUsdAcct = (prof?.display_currency || "INR") === "USD";
    const fmtMoney = (inr: number) =>
      isUsdAcct
        ? `$${(inr / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
        : `₹${inr.toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

    console.log(`[SIP ${planId}] start: user=${userId} ${assetType}/${symbol} ₹${monthlyBudget}`);

    const { data: bal, error: balReadErr } = await supabase
      .from("portfolio_balance").select("*")
      .eq("user_id", userId).eq("market", "stock").maybeSingle();

    if (balReadErr) {
      console.error(`[SIP ${planId}] balance read error`, balReadErr);
      return { result: "failed", reason: "Balance read failed", idle: true };
    }
    if (!bal) {
      return { result: "failed", reason: "Portfolio balance not initialized", idle: true };
    }

    // ── Schedule anchors ────────────────────────────────────────────────
    // `original_sip_day` is the user's chosen day-of-month (backfilled from
    // start_date). All future cycles are anchored to it — weekend/holiday
    // shifts NEVER compound.
    const startDate = new Date(String(plan.start_date));
    const originalDay = Number(plan.original_sip_day)
      || startDate.getUTCDate()
      || 1;

    // The unshifted target date for THIS cycle.
    // Prefer the persisted `next_target_date`; fall back to today's IST date
    // for first-ever execution.
    const currentTargetYmd: string = (typeof plan.next_target_date === "string" && plan.next_target_date)
      ? plan.next_target_date
      : ymdLocal(Date.now(), sipMarket);

    // Idempotency: keyed on (planId, currentTargetYmd) — one execution per cycle, ever.
    const executionKey = `${planId}:${currentTargetYmd}`;
    const dueAt = typeof plan.next_run_at === "string" ? plan.next_run_at : null;

    // ── Market-hours gate (stocks only — crypto is 24x7). ───────────────
    // When the IN/US exchange isn't open right now we DON'T advance the cycle;
    // we only push `next_run_at` to the next trading session at 09:30 local.
    // The unshifted `next_target_date` stays put, so on success the +1-month
    // calculation still uses the original anchor.
    if (market === "stock") {
      const nowMs = Date.now();
      const marketOpenNow = isStockSessionOpen(nowMs, sipMarket);
      if (!marketOpenNow) {
        // Roll forward to the next trading SESSION at 09:30 local.
        // NOTE: getNextTradingDay() returns TODAY when today is a trading day,
        // even after the close. That produced a retry timestamp in the past,
        // so the plan stayed permanently "due" and every cron tick re-flagged
        // it as market_closed. Always land on a FUTURE session.
        let cursorMs = nowMs;
        let retryAt = targetDateToRunAt(ymdLocal(getNextTradingDay(cursorMs, sipMarket), sipMarket), "stock", sipMarket);
        let guard = 0;
        while (new Date(retryAt).getTime() <= nowMs && guard < 10) {
          cursorMs = getNextTradingDay(cursorMs, sipMarket) + 86_400_000; // day after that session
          retryAt = targetDateToRunAt(ymdLocal(getNextTradingDay(cursorMs, sipMarket), sipMarket), "stock", sipMarket);
          guard++;
        }
        const ymd = ymdLocal(new Date(retryAt).getTime(), sipMarket);


        // If this is the very first cycle (never executed, no transactions yet),
        // re-anchor the SIP to the actual first-deduction day so the user sees
        // a meaningful "Started on" date and the monthly cycle runs from there.
        // (Real first-deduction day, not the user's wished-for day that fell on a closed market.)
        const isFirstCycle = !plan.last_execution_at;
        const reanchorDay = Number(ymd.slice(8, 10)) || originalDay;
        const updatePayload: Record<string, unknown> = {
          next_run_at: retryAt,
          last_execution_status: "market_closed",
        };
        if (isFirstCycle) {
          updatePayload.start_date = ymd;
          updatePayload.original_sip_day = reanchorDay;
          updatePayload.next_target_date = ymd;
        }
        await supabase.from("sip_plans").update(updatePayload).eq("id", planId);
        console.log(`[SIP ${planId}] skipped — ${sipMarket} market closed; retry at ${retryAt}${isFirstCycle ? ` (re-anchored to day ${reanchorDay})` : ""}`);
        return { result: "failed", reason: `Market closed (${sipMarket}). Will retry at next open: ${retryAt}`, idle: true };
      }
    }

    // ── Live price ──────────────────────────────────────────────────────
    const priceData = await fetchLivePrice(
      market === "stock" ? toYahooStockSymbol(symbol, sipMarket) : symbol,
      assetType,
      sipMarket,
    );
    const price = priceData.price;
    // NOTE: We already gated by isStockSessionOpen() above for stocks, so we
    // intentionally do NOT re-check priceData.marketOpen here. That flag is
    // derived from the last DAILY candle's date and is unreliable intraday —
    // at market open (e.g. 09:30 ET) the daily candle for "today" hasn't
    // formed yet, which previously made every US-stock SIP fail with
    // "market data unavailable" even though the market was actually open.
    if (!price || price <= 0) {
      // Try again in an hour. After the close the market-hours gate above moves the
      // plan to the next session. (The old retry was "today 09:30", which had already
      // passed, so the plan stayed due and ran again every ten minutes.)
      const retryAt = new Date(Date.now() + 60 * 60_000).toISOString();
      await supabase.from("sip_plans")
        .update({ next_run_at: retryAt, last_execution_status: "market_data_unavailable" })
        .eq("id", planId);
      try {
        await supabase.functions.invoke("send-sip-failure", {
          body: { userId, symbol, amount: monthlyBudget, reason: "Market data unavailable or market closed", planId, cycleDate: currentTargetYmd, reasonCode: "market_data_unavailable" },
        });
        await supabase.functions.invoke("send-push", {
          body: {
            user_ids: [userId],
            title: `⚠️ SIP Failed: ${symbol}`,
            body: `Could not execute ${fmtMoney(monthlyBudget)} SIP — market data unavailable. Will retry.`,
            category: "sip",
            ignore_daily_cap: true,
            data: { type: "sip_failed", url: "/sip", deep_link: "/sip", symbol, dedupe_key: `sip_fail:${planId}:${currentTargetYmd}` },
          },
        });
      } catch (e) { console.error("failure notification error", e); }
      return { result: "failed", reason: "Market data unavailable or market closed" };
    }

    // ── Compute NEXT cycle (anchored on original day, shifted for trading day) ──
    const nextTargetDateYmd = nextTargetYmd(currentTargetYmd, originalDay, sipMarket);
    const nextRunAt = targetDateToRunAt(nextTargetDateYmd, assetType as "stock" | "crypto", sipMarket);

    // ── Charges: SIP discounted rates (0.01% stocks / 0.03% crypto) ──
    const chargeMarket: ChargeMarket = assetType === "crypto"
      ? "crypto"
      : sipMarket === "US" ? "us_stock" : "in_stock";
    // H6 fix: don't fall back to a hardcoded 85.5 — fetch live FX so US-stock
    // SIPs use the actual rate, not a stale constant that drifts with markets.
    const usdInr = priceData.source?.startsWith("binance@")
      ? Number(priceData.source.split("@")[1]) || await fetchUsdToInr()
      : await fetchUsdToInr();
    const charges = calculateCharges({
      market: chargeMarket,
      mode: "sip",
      notional: monthlyBudget,
      usdInr,
    });
    // Net invested = budget - charges. Quantity reflects what reached the market.
    const netAmount = Math.max(0, monthlyBudget - charges.total);
    const quantity = netAmount / price;

    const { data: allocation, error: allocationErr } = await supabase.rpc("execute_sip_allocation", {
      _plan_id: planId,
      _user_id: userId,
      _market: market,
      _symbol: symbol,
      _asset_type: assetType,
      _amount: monthlyBudget,
      _price: price,
      _quantity: quantity,
      _execution_key: executionKey,
      _next_run_at: nextRunAt,
      _next_target_date: nextTargetDateYmd,
      _reason: `Monthly ${plan.sip_type ?? "fixed"} SIP execution`,
    });

    if (allocationErr) {
      console.error(`[SIP ${planId}] allocation rpc error`, allocationErr);
      // An hour's pause, so a plan that keeps failing cannot hold up the others.
      await supabase.from("sip_plans")
        .update({ next_run_at: new Date(Date.now() + 60 * 60_000).toISOString() }).eq("id", planId);
      return { result: "failed", reason: "Transaction failed" };
    }
    if (allocation?.result !== "success") {
      if (allocation?.reason === "Insufficient balance") {
        try {
          await supabase.functions.invoke("send-sip-failure", {
            body: { userId, symbol, amount: monthlyBudget, reason: "Insufficient balance", planId, cycleDate: currentTargetYmd, reasonCode: "insufficient_balance" },
          });
          await supabase.functions.invoke("send-push", {
            body: {
              user_ids: [userId],
              title: `⚠️ SIP Failed: ${symbol}`,
              body: `Insufficient balance for ${fmtMoney(monthlyBudget)} SIP. Please add funds.`,
              category: "sip",
              ignore_daily_cap: true,
              data: { type: "sip_failed", url: "/sip", deep_link: "/sip", symbol, reason: "insufficient_balance", dedupe_key: `sip_fail:${planId}:${currentTargetYmd}` },
            },
          });
        } catch (e) { console.error("failure notification error", e); }
      }
      // BUG FIX: when the rpc returns "duplicate" (this cycle's transaction
      // already exists), it does NOT advance next_run_at / next_target_date.
      // Without an explicit bump here the plan stays pinned to the same
      // due-date forever and every subsequent cron run keeps hitting the
      // same execution_key. Force the plan forward to the next cycle.
      if (allocation?.result === "duplicate") {
        try {
          await supabase.from("sip_plans").update({
            next_run_at: nextRunAt,
            next_target_date: nextTargetDateYmd,
            last_execution_status: "duplicate_skipped",
            updated_at: new Date().toISOString(),
          }).eq("id", planId);
          console.log(`[SIP ${planId}] duplicate cycle — advanced to ${nextTargetDateYmd}`);
        } catch (e) { console.error(`[SIP ${planId}] duplicate advance failed`, e); }
      }
      console.log(`[SIP ${planId}] ${allocation?.result}: ${allocation?.reason || "unknown"}`);
      return { result: allocation?.result === "duplicate" ? "success" : "failed", reason: allocation?.reason };
    }

    const { error: tradeErr } = await supabase.from("paper_trades").insert({
      user_id: userId, symbol, market, side: "buy",
      price, quantity, total: monthlyBudget, currency: "INR",
      charges: charges.total,
      charges_breakdown: charges,
      net_amount: netAmount,
      mode: "sip",
    });
    if (tradeErr) console.error(`[SIP ${planId}] paper_trades insert error`, tradeErr);

    // Mirror charges + breakdown onto the sip_transactions row so the SIP-only
    // history (and per-holding aggregates) can show fees without joining tables.
    try {
      const { data: stxRow } = await supabase
        .from("sip_transactions")
        .select("id, metadata")
        .eq("execution_key", executionKey)
        .maybeSingle();
      if (stxRow?.id) {
        const baseMeta = (stxRow.metadata && typeof stxRow.metadata === "object") ? stxRow.metadata : {};
        await supabase.from("sip_transactions").update({
          metadata: {
            ...baseMeta,
            charges: charges.total,
            charges_breakdown: charges,
            net_amount: netAmount,
            gross_amount: monthlyBudget,
            mode: "sip",
          },
        }).eq("id", stxRow.id);
      }
    } catch (e) { console.error(`[SIP ${planId}] sip_transactions metadata update error`, e); }

    // Track buy-side charges on the position for accurate realized P&L on partial sells.
    try {
      const { data: pos } = await supabase
        .from("paper_positions")
        .select("id,total_buy_charges")
        .eq("user_id", userId).eq("market", market).eq("symbol", symbol).maybeSingle();
      if (pos?.id) {
        await supabase.from("paper_positions")
          .update({ total_buy_charges: Number(pos.total_buy_charges || 0) + charges.total })
          .eq("id", pos.id);
      }
    } catch (e) { console.error(`[SIP ${planId}] position charges update error`, e); }

    try {
      const emailResp = await fetch(`${supabaseUrl}/functions/v1/send-sip-execution`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${serviceKey}`,
          "apikey": serviceKey,
        },
        body: JSON.stringify({
          userId, symbol, amount: monthlyBudget, price, quantity,
          nextDate: nextRunAt.split("T")[0],
          executionKey,
        }),
      });
      if (!emailResp.ok) {
        console.error(`[SIP ${planId}] execution email error ${emailResp.status}`);
      }
    } catch (e) {
      console.error(`[SIP ${planId}] execution email throw`, e);
    }

    console.log(`[SIP ${planId}] success: qty=${quantity} @ ₹${price}`);

    // Push + in-app notification for successful SIP execution
    try {
      // `price` is in INR for crypto + IN stocks, USD for US stocks (Yahoo
      // returns native currency). Render whichever currency the user holds
      // their account in.
      const priceCurrency: "INR" | "USD" = (market === "stock" && sipMarket === "US") ? "USD" : "INR";
      const priceInUserCurrency = isUsdAcct
        ? (priceCurrency === "USD" ? price : price / usdInr)
        : (priceCurrency === "INR" ? price : price * usdInr);
      const fmtPrice = isUsdAcct
        ? `$${priceInUserCurrency.toFixed(2)}`
        : `₹${priceInUserCurrency.toFixed(2)}`;
      await supabase.functions.invoke("send-push", {
        body: {
          user_ids: [userId],
          title: `✅ SIP Executed: ${symbol}`,
          body: `${fmtMoney(monthlyBudget)} invested in ${symbol} @ ${fmtPrice} (${quantity.toFixed(4)} units)`,
          category: "sip",
          ignore_daily_cap: true,
          data: {
            type: "sip_executed",
            url: "/sip",
            deep_link: "/sip",
            symbol,
            price: String(price),
            quantity: String(quantity),
            dedupe_key: `sip_exec:${planId}:${currentTargetYmd}`,
          },
        },
      });
    } catch (e) { console.error(`[SIP ${planId}] push notification error`, e); }

    return { result: "success", price, quantity };
  } catch (e) {
    console.error(`[SIP ${planId}] processSip exception:`, e);
    return { result: "failed", reason: (e as Error).message };
  }
}

// =========================================================================
// Queued SIP sell orders — fill at market price (≥ user's confirmed price).
// =========================================================================
function isPastOpenBuffer(timestamp: number, region: "IN" | "US", bufferMin = 15): boolean {
  const zone = region === "IN" ? "Asia/Kolkata" : "America/New_York";
  const p = zonedParts(zone, timestamp);
  if (p.weekday === "Sat" || p.weekday === "Sun") return false;
  const minutes = p.hour * 60 + p.minute;
  const openMin = region === "IN" ? (9 * 60 + 15) : (9 * 60 + 30);
  const closeMin = region === "IN" ? (15 * 60 + 30) : (16 * 60);
  return minutes >= (openMin + bufferMin) && minutes <= closeMin;
}

function sipRegionForOrder(asset_type: string, symbol: string): "IN" | "US" | "CRYPTO" {
  if (asset_type === "crypto") return "CRYPTO";
  return /\.(NS|BO)$/i.test(symbol) ? "IN" : "US";
}

async function processQueuedSipSells(supabase: ReturnType<typeof createClient>) {
  const { data: orders, error } = await supabase
    .from("sip_sell_orders")
    .select("*")
    .eq("status", "queued")
    .order("created_at", { ascending: true })
    .limit(200);

  if (error) {
    console.error("[sip-sell-cron] fetch error", error);
    return { filled: 0, skipped: 0, failed: 0, error: error.message };
  }
  if (!orders?.length) return { filled: 0, skipped: 0, failed: 0 };

  let filled = 0, skipped = 0, failed = 0;
  const priceCache = new Map<string, number>(); // key = `${region}:${symbol}`

  for (const order of orders) {
    try {
      const region = sipRegionForOrder(String(order.asset_type), String(order.symbol));

      // Market-hours gate (15-min buffer for stocks)
      if (region !== "CRYPTO") {
        if (!isPastOpenBuffer(Date.now(), region, 15)) {
          skipped++; continue;
        }
      }

      const cacheKey = `${region}:${order.symbol}`;
      let livePrice = priceCache.get(cacheKey) ?? 0;
      if (livePrice <= 0) {
        const stockMarket: "IN" | "US" = region === "US" ? "US" : "IN";
        const lookup = region === "CRYPTO"
          ? await fetchLivePrice(String(order.symbol), "crypto", "IN")
          : await fetchLivePrice(toYahooStockSymbol(String(order.symbol), stockMarket), "stock", stockMarket);
        livePrice = lookup.price;
        if (livePrice > 0) priceCache.set(cacheKey, livePrice);
      }

      if (!livePrice || livePrice <= 0) {
        await supabase.from("sip_sell_orders")
          .update({ last_attempt_at: new Date().toISOString(), last_error: "no live price" })
          .eq("id", order.id);
        skipped++; continue;
      }

      // Limit rule: fill only if market price ≥ user's confirmed price.
      if (livePrice < Number(order.limit_price)) {
        await supabase.from("sip_sell_orders")
          .update({ last_attempt_at: new Date().toISOString(), last_error: `live ${livePrice.toFixed(2)} < limit ${Number(order.limit_price).toFixed(2)}` })
          .eq("id", order.id);
        skipped++; continue;
      }

      const { data: fill, error: fillErr } = await supabase.rpc("fill_sip_sell_order", {
        _order_id: order.id,
        _fill_price: livePrice,
      });

      if (fillErr || (fill as { result?: string })?.result !== "success") {
        failed++;
        console.error(`[sip-sell-cron] fill failed for ${order.id}`, fillErr || fill);
        continue;
      }

      filled++;

      // Push notification to user. Currency comes from the instrument region
      // (US stock → USD, else INR) — never hardcode ₹, otherwise US-account
      // users see rupee amounts for AAPL/NVDA fills.
      try {
        const proceeds = Number((fill as { proceeds?: number }).proceeds || 0);
        const sellCurrency: "USD" | "INR" = region === "US" ? "USD" : "INR";
        const fmt = (n: number) => formatMoney(n, sellCurrency);
        await supabase.functions.invoke("send-push", {
          body: {
            user_ids: [order.user_id],
            title: `✅ SIP Sell Filled: ${order.symbol}`,
            body: `${Number(order.quantity).toFixed(4)} units of ${order.symbol} sold @ ${fmt(livePrice)} (proceeds ${fmt(proceeds)})`,
            category: "sip",
            ignore_daily_cap: true,
            data: {
              type: "sip_sell_filled",
              url: "/sip",
              deep_link: "/sip",
              symbol: order.symbol,
              currency: sellCurrency,
              price: String(livePrice),
              dedupe_key: `sip_sell_fill:${order.id}`,
            },
          },
        });
      } catch (e) { console.error("[sip-sell-cron] push error", e); }
    } catch (e) {
      failed++;
      console.error(`[sip-sell-cron] order ${order.id} error`, e);
      try {
        await supabase.from("sip_sell_orders")
          .update({ last_attempt_at: new Date().toISOString(), last_error: (e as Error).message })
          .eq("id", order.id);
      } catch {}
    }
  }

  return { filled, skipped, failed, total: orders.length };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const authHeader = req.headers.get("Authorization") || req.headers.get("authorization");
  const cronSecretHeader = req.headers.get("x-cron-secret") || req.headers.get("X-Cron-Secret");

  // Cron path: anon-key bearer + valid x-cron-secret header is treated as service-role.
  // This avoids embedding the actual SERVICE_ROLE_KEY in pg_cron commands.
  let isServiceRole = false;
  let verifiedUserId: string | null = null;

  if (cronSecretHeader) {
    try {
      const admin = createClient(supabaseUrl, serviceKey);
      const { data: secretRow } = await admin
        .from("api_settings").select("value")
        .eq("key", "cron_secret").maybeSingle();
      const expected = secretRow?.value as string | undefined;
      if (expected && expected === cronSecretHeader) {
        isServiceRole = true;
      }
    } catch (e) {
      console.error("cron secret lookup failed", e);
    }
  }

  if (!isServiceRole) {
    if (!authHeader?.startsWith("Bearer ")) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const token = authHeader.slice(7).trim();
    if (token === serviceKey) {
      isServiceRole = true;
    } else {
      const userClient = createClient(supabaseUrl, anonKey, {
        global: { headers: { Authorization: authHeader } },
      });
      const { data, error } = await userClient.auth.getUser();
      if (error || !data?.user) {
        return new Response(JSON.stringify({ error: "Unauthorized" }), {
          status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      verifiedUserId = data.user.id;
    }
  }

  try {
    const supabase = createClient(supabaseUrl, serviceKey);
    const { data: holidays } = await supabase.from("trading_holidays")
      .select("holiday_date,exchange,name,is_full_day").eq("exchange", "NSE");
    if (holidays) setIndianHolidays(holidayRowsToMap(holidays));

    let planId: string | undefined;
    if (req.method === "POST") {
      try {
        const body = await req.json();
        planId = body?.planId;
      } catch { /* no body */ }
    }

    // ===== Mode A: Immediate execution of one plan (user-triggered) =====
    if (planId) {
      const { data: plan, error: planErr } = await supabase
        .from("sip_plans").select("*").eq("id", planId).maybeSingle();

      if (planErr) {
        return new Response(JSON.stringify({ error: "Plan lookup failed" }), {
          status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      if (!plan) {
        return new Response(JSON.stringify({ error: "Plan not found" }), {
          status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      // Non-service-role users can only execute their own plans
      if (!isServiceRole && plan.user_id !== verifiedUserId) {
        return new Response(JSON.stringify({ error: "Forbidden" }), {
          status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      if (!isServiceRole) {
        const { data: banned } = await supabase.rpc("is_user_banned", { _user_id: verifiedUserId });
        if (banned === true) {
          return new Response(JSON.stringify({ error: "Account suspended", code: "account_banned" }), {
            status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
      }

      const result = await processSip(supabase, plan);
      return new Response(JSON.stringify({ planId, ...result }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ===== Mode B: Cron sweep — process all due plans =====
    if (!isServiceRole) {
      return new Response(JSON.stringify({ error: "Forbidden" }), {
        status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const nowIso = new Date().toISOString();
    const { data: plans, error: plansErr } = await supabase
      .from("sip_plans").select("*")
      .eq("status", "active")
      .lte("next_run_at", nowIso)
      .order("next_run_at");

    if (plansErr) throw plansErr;
    if (!plans?.length) {
      return new Response(JSON.stringify({ processed: 0, message: "No due SIPs" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    let success = 0, failed = 0, busy = 0;
    for (const plan of plans) {
      const r = await processSip(supabase, plan);
      if (r.result === "success") success++;
      else failed++;
      // The rest stays due and is picked up by the next run.
      if (!r.idle && ++busy >= PLANS_PER_RUN) break;
    }

    // SIP sell orders now ride the unified `limit_orders` pipeline,
    // executed by the `execute-limit-orders` cron. No work here.

    return new Response(JSON.stringify({
      success, failed, total: plans.length,
    }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error) {
    console.error("SIP cron error:", error);
    return new Response(JSON.stringify({ error: "Internal server error" }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
