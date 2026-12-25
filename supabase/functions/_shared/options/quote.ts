// Server-side underlying quote for F&O practice pricing: live index + India VIX model IV.
// Contract prices come from the exchange feed (exchangeQuote.ts); orders use `marketLoader`.
// Shared by fno-paper (fills) and fno-ai-insight (chain summaries); per-instance cache.
import { fetchChart, fetchLivePrice } from '../market/yahoo.ts';
import { adminClient } from '../edgeGuard.ts';
import { findInstrument, instrumentForExpiry, isMarketOpenFor, istDate, listExpiries, type FnoInstrument } from './instruments.ts';
import type { ListedContracts, MarketInputs } from './chain.ts';
import { exchangeSettlementClose, loadExchangeQuote, withExchangePrices } from './exchangeQuote.ts';
import type { CloseLookup } from './settlement.ts';
import { realizedVolatility, stockTicks } from './volatility.ts';
import { fetchIndexQuote } from '../stocksData/stocks.ts';

export interface FnoServerQuote { symbol: string; spot: number; prevClose: number | null; iv: number; ivSource: 'india_vix' | 'fallback' | 'historical_realized'; ivAsOf?: string; optionTick?: number; futureTick?: number; asOf: number; pricedAt?: number; marketOpen: boolean; expiries: string[]; futuresExpiries: string[]; lotSize: number; strikeStep: number; lotSizesByExpiry?: Record<string, number>; listed?: ListedContracts }

const QUOTE_TTL_MS = 10_000;
const quoteCache = new Map<string, { at: number; quote: FnoServerQuote }>();
const quoteInflight = new Map<string, Promise<FnoServerQuote>>();
let vixCache: { at: number; value: number | null } | null = null;
const volatilityCache = new Map<string, { at: number; iv: number; asOf: string; optionTick: number; futureTick: number }>();
const volatilityInflight = new Map<string, Promise<{ iv: number; asOf: string; optionTick: number; futureTick: number }>>();

export async function stockVolatility(inst: FnoInstrument): Promise<{ iv: number; asOf: string; optionTick: number; futureTick: number }> {
  const key = `${inst.underlyingYahoo}:${istDate(Date.now()).slice(0,7)}`;
  const cached = volatilityCache.get(key);
  if (cached && Date.now() - cached.at < 6 * 3600_000) return cached;
  const pending = volatilityInflight.get(key);
  if (pending) return pending;
  const job = (async () => {
    const dbKey = `fno-stock-volatility:${key}`;
    const admin = adminClient();
    const { data: stored } = await admin.from('stock_quotes_cache').select('payload,expires_at').eq('cache_key', dbKey).maybeSingle();
    const payload = stored?.payload;
    if (stored && Date.parse(stored.expires_at) > Date.now() && payload && typeof payload.iv === 'number' && payload.iv > 0 && typeof payload.asOf === 'string' && typeof payload.optionTick === 'number' && typeof payload.futureTick === 'number') {
      volatilityCache.set(key, { ...payload, at: Date.now() });
      return payload;
    }
    const today = istDate(Date.now());
    const history = [...(await dailyCloses(inst)).entries()].filter(([date]) => date < today).sort(([a], [b]) => a.localeCompare(b));
    const last = history.at(-1);
    const iv = realizedVolatility(history.map(([, close]) => close));
    if (!last || iv === null || Date.now() - Date.parse(`${last[0]}T15:30:00+05:30`) > 10 * 86400_000) throw new Error('stock_volatility_unavailable');
    const monthEnd = history.filter(([date]) => date.slice(0,7) < today.slice(0,7)).at(-1);
    if (!monthEnd) throw new Error('stock_tick_history_unavailable');
    const result = { at: Date.now(), iv, asOf: last[0], ...stockTicks(monthEnd[1]) };
    if (volatilityCache.size >= 300) volatilityCache.delete(volatilityCache.keys().next().value ?? '');
    volatilityCache.set(key, result);
    await admin.from('stock_quotes_cache').upsert({ cache_key: dbKey, payload: result, expires_at: new Date(Date.now() + 6 * 3600_000).toISOString() }, { onConflict: 'cache_key' });
    return result;
  })().finally(() => volatilityInflight.delete(key));
  volatilityInflight.set(key, job);
  return job;
}

export async function indiaVix(): Promise<number | null> {
  if (vixCache && Date.now() - vixCache.at < 60_000) return vixCache.value;
  try {
    const v = (await fetchLivePrice('^INDIAVIX')).regularMarketPrice;
    vixCache = { at: Date.now(), value: v && v > 0 && v < 150 ? v : null };
  } catch { vixCache = { at: Date.now(), value: null }; }
  return vixCache.value;
}

/** Yahoo's index chart can skip a session, which leaves its previous close days old and flips the
 *  sign of the day's change. The exchange feed's own previous close wins when it answers. */
async function indexPrevClose(inst: FnoInstrument): Promise<number | null> {
  try {
    const { close } = await fetchIndexQuote(inst.symbol, inst.exchange === 'BSE' ? 'BSE' : 'NSE');
    return close !== null && close > 0 ? close : null;
  } catch { return null; }
}

