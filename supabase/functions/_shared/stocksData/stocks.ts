// upstream stock data — the same REST endpoints the ZeroStake APK calls.
// Verified live against the upstream (2026-11-26) with real responses.
//
//   Live quote (one stock):
//     GET /v1/api/stocks_data/v1/accord_points/exchange/{NSE|BSE}/segment/CASH/latest_prices_ohlc/{SYMBOL}
//     Returns { ltp, close, dayChange, dayChangePerc, high, low, open, volume,
//               lastTradeTime, highPriceRange, lowPriceRange, ... }.
//
//   Historical candles:
//     GET /v1/api/charting_service/v4/chart/exchange/{NSE|BSE}/segment/CASH/{SYMBOL}
//       ?intervalInMinutes=<1|5|15|30|60|1440>&startTimeInMillis=&endTimeInMillis=
//     Returns { candles: [[tsSec, o, h, l, c, volume], ...] }.
//     Retention: ~1 year of 5m, ~30 days of 1m, several years of daily (1440).
//
//   Company details (fundamentals):
//     GET /v1/api/stocks_data/v1/company/search_id/{searchId}
//     searchId is the upstream slug (e.g. 'reliance-industries-ltd') — look it up
//     via the search endpoint when all you have is the NSE ticker.
//
//   Symbol search (ticker/name → searchId):
//     GET /v1/api/search/v3/query/global/st_query?query=<q>&web=true
//     Fallbacks: …/global_v2/st_query_global_v3, then the Upstox search (searchHits.ts)
//
// Unauthenticated; no upstream API key. Not a licensed feed.

import { upstreamBase, upstreamHeaders } from '../upstream/config.ts';
import { firstHits, readGrowwHits, readUpstoxHits, type StockSearchHit } from './searchHits.ts';


export type NseExchange = 'NSE' | 'BSE';
export type ChartInterval = 1 | 5 | 15 | 30 | 60 | 1440;

export class MarketDataError extends Error {
  constructor(message: string, public kind: 'unavailable' | 'rate_limited' | 'restricted' | 'not_found' | 'schema_changed') {
    super(message);
  }
}

async function fetchJson<T>(url: string, timeoutMs = 10_000): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { headers: upstreamHeaders(), signal: AbortSignal.timeout(timeoutMs) });
  } catch (e) {
    throw new MarketDataError(`Upstream request failed: ${e instanceof Error ? e.message : 'network error'}`, 'unavailable');
  }
  if (res.status === 429) throw new MarketDataError('Market data rate limit reached.', 'rate_limited');
  if (res.status === 401 || res.status === 403) throw new MarketDataError('Market data access restricted.', 'restricted');
  if (res.status === 404) throw new MarketDataError('Upstream symbol not found.', 'not_found');
  if (res.status >= 500) throw new MarketDataError('Upstream server error.', 'unavailable');
  if (res.status !== 200) throw new MarketDataError(`Unexpected upstream status ${res.status}.`, 'schema_changed');
  const text = await res.text();
  try { return JSON.parse(text) as T; }
  catch { throw new MarketDataError('Upstream returned non-JSON.', 'schema_changed'); }
}

export interface StockQuote {
  symbol: string;
  exchange: NseExchange;
  ltp: number | null;
  open: number | null;
  high: number | null;
  low: number | null;
  close: number | null;        // previous close
  dayChange: number | null;
  dayChangePerc: number | null;
  volume: number | null;
  lastTradeTime: number | null; // epoch seconds
  highPriceRange: number | null;
  lowPriceRange: number | null;
}

export async function fetchStockQuote(symbol: string, exchange: NseExchange = 'NSE'): Promise<StockQuote> {
  const url = `${upstreamBase()}/v1/api/stocks_data/v1/accord_points/exchange/${exchange}/segment/CASH/latest_prices_ohlc/${encodeURIComponent(symbol)}`;
  const d = await fetchJson<Record<string, unknown>>(url);
  const n = (v: unknown): number | null => {
    if (v === null || v === undefined) return null;
    const x = typeof v === 'number' ? v : Number(v);
    return Number.isFinite(x) ? x : null;
  };
  return {
    symbol: symbol.toUpperCase(),
    exchange,
    ltp: n(d.ltp ?? d.indicativePrice ?? d.referencePrice),
    open: n(d.open),
    high: n(d.high),
    low: n(d.low),
    close: n(d.close),
    dayChange: n(d.dayChange),
    dayChangePerc: n(d.dayChangePerc),
    volume: n(d.volume),
    lastTradeTime: n(d.lastTradeTime),
    highPriceRange: n(d.highPriceRange),
    lowPriceRange: n(d.lowPriceRange),
  };
}

