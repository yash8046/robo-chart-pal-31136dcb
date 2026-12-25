import { aggregateCandles, intradaySeconds } from '@/lib/detailTimeframes';
import { supabase } from '@/integrations/supabase/client';
import { lookupYahooSymbol } from '@/lib/symbolDirectory';
import { capMapCache } from '@/lib/cacheUtils';

export interface YahooCandle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface YahooResponse {
  symbol: string;
  currency: string;
  exchangeName: string;
  regularMarketPrice: number;
  regularMarketTime?: number;
  marketState?: string;
  previousClose: number;
  candles: YahooCandle[];
}

// Yahoo natively supports: 1m,2m,5m,15m,30m,60m(=1h),90m,1d,5d,1wk,1mo,3mo.
// Non-native labels (3m,45m,2H,3H,8H,12H) map to the nearest fetchable
// resolution; tfBucketSec in TradingChart handles live-tick bucket rolling.
const INTERVAL_MAP: Record<string, { interval: string; range: string }> = {
  '1m':  { interval: '1m',  range: '1d' },
  '3m':  { interval: '1m',  range: '5d' },
  '5m':  { interval: '5m',  range: '5d' },
  '15m': { interval: '15m', range: '5d' },
  '30m': { interval: '30m', range: '1mo' },
  '45m': { interval: '15m', range: '1mo' },
  '1H':  { interval: '1h',  range: '1mo' },
  '2H':  { interval: '1h',  range: '1mo' },
  '3H':  { interval: '1h',  range: '3mo' },
  '4H':  { interval: '1h',  range: '3mo' },
  '8H':  { interval: '1h',  range: '6mo' },
  '12H': { interval: '1h',  range: '6mo' },
  '1D':  { interval: '1d',  range: '6mo' },
  '1W':  { interval: '1wk', range: '2y' },
  '1M':  { interval: '1mo', range: '10y' },
  '3M':  { interval: '3mo', range: '15y' },
  '6M':  { interval: '1mo', range: '15y' },
  '1Y':  { interval: '1mo', range: '20y' },
  '5Y':  { interval: '1wk', range: '5y' },
  // Stock-detail dashboard presets (distinct keys so we don't clash with
  // the chart/backtest meaning of "1D" = "1-day candles").
  'SD_1D': { interval: '5m',  range: '2d' },
  'SD_1W': { interval: '30m', range: '5d' },
  'SD_1M': { interval: '1d',  range: '1mo' },
  'SD_3M': { interval: '1d',  range: '3mo' },
  'SD_6M': { interval: '1d',  range: '6mo' },
  'SD_1Y': { interval: '1wk', range: '1y' },
  'SD_5Y': { interval: '1wk', range: '5y' },
};

const BACKTEST_INTERVAL_MAP: Record<string, { interval: string; range: string }> = {
  '1m':  { interval: '1m',  range: '7d' },
  '3m':  { interval: '5m',  range: '30d' },
  '5m':  { interval: '5m',  range: '30d' },
  '15m': { interval: '15m', range: '60d' },
  '30m': { interval: '30m', range: '60d' },
  '45m': { interval: '15m', range: '60d' },
  '1H':  { interval: '1h',  range: '1y' },
  '2H':  { interval: '1h',  range: '2y' },
  '3H':  { interval: '1h',  range: '2y' },
  '4H':  { interval: '1h',  range: '2y' },
  '8H':  { interval: '1h',  range: '2y' },
  '12H': { interval: '1h',  range: '2y' },
  '1D':  { interval: '1d',  range: '2y' },
  '1W':  { interval: '1wk', range: '5y' },
  '1M':  { interval: '1mo', range: '20y' },
  '3M':  { interval: '3mo', range: '25y' },
  '6M':  { interval: '1mo', range: '25y' },
  '1Y':  { interval: '1mo', range: '30y' },
  '5Y':  { interval: '1wk', range: '5y' },
};

// In-memory cache for fast reloads.
//
// BOUNDED on purpose: one entry can hold tens of thousands of candles (the
// backtest ranges go up to 30 years), and the installed app keeps a single
// WebView alive for days. Without a cap, browsing symbols/timeframes grew the
// JS heap for the whole session, which is what pushed iOS into memory pressure
// and stuttering. `capMapCache` keeps the most recently written entries.
const MAX_CACHED_SERIES = 24;
const dataCache = new Map<string, { data: YahooResponse; ts: number }>();
let cacheDateKey = new Date().toISOString().slice(0, 10);
const CACHE_TTL: Record<string, number> = {
  '1m': 30_000,
  '5m': 60_000,
  '15m': 2 * 60_000,
  '1H': 5 * 60_000,
  '4H': 10 * 60_000,
  '1D': 15 * 60_000,
  '1W': 30 * 60_000,
  '1M': 30 * 60_000,
  '3M': 30 * 60_000,
  '6M': 30 * 60_000,
  '1Y': 30 * 60_000,
  '5Y': 30 * 60_000,
  'SD_1D': 60_000,
  'SD_1W': 5 * 60_000,
  'SD_1M': 15 * 60_000,
  'SD_3M': 15 * 60_000,
  'SD_6M': 15 * 60_000,
  'SD_1Y': 30 * 60_000,
  'SD_5Y': 30 * 60_000,
};

