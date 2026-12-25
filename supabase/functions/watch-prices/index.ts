// Every minute, while there is something to watch: price alerts and waiting crypto practice
// orders. Until this job existed both only worked while the app was open on the right screen.
// Shares are looked at only during their own session, so an old closing price never fires.
import { rejectUntrustedJobCaller } from "../_shared/auth/cronGuard.ts";
import { adminClient } from "../_shared/edgeGuard.ts";
import { featureOn } from "../_shared/featureFlags.ts";
import { corsHeaders } from "../_shared/http/cors.ts";
import { getBatchStockQuotes } from "../_shared/market/batchQuotes.ts";
import { BINANCE_BASES } from "../_shared/market/cryptoPrice.ts";
import { cryptoOrderHit, settleCryptoOrder, type CryptoOrder } from "../_shared/market/cryptoOrders.ts";
import { alertReached, type PriceAlert } from "../_shared/market/priceAlerts.ts";
import { providerRegion, resolveStockSymbols } from "../_shared/market/symbols.ts";
import { fetchChart } from "../_shared/market/yahoo.ts";
import { priceAlertCopy } from "../_shared/notificationCopy.ts";
import { cryptoOrderPush } from "../_shared/notifications/cryptoOrderPush.ts";
import { createPushBatcher, must, startJobRun } from "../_shared/notifications/jobRun.ts";
import { holidayRowsToMap } from "../_shared/options/settings.ts";
import { calculateCharges, setExitChargeUsdInr } from "../_shared/tradingCharges.ts";
import { isStockSessionOpen, setIndianHolidays } from "../_shared/tradingCalendar.ts";

const LIMIT = 1000;
const MAX_AGE_MS = 25 * 60_000; // Indian quotes can arrive 15 minutes late, plus one 5-minute bar

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...corsHeaders, "Content-Type": "application/json" },
});

/** Last traded price per pair. A pair that Binance does not know is simply missing. */
async function cryptoPrices(pairs: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (!pairs.length) return out;
  for (const base of BINANCE_BASES) {
    try {
      const r = await fetch(`${base}/api/v3/ticker/24hr`, { signal: AbortSignal.timeout(8000) });
      if (!r.ok) continue;
      const want = new Set(pairs.map((p) => p.toUpperCase()));
      for (const t of await r.json() as { symbol: string; lastPrice: string; closeTime: number }[]) {
        const price = Number(t.lastPrice);
        // A delisted pair keeps its last price for ever; closeTime shows its age.
        if (want.has(t.symbol) && price > 0 && Date.now() - Number(t.closeTime) < 120_000) out.set(t.symbol, price);
      }
      return out;
    } catch { /* try the next address */ }
  }
  throw new Error("crypto prices unavailable");
}

async function usdToInr(): Promise<number> {
  const chart = await fetchChart({ symbol: "USDINR=X", interval: "1m", range: "1d", timeoutMs: 5000 });
  const rate = Number(chart.meta.regularMarketPrice);
  if (!(rate > 50 && rate < 200)) throw new Error("exchange rate unavailable");
  return rate;
}