export async function loadQuote(inst: FnoInstrument): Promise<FnoServerQuote> {
  const key = `${inst.symbol}:${inst.lotSize}:${inst.strikeStep}:${inst.ivFactor}:${inst.fallbackIv}:${JSON.stringify(inst.contractMonths)}`;
  const hit = quoteCache.get(key);
  if (hit && Date.now() - hit.at < QUOTE_TTL_MS) return hit.quote;
  const pending = quoteInflight.get(key);
  if (pending) return pending;
  const job = (async () => {
    if (inst.exchange === 'MCX') {
      const quote = await loadExchangeQuote(inst);
      quoteCache.set(key, { at: Date.now(), quote });
      return quote;
    }
    const [live, vix, historical, officialClose] = await Promise.all([fetchLivePrice(inst.underlyingYahoo), inst.kind === 'index' ? indiaVix() : null, inst.kind === 'stock' ? stockVolatility(inst) : null, inst.kind === 'index' ? indexPrevClose(inst) : null]);
    if (!(live.regularMarketPrice && live.regularMarketPrice > 0)) throw new Error('no_spot');
    const now = Date.now();
    const quote: FnoServerQuote = {
      symbol: inst.symbol, spot: live.regularMarketPrice, prevClose: officialClose ?? live.previousClose, pricedAt: now,
      iv: historical ? historical.iv : vix ? (vix / 100) * inst.ivFactor : inst.fallbackIv, ivSource: historical ? 'historical_realized' : vix ? 'india_vix' : 'fallback',
      ...(historical ? { ivAsOf: historical.asOf, optionTick: historical.optionTick, futureTick: historical.futureTick } : {}),
      asOf: typeof (live.raw as Record<string, unknown>)?.regularMarketTime === 'number' ? Number((live.raw as Record<string, unknown>).regularMarketTime) * 1000 : 0, marketOpen: isMarketOpenFor(inst, now),
      expiries: listExpiries(inst, now), futuresExpiries: listExpiries({ ...inst, expiry: { ...inst.expiry, weekly: false } }, now),
      lotSize: inst.lotSize, strikeStep: inst.strikeStep,
      lotSizesByExpiry: Object.fromEntries(listExpiries(inst, now).map(expiry => [expiry, instrumentForExpiry(inst, expiry).lotSize])),
    };
    if (quoteCache.size >= 300) quoteCache.delete(quoteCache.keys().next().value ?? '');
    quoteCache.set(key, { at: now, quote });
    return quote;
  })().finally(() => quoteInflight.delete(key));
  quoteInflight.set(key, job);
  return job;
}

export const marketOf = (q: FnoServerQuote, nowMs = Date.now()): MarketInputs => ({ spot: q.spot, prevClose: q.prevClose, iv: q.iv, nowMs, optionTick: q.optionTick, futureTick: q.futureTick, listed: q.listed });

type ContractMonth = { instrument: string; expiry: string; kind: 'option' | 'future' };
/** Quotes with exchange prices for one request or one job run. Every contract month is fetched once. */
export function marketLoader(load: (inst: FnoInstrument) => Promise<FnoServerQuote> = loadQuote, price = withExchangePrices) {
  const quotes = new Map<string, FnoServerQuote | null>();
  const loaded = new Set<string>();
  return {
    /** Fetches what these contracts need and is not there yet. */
    async need(contracts: ContractMonth[]): Promise<void> {
      await Promise.all([...new Set(contracts.map(c => c.instrument))].map(async symbol => {
        const inst = findInstrument(symbol);
        if (!inst) return;
        if (!quotes.has(symbol)) quotes.set(symbol, await load(inst).catch(() => null));
        const missing = contracts.filter(c => c.instrument === symbol && !loaded.has(`${symbol}:${c.kind === 'future' ? 'FUT' : c.expiry}`));
        const quote = quotes.get(symbol);
        if (!quote || !missing.length) return;
        for (const c of missing) loaded.add(`${symbol}:${c.kind === 'future' ? 'FUT' : c.expiry}`);
        quotes.set(symbol, await price(quote, inst, missing));
      }));
    },
    quote: (symbol: string) => quotes.get(symbol) ?? null,
    counts: () => ({ symbols: quotes.size, unavailable: [...quotes.values()].filter(q => q === null).length }),
  };
}

/** Official daily closes by IST date for the underlying (last ~3 months). */
export async function dailyCloses(inst: FnoInstrument): Promise<Map<string, number>> {
  const daily = new Map<string, number>();
  const chart = await fetchChart({ symbol: inst.underlyingYahoo, interval: '1d', range: '3mo', timeoutMs: 6000 });
  chart.timestamps.forEach((t, i) => { const c = chart.quote.close[i]; if (c && c > 0) daily.set(istDate(t * 1000), c); });
  return daily;
}

/** Settlement closes for one run, shared by the scheduled job and fno-paper's on-load fallback. */
export function settlementCloses(): CloseLookup {
  const closes = new Map<string, Promise<Map<string, number> | null>>();
  return async (inst, ymd, position) => {
    if (inst.exchange === 'MCX') return exchangeSettlementClose(inst, ymd, position).catch(() => null);
    if (!closes.has(inst.symbol)) closes.set(inst.symbol, dailyCloses(inst).catch(() => null));
    return (await closes.get(inst.symbol))?.get(ymd) ?? null;
  };
}
