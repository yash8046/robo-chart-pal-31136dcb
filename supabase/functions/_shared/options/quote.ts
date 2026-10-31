// Server-side underlying quote for F&O practice pricing: live index + India VIX model IV.
// Shared by fno-paper (fills) and fno-ai-insight (chain summaries); per-instance cache.
import { fetchChart, fetchLivePrice } from '../market/yahoo.ts';
import { isFnoMarketOpen, istDate, listExpiries, type FnoInstrument } from './instruments.ts';
import type { MarketInputs } from './chain.ts';

export interface FnoServerQuote { symbol: string; spot: number; prevClose: number | null; iv: number; ivSource: 'india_vix' | 'fallback'; asOf: number; marketOpen: boolean; expiries: string[]; futuresExpiries: string[]; lotSize: number; strikeStep: number }

const QUOTE_TTL_MS = 10_000;
const quoteCache = new Map<string, { at: number; quote: FnoServerQuote }>();
const quoteInflight = new Map<string, Promise<FnoServerQuote>>();
let vixCache: { at: number; value: number | null } | null = null;

export async function indiaVix(): Promise<number | null> {
  if (vixCache && Date.now() - vixCache.at < 60_000) return vixCache.value;
  try {
    const v = (await fetchLivePrice('^INDIAVIX')).regularMarketPrice;
    vixCache = { at: Date.now(), value: v && v > 0 && v < 150 ? v : null };
  } catch { vixCache = { at: Date.now(), value: null }; }
  return vixCache.value;
}

export async function loadQuote(inst: FnoInstrument): Promise<FnoServerQuote> {
  const key = `${inst.symbol}:${inst.lotSize}:${inst.strikeStep}`;
  const hit = quoteCache.get(key);
  if (hit && Date.now() - hit.at < QUOTE_TTL_MS) return hit.quote;
  const pending = quoteInflight.get(key);
  if (pending) return pending;
  const job = (async () => {
    const [live, vix] = await Promise.all([fetchLivePrice(inst.underlyingYahoo), indiaVix()]);
    if (!(live.regularMarketPrice && live.regularMarketPrice > 0)) throw new Error('no_spot');
    const now = Date.now();
    const quote: FnoServerQuote = {
      symbol: inst.symbol, spot: live.regularMarketPrice, prevClose: live.previousClose,
      iv: vix ? (vix / 100) * inst.ivFactor : inst.fallbackIv, ivSource: vix ? 'india_vix' : 'fallback',
      asOf: typeof (live.raw as Record<string, unknown>)?.regularMarketTime === 'number' ? Number((live.raw as Record<string, unknown>).regularMarketTime) * 1000 : 0, marketOpen: isFnoMarketOpen(now),
      expiries: listExpiries(inst, now), futuresExpiries: listExpiries({ ...inst, expiry: { ...inst.expiry, weekly: false } }, now),
      lotSize: inst.lotSize, strikeStep: inst.strikeStep,
    };
    quoteCache.set(key, { at: now, quote });
    return quote;
  })().finally(() => quoteInflight.delete(key));
  quoteInflight.set(key, job);
  return job;
}

export const marketOf = (q: FnoServerQuote, nowMs = Date.now()): MarketInputs => ({ spot: q.spot, prevClose: q.prevClose, iv: q.iv, nowMs });

/** Official daily closes by IST date for the underlying (last ~3 months). */
export async function dailyCloses(inst: FnoInstrument): Promise<Map<string, number>> {
  const daily = new Map<string, number>();
  const chart = await fetchChart({ symbol: inst.underlyingYahoo, interval: '1d', range: '3mo', timeoutMs: 6000 });
  chart.timestamps.forEach((t, i) => { const c = chart.quote.close[i]; if (c && c > 0) daily.set(istDate(t * 1000), c); });
  return daily;
}
