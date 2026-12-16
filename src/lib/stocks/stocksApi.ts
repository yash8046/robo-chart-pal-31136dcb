// Client wrapper for the market-data edge function. Invocations now go
// through `./marketClient`, which transparently routes to the Cloudflare
// Worker proxy when VITE_MARKET_API_BASE is set.

export type NseExchange = 'NSE' | 'BSE';
export type ChartInterval = 1 | 5 | 15 | 30 | 60 | 1440;

export interface StockQuote {
  symbol: string;
  exchange: NseExchange;
  ltp: number | null;
  open: number | null;
  high: number | null;
  low: number | null;
  close: number | null;
  dayChange: number | null;
  dayChangePerc: number | null;
  volume: number | null;
  lastTradeTime: number | null;
  highPriceRange: number | null;
  lowPriceRange: number | null;
}

export interface ChartCandles {
  candles: Array<[number, number, number, number, number, number | null]>;
  startTimeEpochInMillis?: number;
  changeValue?: number | null;
  changePerc?: number | null;
  closingPrice?: number | null;
  /** Which backend path served this response. 'upstream-auth' = signed-in cookie
   *  on the Supabase project (matches a the upstream tab); 'upstream-anon' = anon the upstream
   *  endpoint (NSE/BSE cash only — MCX returns empty here). */
  source?: 'upstream-auth' | 'upstream-anon';
  via?: 'cookie' | 'bearer' | 'api-key' | 'none';
}