/** Market depth / live order book — the upstream `tr_live_book` endpoint, same
 *  one ZeroStake's APK uses on its stock-detail bottom sheet. Returns totals
 *  plus per-level bids and asks. Shape is normalised so the client renders
 *  the "Buy Orders / Sell Orders" bar regardless of schema drift. */
export interface MarketDepth {
  symbol: string;
  exchange: NseExchange;
  totalBuyQty: number;
  totalSellQty: number;
  bids: Array<{ price: number; quantity: number; orders?: number }>;
  asks: Array<{ price: number; quantity: number; orders?: number }>;
}

export async function fetchMarketDepth(symbol: string, exchange: NseExchange = 'NSE'): Promise<MarketDepth> {
  const empty: MarketDepth = { symbol: symbol.toUpperCase(), exchange, totalBuyQty: 0, totalSellQty: 0, bids: [], asks: [] };
  // Verified live (2026-12-11, market open) by capturing HDFCBANK depth off
  // the upstream web page. Exact URL pattern:
  //   GET /v1/api/stocks_data/v1/tr_live_book/exchange/{NSE|BSE}/segment/CASH/{SYMBOL}/latest
  // Response: { buyBook: { "1": {price, qty, orderCount}, "2": {...}, … },
  //             sellBook: { "1": {...}, … }, symbol, tsInMillis, type: "MARKET_DEPTH" }
  const url = `${upstreamBase()}/v1/api/stocks_data/v1/tr_live_book/exchange/${exchange}/segment/CASH/${encodeURIComponent(symbol)}/latest`;
  try {
    const d = await fetchJson<Record<string, unknown>>(url);
    const nNum = (v: unknown): number => {
      if (v === null || v === undefined) return 0;
      const x = typeof v === 'number' ? v : Number(v);
      return Number.isFinite(x) ? x : 0;
    };
    // Primary shape: { buyBook: { "1": {price, qty, orderCount}, …}, sellBook: {…} }.
    // Keys "1".."5" are the 5 levels in priority order. Falls through to the
    // row-array and parallel-primitive shapes other product endpoints use
    // (F&O / commodity tr_live_book carry a different envelope).
    const fromPositionMap = (raw: unknown): Array<{ price: number; quantity: number; orders?: number }> => {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return [];
      const rows = raw as Record<string, unknown>;
      const keys = Object.keys(rows).sort((a, b) => Number(a) - Number(b));
      const out: Array<{ price: number; quantity: number; orders?: number }> = [];
      for (const k of keys) {
        const r = rows[k];
        if (!r || typeof r !== 'object') continue;
        const row = r as Record<string, unknown>;
        const price = nNum(row.price ?? row.rate ?? row.bidPrice ?? row.askPrice);
        const quantity = nNum(row.qty ?? row.quantity ?? row.totalQuantity ?? row.bidQty ?? row.askQty);
        const orders = nNum(row.orderCount ?? row.orders ?? row.bidOrder ?? row.askOrder);
        if (price > 0 || quantity > 0) out.push({ price, quantity, orders: orders > 0 ? orders : undefined });
      }
      return out;
    };
    const asRowLevels = (raw: unknown): Array<{ price: number; quantity: number; orders?: number }> => {
      if (!Array.isArray(raw)) return [];
      const out: Array<{ price: number; quantity: number; orders?: number }> = [];
      for (const r of raw) {
        if (!r || typeof r !== 'object') continue;
        const row = r as Record<string, unknown>;
        const price = nNum(row.price ?? row.rate ?? row.bidPrice ?? row.askPrice);
        const quantity = nNum(row.quantity ?? row.qty ?? row.totalQuantity ?? row.bidQty ?? row.askQty);
        const orders = nNum(row.orders ?? row.orderCount ?? row.bidOrder ?? row.askOrder);
        if (price > 0 || quantity > 0) out.push({ price, quantity, orders: orders > 0 ? orders : undefined });
      }
      return out;
    };
    const asParallelLevels = (prices: unknown, qtys: unknown, orders?: unknown): Array<{ price: number; quantity: number; orders?: number }> => {
      if (!Array.isArray(prices) || !Array.isArray(qtys)) return [];
      const out: Array<{ price: number; quantity: number; orders?: number }> = [];
      const n = Math.min(prices.length, qtys.length);
      for (let i = 0; i < n; i++) {
        const price = nNum(prices[i]);
        const quantity = nNum(qtys[i]);
        const order = Array.isArray(orders) ? nNum(orders[i]) : 0;
        if (price > 0 || quantity > 0) out.push({ price, quantity, orders: order > 0 ? order : undefined });
      }
      return out;
    };
    const buys = fromPositionMap(d.buyBook)
      .concat(asRowLevels(d.buy ?? d.bids ?? d.buyMarketDepth ?? d.bidPriceDepth));
    const sells = fromPositionMap(d.sellBook)
      .concat(asRowLevels(d.sell ?? d.asks ?? d.sellMarketDepth ?? d.askPriceDepth));
    if (!buys.length) buys.push(...asParallelLevels(d.bidPrice, d.bidQty, d.bidOrder));
    if (!sells.length) sells.push(...asParallelLevels(d.askPrice, d.askQty, d.askOrder));
    return {
      symbol: symbol.toUpperCase(),
      exchange,
      totalBuyQty: nNum(d.totalBuyQty ?? d.totalBuyQuantity ?? buys.reduce((s, r) => s + r.quantity, 0)),
      totalSellQty: nNum(d.totalSellQty ?? d.totalSellQuantity ?? sells.reduce((s, r) => s + r.quantity, 0)),
      bids: buys,
      asks: sells,
    };
  } catch {
    return empty;
  }
}

