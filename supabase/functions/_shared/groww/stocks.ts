// Groww stock data — the same REST endpoints the ZeroStake APK calls.
// Verified live against groww.in (2026-11-26) with real responses.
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
//     searchId is the Groww slug (e.g. 'reliance-industries-ltd') — look it up
//     via the search endpoint when all you have is the NSE ticker.
//
//   Symbol search (ticker/name → searchId):
//     GET /v1/api/search/v3/query/global/st_query?query=<q>&web=true
//
// Unauthenticated; no Groww API key. Not a licensed feed.

const BASE = 'https://groww.in';
const HEADERS: Record<string, string> = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  'Accept': 'application/json, text/plain, */*',
  'Accept-Language': 'en-US,en;q=0.9',
  'x-app-id': 'growwWeb',
  'Origin': 'https://groww.in',
  'Referer': 'https://groww.in/',
};

export type GrowwExchange = 'NSE' | 'BSE';
export type GrowwInterval = 1 | 5 | 15 | 30 | 60 | 1440;

export class GrowwStocksError extends Error {
  constructor(message: string, public kind: 'unavailable' | 'rate_limited' | 'restricted' | 'not_found' | 'schema_changed') {
    super(message);
  }
}

async function fetchJson<T>(url: string, timeoutMs = 10_000): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(timeoutMs) });
  } catch (e) {
    throw new GrowwStocksError(`Groww request failed: ${e instanceof Error ? e.message : 'network error'}`, 'unavailable');
  }
  if (res.status === 429) throw new GrowwStocksError('Groww rate limit reached.', 'rate_limited');
  if (res.status === 401 || res.status === 403) throw new GrowwStocksError('Groww access restricted.', 'restricted');
  if (res.status === 404) throw new GrowwStocksError('Groww endpoint 404.', 'not_found');
  if (res.status >= 500) throw new GrowwStocksError('Groww server error.', 'unavailable');
  if (res.status !== 200) throw new GrowwStocksError(`Unexpected Groww status ${res.status}.`, 'schema_changed');
  const text = await res.text();
  try { return JSON.parse(text) as T; }
  catch { throw new GrowwStocksError('Groww returned non-JSON.', 'schema_changed'); }
}

