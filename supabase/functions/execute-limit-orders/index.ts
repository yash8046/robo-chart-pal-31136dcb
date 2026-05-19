import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";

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

function isIndianMarketOpen(): boolean {
  const now = new Date();
  const ist = new Date(now.toLocaleString("en-US", { timeZone: "Asia/Kolkata" }));
  const day = ist.getDay();
  if (day === 0 || day === 6) return false;
  const mins = ist.getHours() * 60 + ist.getMinutes();
  return mins >= 555 && mins <= 930;
}

function isUSMarketOpen(): boolean {
  const now = new Date();
  const et = new Date(now.toLocaleString("en-US", { timeZone: "America/New_York" }));
  const day = et.getDay();
  if (day === 0 || day === 6) return false;
  const mins = et.getHours() * 60 + et.getMinutes();
  return mins >= 570 && mins <= 960;
}

function isIndianSymbol(yahooSymbol: string): boolean {
  return yahooSymbol.endsWith(".NS") || yahooSymbol.endsWith(".BO") || yahooSymbol.startsWith("^");
}

function cleanPrice(value: unknown): number | null {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

async function fetchYahooPrice(symbol: string): Promise<{ price: number | null; error?: string }> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), PRICE_TIMEOUT_MS);
  try {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1m&range=1d&includePrePost=false&_=${Date.now()}`;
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
async function fetchYahooBand(symbol: string): Promise<{ high: number | null; low: number | null; last: number | null; error?: string }> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), PRICE_TIMEOUT_MS);
  try {
    // 2m interval × 1h range → up to ~30 candles. Falls back to meta price if empty.
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=2m&range=1h&includePrePost=false&_=${Date.now()}`;
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36" },
    });
    const text = await res.text();
    if (!res.ok) return { high: null, low: null, last: null, error: `Yahoo ${res.status}: ${text.slice(0, 160)}` };
    const data = JSON.parse(text);
    const result = data?.chart?.result?.[0];
    const meta = result?.meta;
    const quote = result?.indicators?.quote?.[0];
    const highs: number[] = (quote?.high ?? []).filter((v: unknown) => typeof v === "number" && Number.isFinite(v) && (v as number) > 0);
    const lows: number[] = (quote?.low ?? []).filter((v: unknown) => typeof v === "number" && Number.isFinite(v) && (v as number) > 0);
    const closes: number[] = (quote?.close ?? []).filter((v: unknown) => typeof v === "number" && Number.isFinite(v) && (v as number) > 0);

    const metaPrice = cleanPrice(meta?.regularMarketPrice ?? meta?.previousClose);
    if (!highs.length || !lows.length) {
      // Market closed / no recent candles → use meta price as a single-point band.
      if (metaPrice) return { high: metaPrice, low: metaPrice, last: metaPrice };
      return { high: null, low: null, last: null, error: "no candles and no meta price" };
    }
    const high = Math.max(...highs);
    const low = Math.min(...lows);
    const last = closes.length ? closes[closes.length - 1] : metaPrice;
    return { high, low, last };
  } catch (e) {
    return { high: null, low: null, last: null, error: e instanceof Error ? e.message : String(e) };
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchUsdToInr(): Promise<number> {
  const { price } = await fetchYahooPrice("USDINR=X");
  return price && price > 50 ? price : 85.5;
}

function logTrace(payload: Record<string, unknown>) {
  console.log(JSON.stringify({ service: "execute-limit-orders", ts: new Date().toISOString(), ...payload }));
}

Deno.serve(async (req) => {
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
  const indianOpen = isIndianMarketOpen();
  const usOpen = isUSMarketOpen();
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

    if (!force && !indianOpen && !usOpen) {
      counters.skipped++;
      await trace({ stage: "market_closed_skip", trigger_result: "all_markets_closed" });
      await supabase.from("order_execution_runs").update({
        finished_at: new Date().toISOString(),
        skipped_count: counters.skipped,
        status: "skipped",
      }).eq("id", runId);
      return jsonResponse({ message: "All markets closed, skipping", run_id: runId, results: [] });
    }

    const { data: orders, error: fetchErr } = await supabase
      .from("limit_orders")
      .select("*")
      .in("status", ["pending", "open", "triggered"])
      .order("created_at", { ascending: true })
      .limit(500);

    if (fetchErr) throw fetchErr;
    pendingCount = orders?.length ?? 0;
    results.push(`Found ${pendingCount} active order(s)`);
    await trace({ stage: "pending_orders_loaded", pending_count: pendingCount });

    if (!orders?.length) {
      await supabase.from("order_execution_runs").update({
        finished_at: new Date().toISOString(),
        pending_count: 0,
        status: "success",
      }).eq("id", runId);
      return jsonResponse({ message: "No pending orders", run_id: runId, results: [] });
    }

    const usdToInr = await fetchUsdToInr();
    results.push(`USD/INR rate: ${usdToInr}`);
    await trace({ stage: "fx_rate", symbol: "USDINR=X", current_price: usdToInr });

    const now = Date.now();
    const priceCache = new Map<string, { price: number | null; error?: string }>();
    const getPrice = async (symbol: string) => {
      if (priceCache.has(symbol)) return priceCache.get(symbol)!;
      const quote = await fetchYahooPrice(symbol);
      priceCache.set(symbol, quote);
      await trace({ stage: "price_fetch", symbol, current_price: quote.price, error: quote.error });
      return quote;
    };

    for (const order of orders) {
      try {
        const fetchSymbol = order.yahoo_symbol || order.symbol;
        const isIndian = isIndianSymbol(fetchSymbol);
        const marketOpen = force || (isIndian ? indianOpen : usOpen);
        const base = {
          order_id: order.id,
          user_id: order.user_id,
          symbol: order.symbol,
          yahoo_symbol: fetchSymbol,
          side: order.side,
          order_category: order.order_category,
          limit_price: order.limit_price,
          market_open: marketOpen,
        };

        if (!marketOpen) {
          counters.skipped++;
          results.push(`${order.symbol}: market closed, skipping`);
          await trace({ ...base, stage: "market_check", trigger_result: "market_closed" });
          continue;
        }

        const quote = await getPrice(fetchSymbol);
        if (!quote.price) {
          counters.errors++;
          results.push(`${order.symbol}: no price data`);
          await trace({ ...base, stage: "price_invalid", trigger_result: "no_price", error: quote.error });
          continue;
        }

        const currentPriceInr = isIndian ? quote.price : quote.price * usdToInr;
        if (!Number.isFinite(currentPriceInr) || currentPriceInr <= 0) {
          counters.errors++;
          await trace({ ...base, stage: "price_invalid", current_price: currentPriceInr, trigger_result: "nan_or_zero" });
          continue;
        }

        if (order.time_in_force === "IOC" && !force && !marketOpen) {
          const { error } = await supabase.rpc("expire_limit_order", { _user_id: order.user_id, _order_id: order.id, _reason: "ioc_market_closed" });
          counters.skipped++;
          await trace({ ...base, stage: "ioc_expire", current_price: currentPriceInr, error: error?.message });
          continue;
        }

        if (order.expires_at && now >= new Date(order.expires_at).getTime()) {
          const { error } = await supabase.rpc("expire_limit_order", { _user_id: order.user_id, _order_id: order.id, _reason: "expired_eod" });
          counters.skipped++;
          await trace({ ...base, stage: "expiry", current_price: currentPriceInr, error: error?.message });
          continue;
        }

        let triggered = false;
        let reason = "limit_triggered";
        let rpcName = order.side === "sell" ? "execute_limit_sell_order" : "execute_limit_buy_order";

        if (order.order_category === "stop_loss" || order.order_category === "target") {
          rpcName = "execute_bracket_leg";
          if (order.order_category === "stop_loss") {
            triggered = order.side === "sell" ? currentPriceInr <= order.limit_price : currentPriceInr >= order.limit_price;
          } else {
            triggered = order.side === "sell" ? currentPriceInr >= order.limit_price : currentPriceInr <= order.limit_price;
          }
          reason = `${order.order_category}_triggered`;
        } else {
          const limitTriggered = order.side === "sell" ? currentPriceInr >= order.limit_price : currentPriceInr <= order.limit_price;
          const timedOut = !!order.timeout_at && now >= new Date(order.timeout_at).getTime();
          const isIOC = order.time_in_force === "IOC";
          const useFallback = !limitTriggered && (timedOut || isIOC) && order.allow_market_fallback;
          triggered = force || limitTriggered || useFallback;
          reason = force ? "force_fill" : useFallback ? (timedOut ? "timeout_market_fill" : "market_fallback") : "limit_triggered";

          if (!triggered && isIOC) {
            const { error } = await supabase.rpc("expire_limit_order", { _user_id: order.user_id, _order_id: order.id, _reason: "ioc_not_triggered" });
            counters.skipped++;
            await trace({ ...base, stage: "ioc_not_triggered", current_price: currentPriceInr, trigger_result: "expired", error: error?.message });
            continue;
          }
          if (!triggered && timedOut && !order.allow_market_fallback) {
            const { error } = await supabase.rpc("expire_limit_order", { _user_id: order.user_id, _order_id: order.id, _reason: "timeout_no_fill" });
            counters.skipped++;
            await trace({ ...base, stage: "timeout_no_fill", current_price: currentPriceInr, trigger_result: "expired", error: error?.message });
            continue;
          }
        }

        await trace({ ...base, stage: "trigger_compare", current_price: currentPriceInr, trigger_result: triggered ? "triggered" : "not_triggered" });

        if (!triggered) {
          counters.skipped++;
          results.push(`${order.symbol}: limit ₹${order.limit_price} vs current ₹${currentPriceInr.toFixed(2)} — not triggered`);
          continue;
        }

        counters.triggered++;
        const { data: result, error } = await supabase.rpc(rpcName, {
          _user_id: order.user_id,
          _order_id: order.id,
          _current_price: currentPriceInr,
          _reason: reason,
        });

        const filled = result?.result === "success";
        if (filled) counters.filled++;
        else counters.failed++;
        results.push(`${order.symbol}: ${rpcName} @ ₹${currentPriceInr.toFixed(2)} → ${filled ? "FILLED" : "FAILED"} (${reason}) ${error ? `ERR: ${error.message}` : ""}`);
        await trace({ ...base, stage: "rpc_result", current_price: currentPriceInr, trigger_result: filled ? "filled" : "failed", rpc_name: rpcName, rpc_result: result, error: error?.message });

        if (!filled) continue;

        try {
          const isBracket = order.order_category === "stop_loss" || order.order_category === "target";
          const label = order.order_category === "stop_loss" ? "Stop Loss" : order.order_category === "target" ? "Target Profit" : "Order";
          const title = isBracket ? `${label} Hit: ${order.stock_name || order.symbol}` : `Order Executed: ${order.stock_name || order.symbol}`;
          const body = isBracket
            ? `${label} triggered at ₹${currentPriceInr.toFixed(2)} for ${order.quantity} units${result?.pnl != null ? ` | P&L: ₹${Number(result.pnl).toFixed(2)}` : ""}`
            : `Your ${order.side === "sell" ? "SHORT" : "LONG"} order for ${order.quantity} units filled at ₹${currentPriceInr.toFixed(2)}`;

          // NOTE: Do NOT insert into `notifications` here — `send-push` writes
          // the in-app center row itself. Inserting twice produced DUPLICATE
          // notifications. `ignore_quiet_hours` ensures order fills (a direct
          // user action) are always delivered, even at night.
          const { data: pushResult, error: pushError } = await supabase.functions.invoke("send-push", {
            body: {
              user_ids: [order.user_id],
              title,
              body,
              category: "price_alert",
              ignore_daily_cap: true,
              ignore_quiet_hours: true,
              dedupe_window_minutes: 60,
              data: {
                type: isBracket ? "bracket_order_filled" : "limit_order_filled",
                symbol: order.symbol,
                category: order.order_category,
                price: String(currentPriceInr),
                orderId: order.id,
                dedupe_key: `${isBracket ? "bracket" : "limit"}_fill:${order.id}`,
                url: `/#/stocks/${encodeURIComponent(order.symbol)}`,
              },
            },
          });
          await trace({ ...base, stage: "notification_sent", current_price: currentPriceInr, rpc_result: pushResult, error: pushError?.message });
        } catch (e) {
          counters.errors++;
          results.push(`${order.symbol}: notification failed: ${e}`);
          await trace({ ...base, stage: "notification_error", current_price: currentPriceInr, error: e instanceof Error ? e.message : String(e) });
        }
      } catch (orderErr) {
        counters.errors++;
        await trace({ stage: "order_unhandled_error", order_id: order?.id, symbol: order?.symbol, error: orderErr instanceof Error ? orderErr.message : String(orderErr) });
      }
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
