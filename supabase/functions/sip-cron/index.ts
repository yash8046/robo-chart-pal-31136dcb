// @ts-nocheck
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";
import { getBinanceBase } from "../_shared/apiSettings.ts";
import {
  isTradingDay,
  getNextTradingDay,
  computeNextMonthlyTarget,
  targetDateToRunAt,
  ymdLocal,
  type MarketRegion,
} from "../_shared/tradingCalendar.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;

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

async function fetchLivePrice(symbol: string, assetType: string, stockMarket: "IN" | "US" = "IN"): Promise<{ price: number; marketOpen: boolean; source: string }> {
  try {
    if (assetType === "crypto") {
      const pair = symbol.endsWith("USDT") ? symbol : `${symbol}USDT`;
      const r = await fetch(`${await getBinanceBase()}/api/v3/ticker/price?symbol=${pair}`);
      if (r.ok) {
        const d = await r.json();
        const usdPrice = Number(d.price) || 0;
        if (usdPrice <= 0) return { price: 0, marketOpen: false, source: "binance" };
        // Convert USD → INR so quantity matches the INR monthly_budget
        const fx = await fetchUsdToInr();
        return { price: usdPrice * fx, marketOpen: true, source: `binance@${fx.toFixed(2)}` };
      }
    } else {
      const ySymbol = symbol.includes(".") || symbol.startsWith("^") ? symbol : (stockMarket === "US" ? symbol : `${symbol}.NS`);
      const fnUrl = `${supabaseUrl}/functions/v1/yahoo-finance`;
      const r = await fetch(fnUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${serviceKey}`,
          "apikey": anonKey,
        },
        body: JSON.stringify({ symbol: ySymbol, interval: "1d", range: "7d", symbolIsYahoo: true }),
      });
      if (r.ok) {
        const d = await r.json();
        const lastCandle = d?.candles?.length ? d.candles[d.candles.length - 1] : null;
        const price = Number(d?.regularMarketPrice || lastCandle?.close || 0);
        const marketOpen = Boolean(lastCandle?.time && isSameIstDate(new Date(lastCandle.time * 1000), new Date()));
        return { price, marketOpen, source: "yahoo-finance" };
      }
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

function isStockMarketOpenAt(timestamp: number, region: "IN" | "US"): boolean {
  const zone = region === "IN" ? "Asia/Kolkata" : "America/New_York";
  const p = zonedParts(zone, timestamp);
  if (p.weekday === "Sat" || p.weekday === "Sun") return false;
  const minutes = p.hour * 60 + p.minute;
  return region === "IN"
    ? minutes >= 9 * 60 + 15 && minutes <= 15 * 60 + 30
    : minutes >= 9 * 60 + 30 && minutes <= 16 * 60;
}

/** Find the next timestamp (UTC ms) when the given market is open. */
function nextMarketOpen(from: number, region: "IN" | "US"): number {
  const STEP_MS = 60_000;
  const MAX_STEPS = 7 * 24 * 60; // up to 7 days ahead
  let t = from;
  for (let i = 0; i < MAX_STEPS; i++) {
    t += STEP_MS;
    if (isStockMarketOpenAt(t, region)) return t;
  }
  return from + 24 * 3600 * 1000;
}

function computeExecutionKey(planId: string, dueAt: string | null | undefined): string {
  const basis = dueAt || new Date().toISOString();
  return `${planId}:${basis.slice(0, 10)}`;
}

/**
 * UTC ms of 00:00 local-time on (year, month, day) for the given timezone.
 * Handles DST and any IANA zone via Intl.
 */
function startOfDayUtcInZone(year: number, month: number, day: number, timeZone: string): number {
  // Anchor at 12:00 UTC of that calendar date, read back local hour/min,
  // then subtract that offset to land on the local 00:00 boundary.
  const noonUtc = Date.UTC(year, month, day, 12, 0, 0);
  const p = zonedParts(timeZone, noonUtc);
  return noonUtc - (p.hour * 60 + p.minute) * 60_000;
}

/**
 * Compute the next monthly SIP run date.
 *  - Advances exactly ONE month from `from`, keeping the same `sipDay`.
 *  - Clamps to the last day of the target month if needed (e.g. Feb 30 -> Feb 28/29).
 *  - For stocks: snaps to the next actual market open in `marketRegion`
 *    (skips weekends and any landing time before/after session hours).
 *  - For crypto: returns 09:30 IST on the target day (markets are 24x7,
 *    so we pick a stable display time).
 */
function computeNextRunAt(
  from: Date,
  sipDay: number,
  assetType: "stock" | "crypto",
  marketRegion: "IN" | "US",
): string {
  const istNow = new Date(from.getTime() + 5.5 * 3600 * 1000);
  const year = istNow.getUTCFullYear();
  const month = istNow.getUTCMonth() + 1; // next month (0-indexed +1)
  const lastDayNextMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const day = Math.min(sipDay, lastDayNextMonth);

  if (assetType === "stock") {
    // Find the actual next market open on/after 00:00 local in the target region.
    // `nextMarketOpen` adds STEP_MS before its first check, so subtract 1 minute.
    const zone = marketRegion === "IN" ? "Asia/Kolkata" : "America/New_York";
    const localMidnight = startOfDayUtcInZone(year, month, day, zone);
    return new Date(nextMarketOpen(localMidnight - 60_000, marketRegion)).toISOString();
  }

  // Crypto: 09:30 IST on the target day (24x7 markets, just a display anchor).
  const utc = Date.UTC(year, month, day, 9, 30, 0) - 5.5 * 3600 * 1000;
  return new Date(utc).toISOString();
}

async function processSip(
  supabase: ReturnType<typeof createClient>,
  plan: Record<string, unknown>,
): Promise<{ result: "success" | "failed"; reason?: string; price?: number; quantity?: number }> {
  const planId = String(plan.id);
  try {
    const market = plan.asset_type === "crypto" ? "crypto" : "stock";
    const monthlyBudget = Number(plan.monthly_budget);
    const symbol = String(plan.symbol);
    const assetType = String(plan.asset_type);
    const userId = String(plan.user_id);

    console.log(`[SIP ${planId}] start: user=${userId} ${assetType}/${symbol} ₹${monthlyBudget}`);

    const { data: bal, error: balReadErr } = await supabase
      .from("portfolio_balance").select("*")
      .eq("user_id", userId).eq("market", "stock").maybeSingle();

    if (balReadErr) {
      console.error(`[SIP ${planId}] balance read error`, balReadErr);
      return { result: "failed", reason: "Balance read failed" };
    }
    if (!bal) {
      return { result: "failed", reason: "Portfolio balance not initialized" };
    }
    const startDate = new Date(String(plan.start_date));
    const sipDay = startDate.getUTCDate();
    const sipMarket = getSipMarket(plan);
    const nextRunAt = computeNextRunAt(new Date(), sipDay, market, sipMarket);
    const dueAt = typeof plan.next_run_at === "string" ? plan.next_run_at : null;
    const executionKey = computeExecutionKey(planId, dueAt);

    // Market-hours gate (stocks only — crypto is 24x7).
    // When market is closed we DO NOT advance the schedule to the next month;
    // we only nudge `next_run_at` forward to the next trading-session open so
    // this same monthly cycle still executes. The monthly advance happens in
    // the success path via `computeNextRunAt`.
    if (market === "stock") {
      if (!isStockMarketOpenAt(Date.now(), sipMarket)) {
        const reopenMs = nextMarketOpen(Date.now(), sipMarket);
        const reopenIso = new Date(reopenMs).toISOString();
        await supabase.from("sip_plans")
          .update({ next_run_at: reopenIso })
          .eq("id", planId);
        console.log(`[SIP ${planId}] skipped — ${sipMarket} market closed; rescheduled to ${reopenIso}`);
        return { result: "failed", reason: `Market closed (${sipMarket}). Will retry at next open: ${reopenIso}` };
      }
    }


    const priceData = await fetchLivePrice(market === "stock" ? toYahooStockSymbol(symbol, sipMarket) : symbol, assetType, sipMarket);
    const price = priceData.price;
    if (!price || price <= 0 || (market === "stock" && !priceData.marketOpen)) {
      try {
        await supabase.functions.invoke("send-sip-failure", {
          body: { userId, symbol, amount: monthlyBudget, reason: "Market data unavailable or market closed" },
        });
        await supabase.functions.invoke("send-push", {
          body: {
            user_ids: [userId],
            title: `⚠️ SIP Failed: ${symbol}`,
            body: `Could not execute ₹${monthlyBudget.toLocaleString("en-IN")} SIP — market data unavailable. Will retry.`,
            category: "sip",
            ignore_daily_cap: true,
            data: { type: "sip_failed", symbol, dedupe_key: `sip_fail:${planId}:${new Date().toISOString().slice(0, 10)}` },
          },
        });
      } catch (e) { console.error("failure notification error", e); }
      return { result: "failed", reason: "Market data unavailable or market closed" };
    }

    const quantity = monthlyBudget / price;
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
      _reason: `Monthly ${plan.sip_type ?? "fixed"} SIP execution`,
    });

    if (allocationErr) {
      console.error(`[SIP ${planId}] allocation rpc error`, allocationErr);
      return { result: "failed", reason: "Transaction failed" };
    }
    if (allocation?.result !== "success") {
      if (allocation?.reason === "Insufficient balance") {
        try {
          await supabase.functions.invoke("send-sip-failure", {
            body: { userId, symbol, amount: monthlyBudget, reason: "Insufficient balance" },
          });
          await supabase.functions.invoke("send-push", {
            body: {
              user_ids: [userId],
              title: `⚠️ SIP Failed: ${symbol}`,
              body: `Insufficient balance for ₹${monthlyBudget.toLocaleString("en-IN")} SIP. Please add funds.`,
              category: "sip",
              ignore_daily_cap: true,
              data: { type: "sip_failed", symbol, reason: "insufficient_balance", dedupe_key: `sip_fail:${planId}:${new Date().toISOString().slice(0, 10)}` },
            },
          });
        } catch (e) { console.error("failure notification error", e); }
      }
      console.log(`[SIP ${planId}] ${allocation?.result}: ${allocation?.reason || "unknown"}`);
      return { result: allocation?.result === "duplicate" ? "success" : "failed", reason: allocation?.reason };
    }

    const { error: tradeErr } = await supabase.from("paper_trades").insert({
      user_id: userId, symbol, market, side: "buy",
      price, quantity, total: monthlyBudget, currency: "INR",
    });
    if (tradeErr) console.error(`[SIP ${planId}] paper_trades insert error`, tradeErr);

    try {
      const emailResp = await fetch(`${supabaseUrl}/functions/v1/send-sip-execution`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${serviceKey}`,
          "apikey": anonKey,
        },
        body: JSON.stringify({
          userId, symbol, amount: monthlyBudget, price, quantity,
          nextDate: nextRunAt.split("T")[0],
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
      await supabase.functions.invoke("send-push", {
        body: {
          user_ids: [userId],
          title: `✅ SIP Executed: ${symbol}`,
          body: `₹${monthlyBudget.toLocaleString("en-IN")} invested in ${symbol} @ ₹${price.toFixed(2)} (${quantity.toFixed(4)} units)`,
          category: "sip",
          ignore_daily_cap: true,
          data: {
            type: "sip_executed",
            symbol,
            price: String(price),
            quantity: String(quantity),
            dedupe_key: `sip_exec:${planId}:${new Date().toISOString().slice(0, 10)}`,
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
      .lte("next_run_at", nowIso);

    if (plansErr) throw plansErr;
    if (!plans?.length) {
      return new Response(JSON.stringify({ processed: 0, message: "No due SIPs" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    let success = 0, failed = 0;
    for (const plan of plans) {
      const r = await processSip(supabase, plan);
      if (r.result === "success") success++;
      else failed++;
    }

    return new Response(JSON.stringify({ success, failed, total: plans.length }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error) {
    console.error("SIP cron error:", error);
    return new Response(JSON.stringify({ error: "Internal server error" }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
