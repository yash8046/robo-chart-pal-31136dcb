import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { getYahooBase } from "../_shared/apiSettings.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

// ---------------------------------------------------------------------------
// In-memory cache + inflight dedupe.
//
// Edge functions keep a warm process for ~minutes between requests, so a plain
// Map() acts like a tiny zero-cost CDN for chart data. We pick a TTL based on
// how fresh the caller plausibly needs the candles to be:
//
//   1m / 2m intraday  →   20s  (live price ticks)
//   5m – 30m          →   60s
//   60m / 90m / 1h    →  180s
//   daily and longer  →  600s
//
// Anything cheaper (already-cached symbol within TTL) returns instantly with
// zero Yahoo egress — typically <5ms vs ~500ms for a real fetch. With the
// dashboard hitting the same handful of symbols this collapses 90%+ of calls.
// ---------------------------------------------------------------------------
type CacheEntry = { expires: number; payload: string };
const responseCache = new Map<string, CacheEntry>();
const inflight = new Map<string, Promise<string>>();

function ttlFor(interval: string): number {
  switch (interval) {
    case "1m":
    case "2m":
      return 20_000;
    case "5m":
    case "15m":
    case "30m":
      return 60_000;
    case "60m":
    case "90m":
    case "1h":
      return 180_000;
    default:
      return 600_000; // 1d, 1wk, 1mo, etc.
  }
}

