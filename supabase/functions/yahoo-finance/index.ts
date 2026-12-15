import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { getYahooBase } from "../_shared/apiSettings.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

// ---------------------------------------------------------------------------
// Two-tier cache:
//   L1 — per-instance in-memory Map (instant, free, but isolated per worker)
//   L2 — shared Postgres table `stock_quotes_cache` (one fetch per cluster)
//
// At scale Cloud spawns many parallel edge instances, so L1 alone only catches
// repeat hits on the same worker. L2 makes one Yahoo fetch serve every worker
// for the TTL window — this is what brings 1000 DAU into the $3-5/day band.
//
// TTL policy (matches the candle interval, per user spec):
//   1m   →  60s
//   2m   → 120s
//   5m   → 300s
//   15m  → 900s
//   30m  → 1800s
//   60m  → 3600s
//   90m  → 5400s
//   1d+  → 600s  (daily/weekly/monthly bars rarely need fresher than 10min)
//   quote-only (no candles) → 60s
// ---------------------------------------------------------------------------
type CacheEntry = { expires: number; payload: string };
const responseCache = new Map<string, CacheEntry>();
const inflight = new Map<string, Promise<string>>();

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const db = (SUPABASE_URL && SERVICE_ROLE)
  ? createClient(SUPABASE_URL, SERVICE_ROLE, { auth: { persistSession: false } })
  : null;

function ttlFor(interval: string): number {
  switch (interval) {
    case "1m": return 60_000;
    case "2m": return 120_000;
    case "5m": return 300_000;
    case "15m": return 900_000;
    case "30m": return 1_800_000;
    case "60m":
    case "1h": return 3_600_000;
    case "90m": return 5_400_000;
    default: return 600_000; // 1d, 1wk, 1mo, etc.
  }
}

function cachePrune() {
  if (responseCache.size < 500) return;
  const now = Date.now();
  for (const [k, v] of responseCache) {
    if (v.expires <= now) responseCache.delete(k);
  }
}

// COST OPTIMIZATION (safe tier): two small per-isolate maps that remove the
// two remaining sources of redundant stock_quotes_cache traffic.
//   missUntil  — a key we just looked up and found absent/expired in L2. Asking
//                again within the miss window is pure waste; the Yahoo fetch is
//                already in flight or has just repopulated L1.
//   wroteUntil — we already UPSERTed this key; re-writing the same row before
//                its TTL is half spent changes nothing but costs a write.
const dbMissUntil = new Map<string, number>();
const dbWroteUntil = new Map<string, number>();
const MISS_WINDOW_MS = 30_000;

function pruneMaps() {
  const now = Date.now();
  if (dbMissUntil.size > 500) for (const [k, v] of dbMissUntil) if (v <= now) dbMissUntil.delete(k);
  if (dbWroteUntil.size > 500) for (const [k, v] of dbWroteUntil) if (v <= now) dbWroteUntil.delete(k);
}

async function readDbCache(key: string): Promise<string | null> {
  if (!db) return null;
  const missUntil = dbMissUntil.get(key);
  if (missUntil && missUntil > Date.now()) return null;
  try {
    const { data } = await db
      .from("stock_quotes_cache")
      .select("payload, expires_at")
      .eq("cache_key", key)
      .maybeSingle();
    if (!data || new Date(data.expires_at).getTime() <= Date.now()) {
      dbMissUntil.set(key, Date.now() + MISS_WINDOW_MS);
      pruneMaps();
      return null;
    }
    dbMissUntil.delete(key);
    return typeof data.payload === "string" ? data.payload : JSON.stringify(data.payload);
  } catch {
    return null;
  }
}

/** Ignores expiry — used only when Yahoo is unreachable, so users see the
 *  last-known data instead of an error/blank screen. */
async function readStaleDbCache(key: string): Promise<string | null> {
  if (!db) return null;
  try {
    const { data } = await db
      .from("stock_quotes_cache")
      .select("payload")
      .eq("cache_key", key)
      .maybeSingle();
    if (!data) return null;
    return typeof data.payload === "string" ? data.payload : JSON.stringify(data.payload);
  } catch {
    return null;
  }
}

async function writeDbCache(key: string, payload: string, ttlMs: number): Promise<void> {
  if (!db) return;
  // Skip the UPSERT if this isolate already wrote this key and less than half
  // its TTL has elapsed — the stored row is still serving other isolates.
  const wroteUntil = dbWroteUntil.get(key);
  if (wroteUntil && wroteUntil > Date.now()) return;
  try {
    const expiresAt = new Date(Date.now() + ttlMs).toISOString();
    // payload column is JSONB — we must parse first so PostgREST stores it as JSON, not a string.
    let parsed: unknown = payload;
    try { parsed = JSON.parse(payload); } catch {}
    await db.from("stock_quotes_cache").upsert(
      { cache_key: key, payload: parsed, expires_at: expiresAt },
      { onConflict: "cache_key" },
    );
    dbWroteUntil.set(key, Date.now() + Math.max(5_000, Math.floor(ttlMs / 2)));
    dbMissUntil.delete(key);
    pruneMaps();
  } catch {
    // Cache writes are best-effort.
  }
}



serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const { symbol, interval, range, region, symbolIsYahoo, skipCache } = await req.json();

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
    const isFreshRequest = skipCache === true;
    const cacheKey = `${yahooSymbol}|${intv}|${rng}${isFreshRequest ? '|fresh' : ''}`;
    const ttl = isFreshRequest ? 5_000 : ttlFor(intv);
    const now = Date.now();

    // Edge-cache TTL for Cloudflare Worker + browser, derived from the
    // same in-process TTL we already compute. Lets the Worker collapse
    // many identical requests into one Supabase hit — biggest single
    // throughput win for yahoo-finance at scale.
    // `stale-while-revalidate` lets the edge serve an old copy for an
    // extra window while the Worker refreshes in the background, so
    // bursty traffic never queues up on a cold cache miss.
    const edgeMaxAge = Math.max(1, Math.round(ttl / 1000));
    const edgeSwr = Math.max(5, Math.min(60, edgeMaxAge));
    const edgeCacheHeaders = isFreshRequest
      ? { "Cache-Control": "no-store" }
      : { "Cache-Control": `public, max-age=${edgeMaxAge}, s-maxage=${edgeMaxAge}, stale-while-revalidate=${edgeSwr}` };

    // 1) L1 — in-memory cache (instant, per-worker).
    const hit = responseCache.get(cacheKey);
    if (hit && hit.expires > now) {
      return new Response(hit.payload, {
        headers: { ...corsHeaders, "Content-Type": "application/json", "X-Cache": "L1-HIT", ...edgeCacheHeaders },
      });
    }

    // 2) Coalesce concurrent identical fetches — one Yahoo call, many awaiters.
    const inflightHit = inflight.get(cacheKey);
    if (inflightHit) {
      const payload = await inflightHit;
      return new Response(payload, {
        headers: { ...corsHeaders, "Content-Type": "application/json", "X-Cache": "COALESCED", ...edgeCacheHeaders },
      });
    }

    // 3) L2 — shared DB cache. SKIP for `skipCache=true` (5s freshness) requests:
    //    a DB round-trip is heavier than an occasional duplicate Yahoo hit,
    //    and the fresh path is what generates the bulk of stock_quotes_cache
    //    read/write volume. L1 + inflight coalescing still protect Yahoo.
    if (!isFreshRequest) {
      const dbHit = await readDbCache(cacheKey);
      if (dbHit) {
        // Promote to L1 for the FULL remaining TTL (capped at 5 min) so we
        // don't hit the DB again while the L2 row is still valid.
        responseCache.set(cacheKey, { payload: dbHit, expires: now + Math.min(ttl, 300_000) });
        return new Response(dbHit, {
          headers: { ...corsHeaders, "Content-Type": "application/json", "X-Cache": "L2-HIT", ...edgeCacheHeaders },
        });
      }
    }



    const promise = (async () => {
      const yahooBase = await getYahooBase();
      // Removed the `&_=Date.now()` cache-buster — we own the cache now, and
      // sending unique URLs defeats Yahoo's edge caching too.
      const path = `/v8/finance/chart/${encodeURIComponent(yahooSymbol)}?interval=${intv}&range=${rng}&includePrePost=false`;
      const url = `${yahooBase}${path}`;

      // Yahoo intermittently drops the TLS connection ("peer closed connection
      // without sending TLS close_notify"). Retry with backoff and fail over to
      // the sibling host before surfacing an error.
      const bases = Array.from(new Set([
        yahooBase,
        yahooBase.includes("query1") ? yahooBase.replace("query1", "query2") : "https://query2.finance.yahoo.com",
        "https://query1.finance.yahoo.com",
      ]));
      let response: Response | null = null;
      let lastErr: unknown = null;
      for (let attempt = 0; attempt < bases.length * 2; attempt++) {
        const base = bases[attempt % bases.length];
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 8000);
        try {
          response = await fetch(`${base}${path}`, {
            signal: controller.signal,
            headers: {
              "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
            },
          });
          break;
        } catch (e) {
          lastErr = e;
          await new Promise((r) => setTimeout(r, 150 * (attempt + 1)));
        } finally {
          clearTimeout(timer);
        }
      }

      if (!response) {
        console.error("Yahoo Finance network error:", lastErr instanceof Error ? lastErr.message : String(lastErr), url);
        // Serve stale data if we have any, otherwise a soft error the client
        // can retry — never a hard 500 that blanks the screen.
        const stale = await readStaleDbCache(cacheKey);
        if (stale) return stale;
        const payload = JSON.stringify({ error: "Market data temporarily unavailable. Please retry." });
        responseCache.set(cacheKey, { payload, expires: Date.now() + 15_000 });
        return payload;
      }


      if (!response.ok) {
        const text = await response.text();
        console.error("Yahoo Finance error:", response.status, text);
        let errorMsg = `Symbol ${yahooSymbol} not found or unavailable`;
        try {
          const errData = JSON.parse(text);
          errorMsg = errData?.chart?.error?.description || errorMsg;
        } catch {}
        // Cache transient errors in L1 only — writing 60s error rows to L2 was
        // spamming stock_quotes_cache UPSERTs for bad/unavailable symbols.
        const payload = JSON.stringify({ error: errorMsg });
        responseCache.set(cacheKey, { payload, expires: Date.now() + 60_000 });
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
      // Write to L2 (shared DB cache) so other edge instances reuse it —
      // but ONLY for the non-fresh path. A 5s TTL row is not worth an UPSERT.
      if (!isFreshRequest) {
        writeDbCache(cacheKey, payload, ttl);
      }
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
        headers: { ...corsHeaders, "Content-Type": "application/json", "X-Cache": "MISS", ...edgeCacheHeaders },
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
