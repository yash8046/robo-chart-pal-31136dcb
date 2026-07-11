import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';

const FINNHUB_API_KEY = Deno.env.get('FINNHUB_API_KEY') ?? '';
const BASE = 'https://finnhub.io/api/v1';

// In-memory cache (per isolate). 24h for news/events, 6h for insider/recommendations.
type CacheEntry = { data: unknown; ts: number; ttl: number };
const cache = new Map<string, CacheEntry>();

function getCached(key: string): unknown | null {
  const hit = cache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.ts > hit.ttl) {
    cache.delete(key);
    return null;
  }
  return hit.data;
}
function setCached(key: string, data: unknown, ttlMs: number) {
  cache.set(key, { data, ts: Date.now(), ttl: ttlMs });
}

// Finnhub symbol normalization.
// - US tickers: pass as-is (e.g. GOOG, AAPL)
// - Indian: yahoo suffix ".NS" -> "NSE:SYMBOL" for Finnhub (fallback to raw if unsupported)
// - Indices (^NSEI) not supported by Finnhub company APIs — return null so caller can 204.
function normalizeSymbol(sym: string): string | null {
  const s = (sym || '').trim().toUpperCase();
  if (!s) return null;
  if (s.startsWith('^')) return null; // indices unsupported
  if (s.endsWith('.NS')) return `NSE:${s.slice(0, -3)}`;
  if (s.endsWith('.BO')) return `BSE:${s.slice(0, -3)}`;
  return s;
}

function fmtDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

async function finnhub(path: string, params: Record<string, string>): Promise<unknown> {
  const url = new URL(BASE + path);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  url.searchParams.set('token', FINNHUB_API_KEY);
  const res = await fetch(url.toString());
  if (res.status === 403 || res.status === 401) {
    // Premium-tier endpoint on free plan — treat as empty.
    return null;
  }
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`Finnhub ${res.status}: ${text.slice(0, 200)}`);
  }
  return res.json();
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (!FINNHUB_API_KEY) {
    return new Response(JSON.stringify({ error: 'FINNHUB_API_KEY not configured' }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  try {
    const url = new URL(req.url);
    const action = url.searchParams.get('action') || '';
    const symbolRaw = url.searchParams.get('symbol') || '';
    const symbol = normalizeSymbol(symbolRaw);

    if (!symbol) {
      return new Response(JSON.stringify({ data: null, unsupported: true }), {
        status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const cacheKey = `${action}:${symbol}`;
    const hit = getCached(cacheKey);
    if (hit != null) {
      return new Response(JSON.stringify({ data: hit, cached: true }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const now = new Date();
    const past = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    const future = new Date(now.getTime() + 90 * 24 * 60 * 60 * 1000);

    let data: unknown;
    let ttl = 24 * 60 * 60 * 1000;

    switch (action) {
      case 'company-news':
        data = await finnhub('/company-news', {
          symbol,
          from: fmtDate(past),
          to: fmtDate(now),
        });
        ttl = 60 * 60 * 1000; // 1h for news
        break;
      case 'earnings-calendar':
        data = await finnhub('/calendar/earnings', {
          symbol,
          from: fmtDate(new Date(now.getTime() - 180 * 24 * 60 * 60 * 1000)),
          to: fmtDate(future),
        });
        ttl = 6 * 60 * 60 * 1000;
        break;
      case 'insider-transactions':
        data = await finnhub('/stock/insider-transactions', { symbol });
        ttl = 12 * 60 * 60 * 1000;
        break;
      case 'recommendation-trends':
        data = await finnhub('/stock/recommendation', { symbol });
        ttl = 12 * 60 * 60 * 1000;
        break;
      case 'stock-splits':
        data = await finnhub('/stock/split', {
          symbol,
          from: fmtDate(new Date(now.getTime() - 365 * 24 * 60 * 60 * 1000 * 3)),
          to: fmtDate(future),
        });
        break;
      case 'stock-dividends':
        data = await finnhub('/stock/dividend', {
          symbol,
          from: fmtDate(new Date(now.getTime() - 365 * 24 * 60 * 60 * 1000 * 2)),
          to: fmtDate(now),
        });
        break;
      default:
        return new Response(JSON.stringify({ error: `unknown action: ${action}` }), {
          status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
    }

    setCached(cacheKey, data, ttl);
    return new Response(JSON.stringify({ data }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: (err as Error).message }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