const amount = (n: number, usd: boolean) => `${usd ? "$" : "₹"}${n.toLocaleString(usd ? "en-US" : "en-IN", {
  minimumFractionDigits: 2, maximumFractionDigits: n < 1 ? 6 : 2,
})}`;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const denied = await rejectUntrustedJobCaller(req, corsHeaders);
  if (denied) return denied;

  const admin = adminClient();
  let run: Awaited<ReturnType<typeof startJobRun>> | null = null;
  try {
    const now = Date.now();
    const holidays = must("trading_holidays", await admin.from("trading_holidays")
      .select("holiday_date,exchange,name,is_full_day").eq("exchange", "NSE"));
    setIndianHolidays(holidayRowsToMap(holidays as never));
    const open = { IN: isStockSessionOpen(now, "IN"), US: isStockSessionOpen(now, "US") };

    const [alertRows, orderRows] = await Promise.all([
      admin.from("price_alerts").select("id,user_id,kind,symbol,condition,price,label").eq("status", "active")
        .order("created_at").limit(LIMIT),
      admin.from("crypto_limit_orders").select("*").eq("status", "pending")
        .order("created_at").limit(LIMIT),
    ]);
    const alerts = must("price_alerts", alertRows) as PriceAlert[];
    const orders = must("crypto_limit_orders", orderRows) as CryptoOrder[];
    // While trading is switched off no new position opens. A stop-loss or target still closes one.
    const buysOn = orders.length > 0 && !(await featureOn("paper_trading_kill", false)) && await featureOn("crypto_enabled", true);
    const watched = orders.filter((o) => o.side === "sell" || buysOn);

    // --- prices, each asked for once
    const stockAlerts = open.IN || open.US ? alerts.filter((a) => a.kind === "stock") : [];
    const cryptoAlerts = alerts.filter((a) => a.kind === "crypto");
    const resolved = await resolveStockSymbols(admin, [...new Set(stockAlerts.map((a) => a.symbol))]);
    const yahooOf = (symbol: string) => resolved.map.get(symbol) ?? "";
    const wanted = new Set(stockAlerts.map((a) => yahooOf(a.symbol)).filter((y) => y && open[providerRegion(y)]));
    const [stocks, coins] = await Promise.all([
      wanted.size ? getBatchStockQuotes(wanted, { interval: "5m" }) : null,
      cryptoPrices([...new Set([...cryptoAlerts.map((a) => a.symbol), ...watched.map((o) => o.pair)])]),
    ]);

    const reached: { alert: PriceAlert; last: number; usd: boolean }[] = [];
    for (const alert of stockAlerts) {
      const yahoo = yahooOf(alert.symbol).toUpperCase();
      const quote = stocks?.quotes.get(yahoo);
      if (!quote || !open[providerRegion(yahoo)] || (quote.sourceAt && now - quote.sourceAt > MAX_AGE_MS)) continue;
      if (alertReached(alert, quote.price)) reached.push({ alert, last: quote.price, usd: providerRegion(yahoo) === "US" });
    }
    for (const alert of cryptoAlerts) {
      const last = coins.get(alert.symbol.toUpperCase());
      if (last && alertReached(alert, last)) reached.push({ alert, last, usd: true });
    }
    const dueNow = watched.filter((o) => {
      const last = coins.get(o.pair.toUpperCase());
      return Date.parse(o.expires_at) <= now || (last !== undefined && cryptoOrderHit(o, last));
    });
    if (!reached.length && !dueNow.length) return json({ ok: true, alerts: alerts.length, orders: orders.length });

    // --- act
    let filled = 0, ended = 0, fired = 0;
    const messages: Record<string, unknown>[] = [];

    for (const { alert, last, usd } of reached) {
      // Only the run that turns the alert off reports it.
      const { data, error } = await admin.from("price_alerts")
        .update({ status: "triggered", triggered_at: new Date().toISOString(), triggered_price: last })
        .eq("id", alert.id).eq("status", "active").select("id");
      if (error || !data?.length) continue;
      fired++;
      const url = `/${alert.kind === "crypto" ? "crypto" : "stock"}/${encodeURIComponent(alert.symbol)}`;
      messages.push({
        user_ids: [alert.user_id], category: "price_alert", server_track: true,
        ...priceAlertCopy({ symbol: alert.symbol, condition: alert.condition, label: alert.label, nowText: amount(last, usd) }),
        data: { type: "price_alert", symbol: alert.symbol, dedupe_key: `price_alert:${alert.id}`, url, deep_link: url },
      });
    }

    if (dueNow.length) {
      let fx = 0;
      try { fx = await usdToInr(); setExitChargeUsdInr(fx); } catch { /* fees fall back to the stored rate of the module */ }
      const tools = {
        rpc: async (name: string, args: Record<string, unknown>) => {
          const { data, error } = await admin.rpc(name, args);
          if (error) throw new Error(`${name}: ${error.message}`);
          return data;
        },
        charges: (notional: number) => {
          const c = calculateCharges({ market: "crypto", notional, mode: "regular" });
          return { total: c.total, breakdown: { brokerage: c.brokerage, exchange: c.exchange, gst: c.gst, slippage: c.slippage } };
        },
      };
      for (const order of dueNow) {
        try {
          const r = await settleCryptoOrder(order, coins.get(order.pair.toUpperCase()) ?? null, tools, now);
          if (r.result === "success" && r.order_id) {
            filled++;
            messages.push(cryptoOrderPush(order, { usd: Number(r.fill_price_usd), accountInr: Number(r.account_price_inr) }));
          } else if (r.ended && !r.error && r.released !== undefined) {
            ended++;
            if (order.order_category === "limit") messages.push(cryptoOrderPush(order, null));
          }
        } catch (e) { console.error("[watch-prices] order", order.id, String(e)); }
      }
    }

    if (messages.length) {
      run = await startJobRun(admin, "watch-prices");
      const batcher = createPushBatcher(admin, run.counters, "watch-prices");
      for (const m of messages) await batcher.add(m);
      await batcher.flush();
      await run.complete({ fired, filled, ended });
    }
    return json({ ok: true, alerts: alerts.length, orders: orders.length, fired, filled, ended });
  } catch (err) {
    console.error("[watch-prices]", err);
    if (run) await run.fail(err);
    return json({ error: String((err as Error)?.message ?? err) }, 500);
  }
});