export interface GrowwStockQuote {
  symbol: string;
  exchange: GrowwExchange;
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

export async function fetchGrowwStockQuote(symbol: string, exchange: GrowwExchange = 'NSE'): Promise<GrowwStockQuote> {
  const url = `${BASE}/v1/api/stocks_data/v1/accord_points/exchange/${exchange}/segment/CASH/latest_prices_ohlc/${encodeURIComponent(symbol)}`;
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

/** Market depth / live order book — Groww's `tr_live_book` endpoint, same
 *  one ZeroStake's APK uses on its stock-detail bottom sheet. Returns totals
 *  plus per-level bids and asks. Shape is normalised so the client renders
 *  the "Buy Orders / Sell Orders" bar regardless of schema drift. */
export interface GrowwMarketDepth {
  symbol: string;
  exchange: GrowwExchange;
  totalBuyQty: number;
  totalSellQty: number;
  bids: Array<{ price: number; quantity: number; orders?: number }>;
  asks: Array<{ price: number; quantity: number; orders?: number }>;
}

export async function fetchGrowwMarketDepth(symbol: string, exchange: GrowwExchange = 'NSE'): Promise<GrowwMarketDepth> {
  const empty: GrowwMarketDepth = { symbol: symbol.toUpperCase(), exchange, totalBuyQty: 0, totalSellQty: 0, bids: [], asks: [] };
  const url = `${BASE}/v1/api/stocks_data/v1/tr_live_book/exchange/${exchange}/segment/CASH/${encodeURIComponent(symbol)}`;
  try {
    const d = await fetchJson<Record<string, unknown>>(url);
    const nNum = (v: unknown): number => {
      if (v === null || v === undefined) return 0;
      const x = typeof v === 'number' ? v : Number(v);
      return Number.isFinite(x) ? x : 0;
    };
    const asLevels = (raw: unknown): Array<{ price: number; quantity: number; orders?: number }> => {
      if (!Array.isArray(raw)) return [];
      const out: Array<{ price: number; quantity: number; orders?: number }> = [];
      for (const r of raw) {
        if (!r || typeof r !== 'object') continue;
        const row = r as Record<string, unknown>;
        const price = nNum(row.price ?? row.rate);
        const quantity = nNum(row.quantity ?? row.qty ?? row.totalQuantity);
        const orders = nNum(row.orders ?? row.orderCount);
        if (price > 0 || quantity > 0) out.push({ price, quantity, orders: orders > 0 ? orders : undefined });
      }
      return out;
    };
    const buys = asLevels(d.buy ?? d.bids ?? d.buyMarketDepth);
    const sells = asLevels(d.sell ?? d.asks ?? d.sellMarketDepth);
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

/** Per-index snapshot — the same endpoint ZeroStake's APK calls N times in
 *  parallel for its top ticker (NIFTY 50, SENSEX, BANK NIFTY, …). Groww's
 *  `latest_indices_ohlc/{SYM}` path is a singleton, not a batch — we fan out
 *  with a small concurrency cap and aggregate into the common Map shape so
 *  the frontend formatter (`close` as previous close, `dayChangePerc` as %
 *  change) just works. The response schema differs slightly from the stock
 *  quote endpoint: live price is `value` or `indexIndicativePrice`, there is
 *  no `ltp` field, and `symbol` comes back as the Groww underlying name. */
export async function fetchGrowwIndex(symbol: string, exchange: GrowwExchange = 'NSE'): Promise<GrowwStockQuote> {
  const url = `${BASE}/v1/api/stocks_data/v1/accord_points/exchange/${exchange}/segment/CASH/latest_indices_ohlc/${encodeURIComponent(symbol)}`;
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

export async function fetchGrowwIndices(symbols: string[], exchange: GrowwExchange = 'NSE', concurrency = 6): Promise<Map<string, GrowwStockQuote>> {
  const out = new Map<string, GrowwStockQuote>();
  const uniq = [...new Set(symbols.map(s => s.trim().toUpperCase()).filter(Boolean))];
  if (!uniq.length) return out;
  let next = 0;
  const worker = async () => {
    while (next < uniq.length) {
      const sym = uniq[next++];
      try { out.set(sym, await fetchGrowwIndex(sym, exchange)); }
      catch { /* missing stays absent — caller inspects the map keys */ }
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, uniq.length) }, worker));
  return out;
}

/** Concurrent per-symbol fetches — Groww has no public batch endpoint for cash quotes. */
export async function fetchGrowwStockQuotes(symbols: string[], exchange: GrowwExchange = 'NSE', concurrency = 6): Promise<Map<string, GrowwStockQuote>> {
  const out = new Map<string, GrowwStockQuote>();
  const uniq = [...new Set(symbols.map(s => s.trim().toUpperCase()).filter(Boolean))];
  let next = 0;
  const worker = async () => {
    while (next < uniq.length) {
      const sym = uniq[next++];
      try { out.set(sym, await fetchGrowwStockQuote(sym, exchange)); }
      catch { /* missing stays absent — caller inspects the map keys */ }
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, uniq.length) }, worker));
  return out;
}

export interface GrowwChartResponse {
  candles: Array<[number, number, number, number, number, number | null]>;
  startTimeEpochInMillis?: number;
  changeValue?: number | null;
  changePerc?: number | null;
  closingPrice?: number | null;
}

export async function fetchGrowwStockChart(symbol: string, params: { intervalInMinutes: GrowwInterval; startTimeInMillis: number; endTimeInMillis: number; exchange?: GrowwExchange }): Promise<GrowwChartResponse> {
  const exchange = params.exchange ?? 'NSE';
  const qs = new URLSearchParams({
    intervalInMinutes: String(params.intervalInMinutes),
    startTimeInMillis: String(params.startTimeInMillis),
    endTimeInMillis: String(params.endTimeInMillis),
  });
  const url = `${BASE}/v1/api/charting_service/v4/chart/exchange/${exchange}/segment/CASH/${encodeURIComponent(symbol)}?${qs}`;
  return fetchJson<GrowwChartResponse>(url, 15_000);
}

export interface GrowwCompanyHeader {
  searchId: string;
  isin: string | null;
  displayName: string;
  shortName: string | null;
  growwCompanyId: string | null;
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

export interface GrowwCompanyDetails {
  header: GrowwCompanyHeader;
  // Groww's response has many more fields (financials, pros/cons, etc.) that we pass through raw.
  raw: Record<string, unknown>;
}

export async function fetchGrowwCompanyDetails(searchId: string): Promise<GrowwCompanyDetails | null> {
  const url = `${BASE}/v1/api/stocks_data/v1/company/search_id/${encodeURIComponent(searchId)}`;
  const d = await fetchJson<Record<string, unknown>>(url);
  if (!d || typeof d !== 'object' || !d.header) return null;
  const h = d.header as Record<string, unknown>;
  const header: GrowwCompanyHeader = {
    searchId: String(h.searchId ?? searchId),
    isin: typeof h.isin === 'string' ? h.isin : null,
    displayName: typeof h.displayName === 'string' ? h.displayName : (typeof h.shortName === 'string' ? h.shortName : searchId),
    shortName: typeof h.shortName === 'string' ? h.shortName : null,
    growwCompanyId: typeof h.growwCompanyId === 'string' ? h.growwCompanyId : null,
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

export interface GrowwSearchHit {
  id: string;
  searchId: string;
  title: string;
  entityType: string | null;
  exchange: string | null;
  symbol: string | null;
  nseScriptCode: string | null;
  bseScriptCode: string | null;
  growwContractId: string | null;
}

/**
 * Search Groww's global symbol index. Great for turning an NSE ticker like
 * "RELIANCE" into the searchId "reliance-industries-ltd" that the company
 * endpoint expects.
 */
export async function searchGroww(query: string, limit = 10): Promise<GrowwSearchHit[]> {
  const url = `${BASE}/v1/api/search/v3/query/global/st_query?query=${encodeURIComponent(query)}&web=true`;
  const d = await fetchJson<{ data?: { content?: Array<Record<string, unknown>> } }>(url);
  const content = d.data?.content ?? [];
  return content.slice(0, limit).map(row => ({
    id: String(row.id ?? ''),
    searchId: String(row.search_id ?? row.id ?? ''),
    title: String(row.title ?? ''),
    entityType: typeof row.entity_type === 'string' ? row.entity_type : null,
    exchange: typeof row.exchange === 'string' ? row.exchange : null,
    symbol: typeof row.symbol === 'string' ? row.symbol : null,
    nseScriptCode: typeof row.nse_scrip_code === 'string' ? row.nse_scrip_code : null,
    bseScriptCode: typeof row.bse_scrip_code === 'string' ? row.bse_scrip_code : null,
    growwContractId: typeof row.groww_contract_id === 'string' ? row.groww_contract_id : null,
  }));
}

/**
 * Best-effort: given an NSE ticker (e.g. "RELIANCE"), find the Groww company
 * searchId by searching and picking the first stocks hit on NSE. Returns null
 * if nothing plausible matches.
 */
export async function resolveGrowwSearchId(ticker: string): Promise<string | null> {
  const hits = await searchGroww(ticker, 10);
  const match = hits.find(h => h.entityType === 'Stocks' && (h.nseScriptCode === ticker || h.bseScriptCode === ticker || h.symbol === ticker))
    ?? hits.find(h => h.entityType === 'Stocks');
  return match?.searchId ?? null;
}
