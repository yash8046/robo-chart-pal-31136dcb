// Client wrapper for the `groww-stocks` edge function. Routes through the F&O
// Supabase (user's own project) when VITE_FNO_SUPABASE_URL is set, so stock
// data and F&O data come from the same Groww-fronted backend.
import { fnoSupabase } from '@/integrations/supabase/fnoClient';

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

async function invoke<T>(body: Record<string, unknown>): Promise<T | null> {
  const { data, error } = await fnoSupabase.functions.invoke('groww-stocks', { body });
  if (error) {
    console.warn('[growwStocks] invoke failed', error.message);
    return null;
  }
  const d = data as { status?: string } & Record<string, unknown>;
  if (d?.status && d.status !== 'available') return null;
  return data as T;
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

export async function getGrowwChart(symbol: string, params: { intervalInMinutes: GrowwInterval; startTimeInMillis: number; endTimeInMillis: number; exchange?: GrowwExchange }): Promise<GrowwCandles | null> {
  return invoke<GrowwCandles>({ action: 'chart', symbol, ...params });
}

export async function getGrowwCompany(opts: { searchId?: string; ticker?: string }): Promise<GrowwCompany | null> {
  const d = await invoke<{ company: GrowwCompany }>({ action: 'company', ...opts });
  return d?.company ?? null;
}
