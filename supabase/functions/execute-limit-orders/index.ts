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
  const day = ist.getDay(); // 0=Sun 6=Sat
  if (day === 0 || day === 6) return false;
  const mins = ist.getHours() * 60 + ist.getMinutes();
  return mins >= 555 && mins <= 930; // 9:15 – 15:30
}

/** US market: Mon-Fri 9:30 – 16:00 ET */
function isUSMarketOpen(): boolean {
  const now = new Date();
  const et = new Date(now.toLocaleString("en-US", { timeZone: "America/New_York" }));
  const day = et.getDay();
  if (day === 0 || day === 6) return false;
  const mins = et.getHours() * 60 + et.getMinutes();
  return mins >= 570 && mins <= 960; // 9:30 – 16:00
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

  // Early exit if no market is open — saves compute on nights/weekends
  const indianOpen = isIndianMarketOpen();
  const usOpen = isUSMarketOpen();
  if (!indianOpen && !usOpen) {
    return new Response(JSON.stringify({ message: "All markets closed, skipping", results: [] }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
  const results: string[] = [];

  try {
    // 1. Get all pending/open limit orders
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

    // Pre-fetch USD/INR rate
    const usdToInr = await fetchUsdToInr();
    results.push(`USD/INR rate: ${usdToInr}`);

    const now = Date.now();

    for (const order of orders) {
      const fetchSymbol = order.yahoo_symbol || order.symbol;
      const isIndian = isIndianSymbol(fetchSymbol);
      const marketOpen = isIndian ? isIndianMarketOpen() : isUSMarketOpen();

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

      // Skip if market is closed
      if (!marketOpen) {
        results.push(`${order.symbol}: market closed, skipping`);
        continue;
      }

      // Fetch live price
      const price = await fetchYahooPrice(fetchSymbol);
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
      const shouldExecute = limitTriggered || useFallback;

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

      const reason = useFallback ? (timedOut ? "timeout_market_fill" : "market_fallback") : "limit_triggered";
      const rpcName = order.side === "sell" ? "execute_limit_sell_order" : "execute_limit_buy_order";

      const { data: result, error } = await supabase.rpc(rpcName, {
        _user_id: order.user_id,
        _order_id: order.id,
        _current_price: currentPriceInr,
        _reason: reason,
      });

      const filled = result?.result === "success";
      results.push(`${order.symbol}: ${rpcName} @ ₹${currentPriceInr.toFixed(2)} → ${filled ? "FILLED" : "FAILED"} (${reason}) ${error ? `ERR: ${error.message}` : ""}`);

      // Send push notification for filled orders
      if (filled) {
        try {
          const { data: tokens } = await supabase
            .from("device_tokens")
            .select("token")
            .eq("user_id", order.user_id);

          if (tokens && tokens.length > 0) {
            // Create notification record
            await supabase.from("notifications").insert({
              user_id: order.user_id,
              category: "price_alerts",
              title: `Order Executed: ${order.stock_name || order.symbol}`,
              body: `Your ${order.side === "sell" ? "SHORT" : "LONG"} order for ${order.quantity} units filled at ₹${currentPriceInr.toFixed(2)}`,
              data: { orderId: order.id, symbol: order.symbol, price: currentPriceInr },
            });
          }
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