export interface ChartAuthProbeResult {
  hasCredential: boolean;
  via: 'cookie' | 'bearer' | 'api-key' | 'none';
  note: string;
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

export interface CompanyProfile {
  header: CompanyHeader;
  raw: Record<string, unknown>;
}

// Parsed view over the raw company payload — the shapes the upstream web returns.
export interface CompanyDetails {
  fullName: string | null;
  parentCompany: string | null;
  headquarters: string | null;
  websiteUrl: string | null;
  ceo: string | null;
  managingDirector: string | null;
  foundedYear: number | null;
  businessSummary: string | null;
}

export interface FundamentalRow { name: string; shortName: string; value: string }

export interface PriceRangeData { yearHighPrice: number | null; yearLowPrice: number | null }

export interface ShareholdingQuarter {
  quarter: string;           // e.g. "Sep '26"
  promoters: number;         // percentages, 0..100
  fii: number;
  dii: number;
  publicHolders: number;     // "public" is reserved in TS, so publicHolders
  others: number;
}

export function parseCompanyDetails(raw: Record<string, unknown>): CompanyDetails {
  const d = (raw.details ?? {}) as Record<string, unknown>;
  const s = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
  const n = (v: unknown): number | null => {
    if (v == null) return null;
    const x = Number(v);
    return Number.isFinite(x) ? x : null;
  };
  return {
    fullName: s(d.fullName),
    parentCompany: s(d.parentCompany),
    headquarters: s(d.headquarters),
    websiteUrl: s(d.websiteUrl),
    ceo: s(d.ceo),
    managingDirector: s(d.managingDirector),
    foundedYear: n(d.foundedYear),
    businessSummary: s(d.businessSummary),
  };
}

export function parseStockFundamentals(raw: Record<string, unknown>): FundamentalRow[] {
  const arr = Array.isArray(raw.fundamentals) ? (raw.fundamentals as Array<Record<string, unknown>>) : [];
  const out: FundamentalRow[] = [];
  for (const row of arr) {
    const name = typeof row.name === 'string' ? row.name : '';
    const shortName = typeof row.shortName === 'string' ? row.shortName : name;
    const value = typeof row.value === 'string' ? row.value : '';
    if (name && value) out.push({ name, shortName, value });
  }
  return out;
}

export function parseStockPriceData(raw: Record<string, unknown>, exchange: NseExchange = 'NSE'): PriceRangeData {
  const pd = (raw.priceData ?? {}) as Record<string, Record<string, unknown>> | undefined;
  const bucket = pd?.[exchange.toLowerCase()] ?? pd?.nse ?? pd?.bse ?? {};
  const n = (v: unknown): number | null => {
    const x = Number(v); return Number.isFinite(x) && x > 0 ? x : null;
  };
  return { yearHighPrice: n(bucket.yearHighPrice), yearLowPrice: n(bucket.yearLowPrice) };
}

// shareholdingPatternV2.data is an object keyed by quarter → { promoters, fii, dii, others, public }.
// Returns quarters newest-first with numeric percentages (0..100).
export function parseStockShareholding(raw: Record<string, unknown>): ShareholdingQuarter[] {
  const v2 = (raw.shareholdingPatternV2 ?? {}) as Record<string, unknown>;
  const data = (v2.data ?? {}) as Record<string, unknown>;
  const n = (x: unknown): number => {
    const v = Number(x); return Number.isFinite(v) ? v : 0;
  };
  const entries: ShareholdingQuarter[] = [];
  for (const [quarter, raw] of Object.entries(data)) {
    const row = (raw ?? {}) as Record<string, unknown>;
    entries.push({
      quarter,
      promoters: n(row.promoters),
      fii: n(row.fii),
      dii: n(row.dii),
      publicHolders: n(row.public),
      others: n(row.others),
    });
  }
  // the upstream returns quarters in reverse-chronological order already, but be defensive:
  // sort by a parsed month index (Sep > Jun > Mar > Dec of prior year, …).
  const monthIdx = (q: string): number => {
    const m = /^([A-Za-z]{3})\s*'?(\d{2})/.exec(q);
    if (!m) return 0;
    const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
    const mi = months.indexOf(m[1]);
    const yr = 2000 + Number(m[2]);
    return yr * 12 + mi;
  };
  return entries.sort((a, b) => monthIdx(b.quarter) - monthIdx(a.quarter));
}

// All market calls go through `callMarket`, which chooses the proxy base
// (VITE_MARKET_API_BASE) when set and falls back to the Supabase edge
// function otherwise. The edge function is deployed as `market-data`.
import { callMarket } from './marketClient';
async function invoke<T>(body: Record<string, unknown>): Promise<T | null> {
  return callMarket<T>(body);
}

export async function getStockQuote(symbol: string, exchange: NseExchange = 'NSE'): Promise<StockQuote | null> {
  const d = await invoke<{ quote: StockQuote }>({ action: 'quote', symbol, exchange });
  return d?.quote ?? null;
}

export async function getStockQuotes(symbols: string[], exchange: NseExchange = 'NSE'): Promise<Map<string, StockQuote>> {
  const out = new Map<string, StockQuote>();
  if (!symbols.length) return out;
  const d = await invoke<{ quotes: Record<string, StockQuote> }>({ action: 'quotes', symbols, exchange });
  if (!d) return out;
  for (const [k, v] of Object.entries(d.quotes ?? {})) out.set(k, v as StockQuote);
  return out;
}

export interface FnoResolveHint {
  symbol: string;
  kind: 'futures' | 'options';
  expiry: string; // yyyy-mm-dd
  strike?: number;
  side?: 'CE' | 'PE';
}

export async function getChartHistory(
  symbol: string,
  params: {
    intervalInMinutes: ChartInterval;
    startTimeInMillis: number;
    endTimeInMillis: number;
    exchange?: NseExchange | 'MCX';
    // Optional — server uses the upstream's own search to resolve the canonical
    // contract id when our constructed id returns 0 candles (handles
    // SENSEX weekly D-format, BANKEX, MCX, and any new contract shape).
    resolveHint?: FnoResolveHint;
  },
): Promise<ChartCandles | null> {
  return invoke<ChartCandles>({ action: 'chart', symbol, ...params });
}

export async function probeChartAuth(): Promise<ChartAuthProbeResult | null> {
  const d = await invoke<{ probe: ChartAuthProbeResult }>({ action: 'chart-auth-probe' });
  return d?.probe ?? null;
}

export async function getCompanyProfile(opts: { searchId?: string; ticker?: string }): Promise<CompanyProfile | null> {
  const d = await invoke<{ company: CompanyProfile }>({ action: 'company', ...opts });
  return d?.company ?? null;
}

export interface DepthLevel {
  price: number;
  quantity: number;
  orders?: number;
}

export interface MarketDepth {
  totalBuyQty: number;
  totalSellQty: number;
  /** Top bid levels (best price first). Empty while the market is closed. */
  bids: DepthLevel[];
  /** Top ask levels (best price first). Empty while the market is closed. */
  asks: DepthLevel[];
}

export async function getMarketDepth(symbol: string, exchange: NseExchange = 'NSE'): Promise<MarketDepth | null> {
  const d = await invoke<{ depth: MarketDepth }>({ action: 'depth', symbol, exchange });
  return d?.depth ?? null;
}

/** F&O 5-level depth for a single contract (option strike or future).
 *  `contractId` is Groww's instrument code: NIFTY26D2225700CE (option) or
 *  NIFTY26DECFUT (future). Same MarketDepth shape as cash so the renderer
 *  is shared. */
export type FnoDepthExchange = NseExchange | 'MCX';

export async function getFnoMarketDepth(contractId: string, exchange: FnoDepthExchange = 'NSE'): Promise<MarketDepth | null> {
  const d = await invoke<{ depth: MarketDepth }>({ action: 'depth-fno', contractId, exchange });
  return d?.depth ?? null;
}
