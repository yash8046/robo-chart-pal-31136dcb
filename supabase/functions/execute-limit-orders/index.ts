import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

/** Simple IST market-hours check: Mon-Fri 9:15 – 15:30 IST for NSE */
function isIndianMarketOpen(): boolean {
  const now = new Date();
  const ist = new Date(now.toLocaleString("en-US", { timeZone: "Asia/Kolkata" }));
  const day = ist.getDay();
  if (day === 0 || day === 6) return false;
  const mins = ist.getHours() * 60 + ist.getMinutes();
  return mins >= 555 && mins <= 930;
}

/** US market: Mon-Fri 9:30 – 16:00 ET */
function isUSMarketOpen(): boolean {
  const now = new Date();
  const et = new Date(now.toLocaleString("en-US", { timeZone: "America/New_York" }));
  const day = et.getDay();
  if (day === 0 || day === 6) return false;
  const mins = et.getHours() * 60 + et.getMinutes();
  return mins >= 570 && mins <= 960;
}

function isIndianSymbol(yahooSymbol: string): boolean {
  return yahooSymbol.endsWith(".NS") || yahooSymbol.endsWith(".BO");
}

async function fetchYahooPrice(symbol: string): Promise<number | null> {
  try {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=1d&includePrePost=false&_=${Date.now()}`;
    const res = await fetch(url, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
      },
    });
    if (!res.ok) { await res.text(); return null; }
    const data = await res.json();
    const meta = data?.chart?.result?.[0]?.meta;
    return meta?.regularMarketPrice ?? null;
  } catch {
    return null;
  }
}

async function fetchUsdToInr(): Promise<number> {
  try {
    const price = await fetchYahooPrice("USDINR=X");
    return price && price > 50 ? price : 85.5;
  } catch {
    return 85.5;
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  // Allow force execution from cron jobs — bypasses market hour checks
  const url = new URL(req.url);
  const force = url.searchParams.get("force") === "true";

  const indianOpen = isIndianMarketOpen();
  const usOpen = isUSMarketOpen();
  if (!force && !indianOpen && !usOpen) {
    return new Response(JSON.stringify({ message: "All markets closed, skipping", results: [] }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
  const results: string[] = [];

  try {
    // 1. Get all pending/open limit orders (including bracket SL/TP legs)
    const { data: orders, error: fetchErr } = await supabase
      .from("limit_orders")
      .select("*")
      .in("status", ["pending", "open"]);

    if (fetchErr) throw fetchErr;
    if (!orders || orders.length === 0) {
      return new Response(JSON.stringify({ message: "No pending orders", results: [] }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    results.push(`Found ${orders.length} pending order(s)`);

    const usdToInr = await fetchUsdToInr();
    results.push(`USD/INR rate: ${usdToInr}`);

    const now = Date.now();

    // Cache prices to avoid duplicate Yahoo calls for same symbol
    const priceCache = new Map<string, number | null>();
    const getPrice = async (symbol: string): Promise<number | null> => {
      if (priceCache.has(symbol)) return priceCache.get(symbol)!;
      const p = await fetchYahooPrice(symbol);
      priceCache.set(symbol, p);
      return p;
    };

    for (const order of orders) {
      const fetchSymbol = order.yahoo_symbol || order.symbol;
      const isIndian = isIndianSymbol(fetchSymbol);
      const marketOpen = force || (isIndian ? isIndianMarketOpen() : isUSMarketOpen());

      // ── Bracket SL/TP leg handling ──
      if (order.order_category === "stop_loss" || order.order_category === "target") {
        if (!marketOpen) {
          results.push(`${order.symbol}: bracket ${order.order_category} — market closed, skipping`);
          continue;
        }

        const price = await getPrice(fetchSymbol);
        if (!price || price <= 0) {
          results.push(`${order.symbol}: bracket ${order.order_category} — no price data`);
          continue;
        }

        const currentPriceInr = isIndian ? price : price * usdToInr;
        let triggered = false;

        if (order.order_category === "stop_loss") {
          // For buy entry (long position): SL triggers when price <= SL price
          // For sell entry (short position): SL triggers when price >= SL price
          // The SL order side is opposite to entry: if entry was buy, SL side = sell
          if (order.side === "sell") {
            // Long position SL: price drops to or below SL
            triggered = currentPriceInr <= order.limit_price;
          } else {
            // Short position SL: price rises to or above SL
            triggered = currentPriceInr >= order.limit_price;
          }
        } else if (order.order_category === "target") {
          // Target profit: opposite of SL direction
          if (order.side === "sell") {
            // Long position TP: price rises to or above target
            triggered = currentPriceInr >= order.limit_price;
          } else {
            // Short position TP: price drops to or below target
            triggered = currentPriceInr <= order.limit_price;
          }
        }

        if (!triggered) {
          results.push(`${order.symbol}: ${order.order_category} ₹${order.limit_price} vs ₹${currentPriceInr.toFixed(2)} — not triggered`);
          continue;
        }

        // Execute bracket leg — this auto-cancels the sibling
        const { data: result, error } = await supabase.rpc("execute_bracket_leg", {
          _user_id: order.user_id,
          _order_id: order.id,
          _current_price: currentPriceInr,
          _reason: `${order.order_category}_triggered`,
        });

        const filled = result?.result === "success";
        results.push(`${order.symbol}: ${order.order_category} @ ₹${currentPriceInr.toFixed(2)} → ${filled ? "FILLED" : "FAILED"} ${error ? `ERR: ${error.message}` : ""}`);

        // Send notification for bracket fills
        if (filled) {
          try {
            const pnlStr = result?.pnl != null ? ` | P&L: ₹${Number(result.pnl).toFixed(2)}` : "";
            const catLabel = order.order_category === "stop_loss" ? "Stop Loss" : "Target Profit";
            await supabase.from("notifications").insert({
              user_id: order.user_id,
              category: "price_alerts",
              title: `${catLabel} Hit: ${order.stock_name || order.symbol}`,
              body: `${catLabel} triggered at ₹${currentPriceInr.toFixed(2)} for ${order.quantity} units${pnlStr}`,
              data: { orderId: order.id, symbol: order.symbol, price: currentPriceInr, category: order.order_category },
            });

            // Push notification
            const { data: tokens } = await supabase
              .from("device_tokens")
              .select("token")
              .eq("user_id", order.user_id);

            if (tokens && tokens.length > 0) {
              await supabase.functions.invoke("send-push", {
                body: {
                  user_ids: [order.user_id],
                  title: `${catLabel} Hit: ${order.stock_name || order.symbol}`,
                  body: `${order.quantity} units @ ₹${currentPriceInr.toFixed(2)}${pnlStr}`,
                  category: "price_alert",
                  ignore_daily_cap: true,
                  data: {
                    type: "bracket_order_filled",
                    symbol: order.symbol,
                    category: order.order_category,
                    price: String(currentPriceInr),
                    dedupe_key: `bracket_fill:${order.id}`,
                    url: `/#/stocks/${encodeURIComponent(order.symbol)}`,
                  },
                },
              });
            }
          } catch (e) {
            results.push(`${order.symbol}: notification failed: ${e}`);
          }
        }
        continue;
      }

      // ── Standard limit order handling (existing logic) ──

      // IOC: cancel if market not open
      if (order.time_in_force === "IOC" && !marketOpen) {
        const { error } = await supabase.rpc("expire_limit_order", {
          _user_id: order.user_id,
          _order_id: order.id,
          _reason: "ioc_market_closed",
        });
        results.push(`${order.symbol}: IOC cancelled (market closed) ${error ? `ERR: ${error.message}` : "OK"}`);
        continue;
      }

      // Hard expiry check
      if (order.expires_at && now >= new Date(order.expires_at).getTime()) {
        const { error } = await supabase.rpc("expire_limit_order", {
          _user_id: order.user_id,
          _order_id: order.id,
          _reason: "expired_eod",
        });
        results.push(`${order.symbol}: expired ${error ? `ERR: ${error.message}` : "OK"}`);
        continue;
      }

      if (!marketOpen) {
        results.push(`${order.symbol}: market closed, skipping`);
        continue;
      }

      const price = await getPrice(fetchSymbol);
      if (!price || price <= 0) {
        results.push(`${order.symbol}: no price data`);
        continue;
      }

      const currentPriceInr = isIndian ? price : price * usdToInr;

      const limitTriggered = order.side === "sell"
        ? currentPriceInr >= order.limit_price
        : currentPriceInr <= order.limit_price;

      const timedOut = !!order.timeout_at && now >= new Date(order.timeout_at).getTime();
      const isIOC = order.time_in_force === "IOC";
      const useFallback = !limitTriggered && (timedOut || isIOC) && order.allow_market_fallback;
      const shouldExecute = force || limitTriggered || useFallback;

      if (!shouldExecute) {
        if (isIOC) {
          const { error } = await supabase.rpc("expire_limit_order", {
            _user_id: order.user_id, _order_id: order.id, _reason: "ioc_not_triggered",
          });
          results.push(`${order.symbol}: IOC not triggered ${error ? `ERR: ${error.message}` : "OK"}`);
        } else if (timedOut && !order.allow_market_fallback) {
          const { error } = await supabase.rpc("expire_limit_order", {
            _user_id: order.user_id, _order_id: order.id, _reason: "timeout_no_fill",
          });
          results.push(`${order.symbol}: timeout cancelled ${error ? `ERR: ${error.message}` : "OK"}`);
        } else {
          results.push(`${order.symbol}: limit ₹${order.limit_price} vs current ₹${currentPriceInr.toFixed(2)} — not triggered`);
        }
        continue;
      }

      const reason = force ? "force_fill" : useFallback ? (timedOut ? "timeout_market_fill" : "market_fallback") : "limit_triggered";
      const rpcName = order.side === "sell" ? "execute_limit_sell_order" : "execute_limit_buy_order";

      const { data: result, error } = await supabase.rpc(rpcName, {
        _user_id: order.user_id,
        _order_id: order.id,
        _current_price: currentPriceInr,
        _reason: reason,
      });

      const filled = result?.result === "success";
      results.push(`${order.symbol}: ${rpcName} @ ₹${currentPriceInr.toFixed(2)} → ${filled ? "FILLED" : "FAILED"} (${reason}) ${error ? `ERR: ${error.message}` : ""}`);

      if (filled) {
        try {
          const notifTitle = `Order Executed: ${order.stock_name || order.symbol}`;
          const notifBody = `Your ${order.side === "sell" ? "SHORT" : "LONG"} order for ${order.quantity} units filled at ₹${currentPriceInr.toFixed(2)}`;

          await supabase.from("notifications").insert({
            user_id: order.user_id,
            category: "price_alerts",
            title: notifTitle,
            body: notifBody,
            data: { orderId: order.id, symbol: order.symbol, price: currentPriceInr },
          });

          // Send push notification
          await supabase.functions.invoke("send-push", {
            body: {
              user_ids: [order.user_id],
              title: notifTitle,
              body: notifBody,
              category: "price_alert",
              ignore_daily_cap: true,
              data: {
                type: "limit_order_filled",
                symbol: order.symbol,
                price: String(currentPriceInr),
                dedupe_key: `limit_fill:${order.id}`,
                url: `/#/stocks/${encodeURIComponent(order.symbol)}`,
              },
            },
          });
        } catch (e) {
          results.push(`${order.symbol}: notification failed: ${e}`);
        }
      }
    }

    return new Response(JSON.stringify({ message: "Done", results }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    console.error("execute-limit-orders error:", err);
    return new Response(JSON.stringify({ error: String(err), results }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