/** F&O / commodity market depth — Groww splits the two across two
 *  endpoint trees (`stocks_fo_data` for NSE/BSE FNO, `commodity_fo` for
 *  MCX commodities). Both return the same 5-level `buyBook`/`sellBook`
 *  shape so we reuse the MarketDepth type and the same normaliser.
 *  Verified 2026-12-16 against NIFTY26D2225700CE (NSE FNO) and the
 *  commodity endpoint path matches the string catalog captured from
 *  ZeroStake's APK (`/commodity_fo/v1/tr_live_book/exchange/MCX/
 *  segment/COMMODITY/`).  Response carries `type: "MARKET_DEPTH"` and
 *  per-level `{price, qty}` with no totals (we sum the levels
 *  ourselves). */
export type MarketDepthExchange = NseExchange | 'MCX';

export async function fetchFnoMarketDepth(contractId: string, exchange: MarketDepthExchange = 'NSE'): Promise<MarketDepth> {
  const empty: MarketDepth = { symbol: contractId.toUpperCase(), exchange: (exchange === 'MCX' ? 'NSE' : exchange), totalBuyQty: 0, totalSellQty: 0, bids: [], asks: [] };
  const url = exchange === 'MCX'
    ? `${upstreamBase()}/v1/api/commodity_fo/v1/tr_live_book/exchange/MCX/segment/COMMODITY/${encodeURIComponent(contractId)}/latest`
    : `${upstreamBase()}/v1/api/stocks_fo_data/v1/tr_live_book/exchange/${exchange}/segment/FNO/${encodeURIComponent(contractId)}/latest`;
  try {
    const d = await fetchJson<Record<string, unknown>>(url);
    const nNum = (v: unknown): number => {
      if (v === null || v === undefined) return 0;
      const x = typeof v === 'number' ? v : Number(v);
      return Number.isFinite(x) ? x : 0;
    };
    const fromPositionMap = (raw: unknown): Array<{ price: number; quantity: number; orders?: number }> => {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return [];
      const rows = raw as Record<string, unknown>;
      const keys = Object.keys(rows).sort((a, b) => Number(a) - Number(b));
      const out: Array<{ price: number; quantity: number; orders?: number }> = [];
      for (const k of keys) {
        const r = rows[k];
        if (!r || typeof r !== 'object') continue;
        const row = r as Record<string, unknown>;
        if (row.empty === true) continue;
        const price = nNum(row.price);
        const quantity = nNum(row.qty ?? row.quantity);
        const orders = nNum(row.orderCount ?? row.orders);
        if (price > 0 || quantity > 0) out.push({ price, quantity, orders: orders > 0 ? orders : undefined });
      }
      return out;
    };
    const buys = fromPositionMap(d.buyBook);
    const sells = fromPositionMap(d.sellBook);
    return {
      symbol: contractId.toUpperCase(),
      exchange: exchange === 'MCX' ? 'NSE' : exchange,
      totalBuyQty: buys.reduce((s, r) => s + r.quantity, 0),
      totalSellQty: sells.reduce((s, r) => s + r.quantity, 0),
      bids: buys,
      asks: sells,
    };
  } catch {
    return empty;
  }
}