const INDIAN_INDEX_SYMBOLS = new Set(['^NSEI', '^BSESN', '^NSEBANK']);

const YAHOO_SYMBOL_ALIASES: Record<string, string> = {
  ZOMATO: 'ETERNAL.NS',
  'ZOMATO.NS': 'ETERNAL.NS',
  TATAMOTORS: 'TMPV.NS',
  'TATAMOTORS.NS': 'TMPV.NS',
  'TATAMOTORS.BO': 'TMPV.BO',
};

function normalizeStockSymbolInput(symbol: string) {
  let decoded = symbol.trim();
  try {
    decoded = decodeURIComponent(decoded);
  } catch {}

  const normalized = decoded
    .replace(/^M_MFIN(?=\.|$)/i, 'M&MFIN')
    .replace(/^M_M(?=\.|$)/i, 'M&M');

  return YAHOO_SYMBOL_ALIASES[normalized.toUpperCase()] || normalized;
}

function inferRegionFromSymbol(symbol: string, fallback?: 'IN' | 'US', symbolIsYahoo?: boolean): 'IN' | 'US' | undefined {
  if (fallback) return fallback;
  if (symbol.endsWith('.NS') || symbol.endsWith('.BO') || INDIAN_INDEX_SYMBOLS.has(symbol) || symbol.startsWith('^')) {
    return 'IN';
  }
  if (symbolIsYahoo) return 'US';
  return undefined;
}

// The edge runtime returns 503 SUPABASE_EDGE_RUNTIME_SERVICE_DEGRADED when too
// many instances of the same function boot at once. Cap concurrency and retry
// transient failures with backoff instead of surfacing a blank screen.
const MAX_CONCURRENT = 4;
let active = 0;
const waiters: Array<() => void> = [];

async function acquireSlot() {
  if (active < MAX_CONCURRENT) { active++; return; }
  await new Promise<void>(resolve => waiters.push(resolve));
  active++;
}
function releaseSlot() {
  active--;
  waiters.shift()?.();
}

// "Failed to send a request" is how the client reports that no answer came at all.
export const isTransient = (msg: string) =>
  /^(?:429|5\d\d):|degraded|temporarily unavailable|failed to (?:fetch|send)|network|timeout|timed out/i.test(msg);

async function invokeYahoo(
  symbol: string,
  interval: string,
  range: string,
  region?: 'IN' | 'US',
  symbolIsYahoo = false,
  skipCache = false,
) {
  await acquireSlot();
  try {
    let lastError: Error | null = null;

    const startedAt = Date.now();
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const { data, error } = await supabase.functions.invoke('yahoo-finance', {
          body: { symbol, interval, range, region, symbolIsYahoo, skipCache },
        });

        if (error) {
          // The client's generic "non-2xx" message hides the HTTP status, so
          // read it from the response to make 503/429 retryable.
          const status = (error as { context?: { status?: number } }).context?.status;
          const base = error.message || 'Failed to fetch market data';
          throw new Error(status ? `${status}: ${base}` : base);
        }
        if (data?.error) throw new Error(data.error);

        return data as YahooResponse;
      } catch (e) {
        lastError = e instanceof Error ? e : new Error(String(e));
        // Two tries that both ran into the time limit are enough; the screen offers the next one.
        if (!isTransient(lastError.message) || attempt === 2 || Date.now() - startedAt > 20_000) break;
        // 400ms → 1200ms with jitter, letting the edge runtime recover.
        await new Promise(r => setTimeout(r, 400 * (attempt + 1) * (1 + Math.random())));
      }
    }

    throw lastError ?? new Error('Failed to fetch market data');
  } finally {
    releaseSlot();
  }
}


async function resolveYahooSymbol(symbol: string): Promise<{ symbol: string; region: 'IN' | 'US'; symbolIsYahoo: boolean } | null> {
  if (symbol.includes('.') || symbol.startsWith('^')) return null;

  // Uses the cached symbol directory instead of a per-call DB round-trip.
  const yahoo = await lookupYahooSymbol(symbol);
  if (!yahoo) return null;

  return {
    symbol: yahoo,
    region: inferRegionFromSymbol(yahoo, undefined, true) || 'US',
    symbolIsYahoo: true,
  };
}

