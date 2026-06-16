// Crypto limit-order trigger checker.
// Stateless: given a list of pending orders, fetches live Binance prices
// and returns which ones should fill. Region-agnostic — crypto trades 24/7
// in USD on Binance; the client converts to INR for display based on active
// region. Works for both IN and US regions identically.

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-app-version, x-app-build, x-app-platform, x-app-env",
};

type Side = "buy" | "sell";
type Category = "limit" | "stop_loss" | "target";

interface OrderIn {
  id: string;
  pair: string;            // e.g. "BTCUSDT"
  side: Side;              // buy = long entry, sell = short entry / long exit
  limitPriceUsd: number;
  orderCategory?: Category;
  createdAt?: number;      // epoch ms; orders older than this won't be filled against pre-existing prices (stateless: we always use current price)
  expiresAt?: number;
}

interface OrderOut {
  id: string;
  pair: string;
  status: "triggered" | "pending" | "expired" | "error";
  currentPriceUsd: number | null;
  fillPriceUsd?: number;
  reason?: string;
  error?: string;
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

async function fetchBinancePrices(symbols: string[]): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  if (!symbols.length) return map;
  const unique = [...new Set(symbols.map((s) => s.toUpperCase()))];
  // Binance batch ticker price endpoint
  const param = encodeURIComponent(JSON.stringify(unique));
  const url = `https://api.binance.com/api/v3/ticker/price?symbols=${param}`;
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 5000);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) {
      // Fallback to per-symbol when batch rejected
      await Promise.all(unique.map(async (sym) => {
        try {
          const r = await fetch(`https://api.binance.com/api/v3/ticker/price?symbol=${sym}`);
          if (!r.ok) return;
          const j = await r.json();
          const p = Number(j?.price);
          if (Number.isFinite(p) && p > 0) map.set(sym, p);
        } catch { /* ignore */ }
      }));
      return map;
    }
    const arr = await res.json() as Array<{ symbol: string; price: string }>;
    for (const row of arr) {
      const p = Number(row.price);
      if (Number.isFinite(p) && p > 0) map.set(row.symbol.toUpperCase(), p);
    }
    return map;
  } finally {
    clearTimeout(t);
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "POST required" }, 405);

  let body: { orders?: OrderIn[] } = {};
  try { body = await req.json(); } catch { return json({ error: "invalid JSON" }, 400); }

  const orders = Array.isArray(body.orders) ? body.orders : [];
  if (!orders.length) return json({ results: [], checkedAt: Date.now() });

  const now = Date.now();
  const symbols = orders.map((o) => o.pair).filter(Boolean);
  let priceMap: Map<string, number>;
  try {
    priceMap = await fetchBinancePrices(symbols);
  } catch (e) {
    return json({ error: "binance_fetch_failed", detail: e instanceof Error ? e.message : String(e) }, 502);
  }

  const results: OrderOut[] = orders.map((o) => {
    const sym = (o.pair || "").toUpperCase();
    const price = priceMap.get(sym);
    if (!price) {
      return { id: o.id, pair: sym, status: "error", currentPriceUsd: null, error: "no_price" };
    }
    if (o.expiresAt && now >= o.expiresAt) {
      return { id: o.id, pair: sym, status: "expired", currentPriceUsd: price };
    }
    const limit = Number(o.limitPriceUsd);
    if (!Number.isFinite(limit) || limit <= 0) {
      return { id: o.id, pair: sym, status: "error", currentPriceUsd: price, error: "bad_limit" };
    }
    const cat: Category = o.orderCategory || "limit";
    let triggered = false;
    if (cat === "stop_loss") {
      // SL: sell when price falls to/below limit (long SL); buy when price rises to/above limit (short SL)
      triggered = o.side === "sell" ? price <= limit : price >= limit;
    } else if (cat === "target") {
      // Target: sell when price rises to/above limit; buy-to-cover when price falls
      triggered = o.side === "sell" ? price >= limit : price <= limit;
    } else {
      // Regular limit: buy below limit, sell above limit
      triggered = o.side === "buy" ? price <= limit : price >= limit;
    }
    return {
      id: o.id,
      pair: sym,
      status: triggered ? "triggered" : "pending",
      currentPriceUsd: price,
      fillPriceUsd: triggered ? limit : undefined,
      reason: triggered ? `${cat}_${o.side}_triggered` : undefined,
    };
  });

  return json({ results, checkedAt: now, fxNote: "prices are USD; client converts to INR per active region" });
});