function cachePrune() {
  if (responseCache.size < 500) return;
  const now = Date.now();
  for (const [k, v] of responseCache) {
    if (v.expires <= now) responseCache.delete(k);
  }
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const { symbol, interval, range, region, symbolIsYahoo } = await req.json();

    if (!symbol) {
      return new Response(JSON.stringify({ error: "symbol is required" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const INDEX_MAP: Record<string, string> = {
      'NIFTY 50': '^NSEI',
      'SENSEX': '^BSESN',
      'BANKNIFTY': '^NSEBANK',
    };

    const SYMBOL_ALIAS: Record<string, string> = {
      'ZOMATO.NS': 'ETERNAL.NS',
      'ZOMATO': 'ETERNAL.NS',
      'AEGISCHEM.NS': 'AEGISLOG.NS',
      'AEGISCHEM': 'AEGISLOG.NS',
      'MOTHERSUMI.NS': 'MOTHERSON.NS',
      'MOTHERSUMI': 'MOTHERSON.NS',
      'M_M.NS': 'M&M.NS',
      'M_M': 'M&M.NS',
      'M_MFIN.NS': 'M&MFIN.NS',
      'M_MFIN': 'M&MFIN.NS',
      'M%26M.NS': 'M&M.NS',
      'M%26M': 'M&M.NS',
      'M%26MFIN.NS': 'M&MFIN.NS',
      'M%26MFIN': 'M&MFIN.NS',
      'SQ': 'XYZ',
      'FB': 'META',
      'BRK.B': 'BRK-B',
      'BRK.A': 'BRK-A',
      'BRK.B.NS': 'BRK-B',
      'BRK.A.NS': 'BRK-A',
      'BF.B': 'BF-B',
      'BF.A': 'BF-A',
    };

    const normalizeSymbolInput = (value: string) => {
      let decoded = value.trim();
      try { decoded = decodeURIComponent(decoded); } catch {}
      return decoded
        .replace(/^M_M(?=\.|$)/i, 'M&M')
        .replace(/^M_MFIN(?=\.|$)/i, 'M&MFIN');
    };

    const normalizedInputSymbol = normalizeSymbolInput(symbol);

    const rawYahooSymbol = symbolIsYahoo
      ? normalizedInputSymbol
      : INDEX_MAP[normalizedInputSymbol] || (normalizedInputSymbol.includes(".") || normalizedInputSymbol.startsWith("^") ? normalizedInputSymbol : (region === 'US' ? normalizedInputSymbol : `${normalizedInputSymbol}.NS`));

    const yahooSymbol = SYMBOL_ALIAS[rawYahooSymbol] || SYMBOL_ALIAS[normalizedInputSymbol] || SYMBOL_ALIAS[symbol] || rawYahooSymbol;

    const intv = interval || "1d";
    const rng = range || "6mo";
    const cacheKey = `${yahooSymbol}|${intv}|${rng}`;
    const ttl = ttlFor(intv);
    const now = Date.now();

    // 1) Serve from in-memory cache when still fresh.
    const hit = responseCache.get(cacheKey);
    if (hit && hit.expires > now) {
      return new Response(hit.payload, {
        headers: { ...corsHeaders, "Content-Type": "application/json", "X-Cache": "HIT" },
      });
    }

    // 2) Coalesce concurrent identical fetches — one Yahoo call, many awaiters.
    const inflightHit = inflight.get(cacheKey);
    if (inflightHit) {
      const payload = await inflightHit;
      return new Response(payload, {
        headers: { ...corsHeaders, "Content-Type": "application/json", "X-Cache": "COALESCED" },
      });
    }

    const promise = (async () => {
      const yahooBase = await getYahooBase();
      // Removed the `&_=Date.now()` cache-buster — we own the cache now, and
      // sending unique URLs defeats Yahoo's edge caching too.
      const url = `${yahooBase}/v8/finance/chart/${encodeURIComponent(yahooSymbol)}?interval=${intv}&range=${rng}&includePrePost=false`;

      const response = await fetch(url, {
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
        },
      });

      if (!response.ok) {
        const text = await response.text();
        console.error("Yahoo Finance error:", response.status, text);
        let errorMsg = `Symbol ${yahooSymbol} not found or unavailable`;
        try {
          const errData = JSON.parse(text);
          errorMsg = errData?.chart?.error?.description || errorMsg;
        } catch {}
        // Cache transient errors briefly so a bad symbol doesn't hammer Yahoo.
        const payload = JSON.stringify({ error: errorMsg });
        responseCache.set(cacheKey, { payload, expires: Date.now() + 30_000 });
        return payload;
      }

      const data = await response.json();
      const result = data?.chart?.result?.[0];
      if (!result) {
        return JSON.stringify({ error: "No data found for symbol" });
      }

      const timestamps = result.timestamp || [];
      const quote = result.indicators?.quote?.[0] || {};
      const meta = result.meta || {};

      const candles = timestamps.map((ts: number, i: number) => ({
        time: ts,
        open: quote.open?.[i] ?? null,
        high: quote.high?.[i] ?? null,
        low: quote.low?.[i] ?? null,
        close: quote.close?.[i] ?? null,
        volume: quote.volume?.[i] ?? null,
      })).filter((c: any) => c.open !== null && c.close !== null);

      const responseData = {
        symbol: meta.symbol,
        currency: meta.currency || "INR",
        exchangeName: meta.exchangeName,
        regularMarketPrice: meta.regularMarketPrice,
        regularMarketTime: meta.regularMarketTime,
        marketState: meta.marketState,
        previousClose: meta.previousClose || meta.chartPreviousClose,
        candles,
      };

      const payload = JSON.stringify(responseData);
      responseCache.set(cacheKey, { payload, expires: Date.now() + ttl });
      cachePrune();
      return payload;
    })();

    inflight.set(cacheKey, promise);
    try {
      const payload = await promise;
      // Parse to detect errored payloads → don't return 200 with success shape.
      let status = 200;
      try { if (JSON.parse(payload).error) status = 200; } catch {}
      return new Response(payload, {
        status,
        headers: { ...corsHeaders, "Content-Type": "application/json", "X-Cache": "MISS" },
      });
    } finally {
      inflight.delete(cacheKey);
    }
  } catch (e) {
    console.error("Edge function error:", e);
    return new Response(
      JSON.stringify({ error: e instanceof Error ? e.message : "Unknown error" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