const historyRequests = new Map<string, Promise<YahooResponse>>();

export function fetchYahooFinanceData(
  symbol: string,
  timeframe = '1D',
  backtest = false,
  region?: 'IN' | 'US',
  skipCache = false,
  symbolIsYahoo = false,
): Promise<YahooResponse> {
  const key = JSON.stringify([normalizeStockSymbolInput(symbol), timeframe, backtest, region, skipCache, symbolIsYahoo]);
  const existing = historyRequests.get(key);
  if (existing) return existing;
  const request = loadYahooFinanceData(symbol, timeframe, backtest, region, skipCache, symbolIsYahoo)
    .finally(() => { historyRequests.delete(key); });
  historyRequests.set(key, request);
  return request;
}

async function loadYahooFinanceData(
  symbol: string,
  timeframe: string = '1D',
  backtest: boolean = false,
  region?: 'IN' | 'US',
  skipCache: boolean = false,
  symbolIsYahoo: boolean = false
): Promise<YahooResponse> {
  const todayKey = new Date().toISOString().slice(0, 10);
  if (cacheDateKey !== todayKey) {
    dataCache.clear();
    cacheDateKey = todayKey;
  }

  const normalizedSymbol = normalizeStockSymbolInput(symbol);
  const cacheKey = `${normalizedSymbol}-${timeframe}-${backtest}-${region || ''}-${symbolIsYahoo}`;

  if (!skipCache) {
    const cached = dataCache.get(cacheKey);
    const ttl = CACHE_TTL[timeframe] || 60_000;
    if (cached && new Date(cached.ts).toISOString().slice(0, 10) === todayKey && Date.now() - cached.ts < ttl) {
      return cached.data;
    }
  }

  const map = backtest ? BACKTEST_INTERVAL_MAP : INTERVAL_MAP;
  const params = map[timeframe] || map['1D'];

  const inferredRegion = inferRegionFromSymbol(normalizedSymbol, region, symbolIsYahoo);

  let result: YahooResponse;

  try {
    result = await invokeYahoo(normalizedSymbol, params.interval, params.range, inferredRegion, symbolIsYahoo, skipCache);
  } catch (primaryError) {
    const resolved = await resolveYahooSymbol(normalizedSymbol);
    if (!resolved) throw primaryError;

    result = await invokeYahoo(
      resolved.symbol,
      params.interval,
      params.range,
      resolved.region,
      resolved.symbolIsYahoo,
      skipCache,
    );
  }

  // Holiday / empty-data fallback: when the exchange is closed for the whole
  // day (e.g. Maharashtra Day on NSE), Yahoo returns 0 candles for intraday
  // ranges. Walk down a chain of progressively wider/coarser ranges so the
  // chart always renders the most recent available candles instead of a blank
  // canvas. Tries to preserve granularity when possible.
  const FALLBACK_CHAIN: Array<{ interval: string; range: string }> = [
    { interval: '5m', range: '5d' },
    { interval: '15m', range: '1mo' },
    { interval: '1h', range: '3mo' },
    { interval: '1d', range: '6mo' },
    { interval: '1wk', range: '2y' },
  ];

  const requestedSeconds = intradaySeconds(timeframe);
  if (!result.candles || result.candles.length === 0) {
    for (const fb of FALLBACK_CHAIN) {
      // Skip fallbacks that aren't strictly wider than what we already tried.
      if (fb.interval === params.interval && fb.range === params.range) continue;
      if (requestedSeconds && fb.interval !== params.interval) continue;
      try {
        const widened = await invokeYahoo(
          result.symbol || normalizedSymbol,
          fb.interval,
          fb.range,
          inferredRegion,
          true,
          skipCache,
        );
        if (widened.candles && widened.candles.length > 0) {
          result = {
            ...widened,
            // Preserve the original live-quote metadata so downstream
            // freshness/holiday checks still see the true last-tick time.
            regularMarketPrice: result.regularMarketPrice || widened.regularMarketPrice,
            regularMarketTime: result.regularMarketTime || widened.regularMarketTime,
            marketState: result.marketState || widened.marketState,
            previousClose: result.previousClose || widened.previousClose,
          };
          break;
        }
      } catch {
        // try the next fallback
      }
    }
  }

  if (requestedSeconds && requestedSeconds > (intradaySeconds(params.interval) || requestedSeconds)) {
    result = { ...result, candles: aggregateCandles(result.candles || [], requestedSeconds, true) };
  }
  dataCache.set(cacheKey, { data: result, ts: Date.now() });
  capMapCache(dataCache, MAX_CACHED_SERIES);
  return result;
}