/** Per-index snapshot — hits Groww's own `tr_live_indices` endpoint that
 *  groww.in uses for its own indices pages. Verified on 2026-12-16:
 *  polling both this and the older `accord_points/.../latest_indices_ohlc`
 *  for 15 s returned 16 vs 12 unique `tsInMillis` values — tr_live is
 *  ~33 % fresher, which is what makes Groww's ticker feel continuous
 *  where ours felt jittery. Response schema matches (`value`,
 *  `close`, `dayChange`, `dayChangePerc`, `tsInMillis`, `type: "LIVE_INDEX"`),
 *  so the caller doesn't change.
 *
 *  Both endpoints are singletons (one symbol per request); we fan out
 *  with a small concurrency cap in fetchIndicesList. Groww also has a
 *  batch POST at /tr_live/segment/CASH/latest_aggregated but it requires
 *  specific auth headers that aren't present on the public web calls. */
export async function fetchIndexQuote(symbol: string, exchange: NseExchange = 'NSE'): Promise<StockQuote> {
  const url = `${upstreamBase()}/v1/api/stocks_data/v1/tr_live_indices/exchange/${exchange}/segment/CASH/${encodeURIComponent(symbol)}/latest`;
  const d = await fetchJson<Record<string, unknown>>(url);
  const n = (v: unknown): number | null => {
    if (v === null || v === undefined) return null;
    const x = typeof v === 'number' ? v : Number(v);
    return Number.isFinite(x) ? x : null;
  };
  return {
    symbol: symbol.toUpperCase(),
    exchange,
    // Indices expose live spot as `value` (and `indexIndicativePrice` as a
    // fallback during pre-open). The regular stock `ltp` field is absent.
    ltp: n(d.value ?? d.indexIndicativePrice ?? d.ltp),
    open: n(d.open),
    high: n(d.high),
    low: n(d.low),
    close: n(d.close),
    dayChange: n(d.dayChange),
    dayChangePerc: n(d.dayChangePerc),
    volume: n(d.volume),
    lastTradeTime: n(d.tsInMillis != null ? Math.floor(Number(d.tsInMillis) / 1000) : d.lastTradeTime),
    highPriceRange: n(d.yearHighPrice ?? d.highPriceRange),
    lowPriceRange: n(d.yearLowPrice ?? d.lowPriceRange),
  };
}

export async function fetchIndicesList(symbols: string[], exchange: NseExchange = 'NSE', concurrency = 6): Promise<Map<string, StockQuote>> {
  const out = new Map<string, StockQuote>();
  const uniq = [...new Set(symbols.map(s => s.trim().toUpperCase()).filter(Boolean))];
  if (!uniq.length) return out;
  let next = 0;
  const worker = async () => {
    while (next < uniq.length) {
      const sym = uniq[next++];
      try { out.set(sym, await fetchIndexQuote(sym, exchange)); }
      catch { /* missing stays absent — caller inspects the map keys */ }
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, uniq.length) }, worker));
  return out;
}

/** Concurrent per-symbol fetches — upstream has no public batch endpoint for cash quotes. */
export async function fetchStockQuotes(symbols: string[], exchange: NseExchange = 'NSE', concurrency = 6): Promise<Map<string, StockQuote>> {
  const out = new Map<string, StockQuote>();
  const uniq = [...new Set(symbols.map(s => s.trim().toUpperCase()).filter(Boolean))];
  let next = 0;
  const worker = async () => {
    while (next < uniq.length) {
      const sym = uniq[next++];
      try { out.set(sym, await fetchStockQuote(sym, exchange)); }
      catch { /* missing stays absent — caller inspects the map keys */ }
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, uniq.length) }, worker));
  return out;
}

export interface ChartResponse {
  candles: Array<[number, number, number, number, number, number | null]>;
  startTimeEpochInMillis?: number;
  changeValue?: number | null;
  changePerc?: number | null;
  closingPrice?: number | null;
}

export async function fetchStockChart(symbol: string, params: { intervalInMinutes: ChartInterval; startTimeInMillis: number; endTimeInMillis: number; exchange?: NseExchange }): Promise<ChartResponse> {
  const exchange = params.exchange ?? 'NSE';
  const qs = new URLSearchParams({
    intervalInMinutes: String(params.intervalInMinutes),
    startTimeInMillis: String(params.startTimeInMillis),
    endTimeInMillis: String(params.endTimeInMillis),
  });
  const url = `${upstreamBase()}/v1/api/charting_service/v4/chart/exchange/${exchange}/segment/CASH/${encodeURIComponent(symbol)}?${qs}`;
  return fetchJson<ChartResponse>(url, 8_000);
}

