// Client wrapper for the market-data edge function. Invocations now go
// through `./marketClient`, which transparently routes to the Cloudflare
// Worker proxy when VITE_MARKET_API_BASE is set.

export type GrowwExchange = 'NSE' | 'BSE';
export type GrowwInterval = 1 | 5 | 15 | 30 | 60 | 1440;

export interface GrowwStockQuote {
  symbol: string;
  exchange: GrowwExchange;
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

export interface GrowwCandles {
  candles: Array<[number, number, number, number, number, number | null]>;
  startTimeEpochInMillis?: number;
  changeValue?: number | null;
  changePerc?: number | null;
  closingPrice?: number | null;
  /** Which backend path served this response. 'groww-auth' = signed-in cookie
   *  on the Supabase project (matches a Groww tab); 'groww-anon' = anon Groww
   *  endpoint (NSE/BSE cash only — MCX returns empty here). */
  source?: 'groww-auth' | 'groww-anon';
  via?: 'cookie' | 'bearer' | 'api-key' | 'none';
}

export interface GrowwChartAuthProbe {
  hasCredential: boolean;
  via: 'cookie' | 'bearer' | 'api-key' | 'none';
  note: string;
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

export interface GrowwCompany {
  header: GrowwCompanyHeader;
  raw: Record<string, unknown>;
}

// Parsed view over the raw company payload — the shapes Groww's web returns.
export interface GrowwCompanyDetails {
  fullName: string | null;
  parentCompany: string | null;
  headquarters: string | null;
  websiteUrl: string | null;
  ceo: string | null;
  managingDirector: string | null;
  foundedYear: number | null;
  businessSummary: string | null;
}

export interface GrowwFundamentalRow { name: string; shortName: string; value: string }

export interface GrowwPriceData { yearHighPrice: number | null; yearLowPrice: number | null }

export interface GrowwShareholdingQuarter {
  quarter: string;           // e.g. "Sep '26"
  promoters: number;         // percentages, 0..100
  fii: number;
  dii: number;
  publicHolders: number;     // "public" is reserved in TS, so publicHolders
  others: number;
}

export function parseGrowwDetails(raw: Record<string, unknown>): GrowwCompanyDetails {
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

export function parseGrowwFundamentals(raw: Record<string, unknown>): GrowwFundamentalRow[] {
  const arr = Array.isArray(raw.fundamentals) ? (raw.fundamentals as Array<Record<string, unknown>>) : [];
  const out: GrowwFundamentalRow[] = [];
  for (const row of arr) {
    const name = typeof row.name === 'string' ? row.name : '';
    const shortName = typeof row.shortName === 'string' ? row.shortName : name;
    const value = typeof row.value === 'string' ? row.value : '';
    if (name && value) out.push({ name, shortName, value });
  }
  return out;
}

export function parseGrowwPriceData(raw: Record<string, unknown>, exchange: GrowwExchange = 'NSE'): GrowwPriceData {
  const pd = (raw.priceData ?? {}) as Record<string, Record<string, unknown>> | undefined;
  const bucket = pd?.[exchange.toLowerCase()] ?? pd?.nse ?? pd?.bse ?? {};
  const n = (v: unknown): number | null => {
    const x = Number(v); return Number.isFinite(x) && x > 0 ? x : null;
  };
  return { yearHighPrice: n(bucket.yearHighPrice), yearLowPrice: n(bucket.yearLowPrice) };
}

// shareholdingPatternV2.data is an object keyed by quarter → { promoters, fii, dii, others, public }.
// Returns quarters newest-first with numeric percentages (0..100).
export function parseGrowwShareholding(raw: Record<string, unknown>): GrowwShareholdingQuarter[] {
  const v2 = (raw.shareholdingPatternV2 ?? {}) as Record<string, unknown>;
  const data = (v2.data ?? {}) as Record<string, unknown>;
  const n = (x: unknown): number => {
    const v = Number(x); return Number.isFinite(v) ? v : 0;
  };
  const entries: GrowwShareholdingQuarter[] = [];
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
  // Groww returns quarters in reverse-chronological order already, but be defensive:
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

export async function getGrowwQuote(symbol: string, exchange: GrowwExchange = 'NSE'): Promise<GrowwStockQuote | null> {
  const d = await invoke<{ quote: GrowwStockQuote }>({ action: 'quote', symbol, exchange });
  return d?.quote ?? null;
}

export async function getGrowwQuotes(symbols: string[], exchange: GrowwExchange = 'NSE'): Promise<Map<string, GrowwStockQuote>> {
  const out = new Map<string, GrowwStockQuote>();
  if (!symbols.length) return out;
  const d = await invoke<{ quotes: Record<string, GrowwStockQuote> }>({ action: 'quotes', symbols, exchange });
  if (!d) return out;
  for (const [k, v] of Object.entries(d.quotes ?? {})) out.set(k, v as GrowwStockQuote);
  return out;
}

export interface FnoResolveHint {
  symbol: string;
  kind: 'futures' | 'options';
  expiry: string; // yyyy-mm-dd
  strike?: number;
  side?: 'CE' | 'PE';
}

export async function getGrowwChart(
  symbol: string,
  params: {
    intervalInMinutes: GrowwInterval;
    startTimeInMillis: number;
    endTimeInMillis: number;
    exchange?: GrowwExchange | 'MCX';
    // Optional — server uses Groww's own search to resolve the canonical
    // contract id when our constructed id returns 0 candles (handles
    // SENSEX weekly D-format, BANKEX, MCX, and any new contract shape).
    resolveHint?: FnoResolveHint;
  },
): Promise<GrowwCandles | null> {
  return invoke<GrowwCandles>({ action: 'chart', symbol, ...params });
}

export async function probeGrowwChartAuth(): Promise<GrowwChartAuthProbe | null> {
  const d = await invoke<{ probe: GrowwChartAuthProbe }>({ action: 'chart-auth-probe' });
  return d?.probe ?? null;
}

export async function getGrowwCompany(opts: { searchId?: string; ticker?: string }): Promise<GrowwCompany | null> {
  const d = await invoke<{ company: GrowwCompany }>({ action: 'company', ...opts });
  return d?.company ?? null;
}

export interface GrowwMarketDepth {
  totalBuyQty: number;
  totalSellQty: number;
}

export async function getGrowwDepth(symbol: string, exchange: GrowwExchange = 'NSE'): Promise<GrowwMarketDepth | null> {
  const d = await invoke<{ depth: GrowwMarketDepth }>({ action: 'depth', symbol, exchange });
  return d?.depth ?? null;
}