export interface CompanyHeader {
  searchId: string;
  isin: string | null;
  displayName: string;
  shortName: string | null;
  upstreamCompanyId: string | null;
  industryName: string | null;
  industryId: string | null;
  type: string | null;
  nseScriptCode: string | null;
  bseScriptCode: string | null;
  nseTradingSymbol: string | null;
  bseTradingSymbol: string | null;
  isNseTradable: boolean;
  isBseTradable: boolean;
  logoUrl: string | null;
  sessionSchedule: string | null;
}

export interface CompanyDetails {
  header: CompanyHeader;
  // the upstream response has many more fields (financials, pros/cons, etc.) that we pass through raw.
  raw: Record<string, unknown>;
}

export async function fetchCompanyDetails(searchId: string): Promise<CompanyDetails | null> {
  const url = `${upstreamBase()}/v1/api/stocks_data/v1/company/search_id/${encodeURIComponent(searchId)}`;
  const d = await fetchJson<Record<string, unknown>>(url);
  if (!d || typeof d !== 'object' || !d.header) return null;
  const h = d.header as Record<string, unknown>;
  const header: CompanyHeader = {
    searchId: String(h.searchId ?? searchId),
    isin: typeof h.isin === 'string' ? h.isin : null,
    displayName: typeof h.displayName === 'string' ? h.displayName : (typeof h.shortName === 'string' ? h.shortName : searchId),
    shortName: typeof h.shortName === 'string' ? h.shortName : null,
    upstreamCompanyId: typeof h.upstreamCompanyId === 'string' ? h.upstreamCompanyId : null,
    industryName: typeof h.industryName === 'string' ? h.industryName : null,
    industryId: typeof h.industryId === 'string' ? h.industryId : null,
    type: typeof h.type === 'string' ? h.type : null,
    nseScriptCode: typeof h.nseScriptCode === 'string' ? h.nseScriptCode : null,
    bseScriptCode: typeof h.bseScriptCode === 'string' ? h.bseScriptCode : null,
    nseTradingSymbol: typeof h.nseTradingSymbol === 'string' ? h.nseTradingSymbol : null,
    bseTradingSymbol: typeof h.bseTradingSymbol === 'string' ? h.bseTradingSymbol : null,
    isNseTradable: h.isNseTradable === true,
    isBseTradable: h.isBseTradable === true,
    logoUrl: typeof h.logoUrl === 'string' ? h.logoUrl : null,
    sessionSchedule: typeof h.sessionSchedule === 'string' ? h.sessionSchedule : null,
  };
  return { header, raw: d };
}

export type { StockSearchHit };

const growwSearch = async (query: string, timeoutMs: number) =>
  readGrowwHits(await fetchJson(`${upstreamBase()}/v1/api/search/v3/query/global/st_query?query=${encodeURIComponent(query)}&web=true`, timeoutMs));
const growwSearchV3 = async (query: string) =>
  readGrowwHits(await fetchJson(`${upstreamBase()}/v1/api/search/v3/query/global_v2/st_query_global_v3?from=0&is_us_stocks=0&query=${encodeURIComponent(query)}`, 3_000));
async function upstoxSearch(query: string): Promise<StockSearchHit[]> {
  const base = Deno.env.get('UPSTOX_SEARCH_BASE')?.trim() || 'https://service.upstox.com';
  const res = await fetch(`${base}/search/open/v1?query=${encodeURIComponent(query)}&records=25`, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(3_000) });
  if (!res.ok) throw new MarketDataError(`Fallback search returned ${res.status}.`, 'unavailable');
  return readUpstoxHits(await res.json());
}

/**
 * Shares, indices, futures and options by name. Three services in this order, because one that is down or
 * rate limited left the search empty. Together they stay within the ten seconds the app waits.
 */
export async function searchStocks(query: string, limit = 10): Promise<StockSearchHit[]> {
  const hits = await firstHits([() => growwSearch(query, 4_000), () => growwSearchV3(query), () => upstoxSearch(query)]);
  return hits.slice(0, limit);
}

/**
 * Best-effort: given an NSE ticker (e.g. "RELIANCE"), find the upstream company
 * searchId by searching and picking the first stocks hit on NSE. Returns null
 * if nothing plausible matches.
 */
export async function resolveStockSearchId(ticker: string): Promise<string | null> {
  // Only this service knows the company page ids.
  const hits = (await growwSearch(ticker, 10_000)).slice(0, 10);
  const match = hits.find(h => h.entityType === 'Stocks' && (h.nseScriptCode === ticker || h.bseScriptCode === ticker || h.symbol === ticker))
    ?? hits.find(h => h.entityType === 'Stocks');
  return match?.searchId ?? null;
}
