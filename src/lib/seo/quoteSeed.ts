// Last-available closing quotes baked into prerendered stock pages at build
// time (scripts/prerender-seo.ts). Crawlers therefore see a real price in the
// initial HTML; the browser still fetches the live quote and replaces it.
// Values come only from the market-data function — nothing is invented.

import type { SeoQuote } from "./fetchSeoQuote";

export type SeedQuote = Omit<SeoQuote, "candles"> & { asOf?: number };

export function getSeedQuote(symbol: string | undefined): SeedQuote | null {
  if (!symbol) return null;
  const g = globalThis as { __SEO_QUOTE_SEED__?: Record<string, SeedQuote> };
  return g.__SEO_QUOTE_SEED__?.[symbol] ?? null;
}

/**
 * Build a seed from a raw market-data response using the daily candles only:
 * price = last daily close, change = vs the previous daily close.
 */
export function seedFromRaw(symbol: string, data: any): SeedQuote | null {
  const candles: { time: number; high: number; low: number; close: number; volume: number }[] =
    Array.isArray(data?.candles) ? data.candles.filter((c: any) => Number.isFinite(c?.close) && c.close > 0) : [];
  if (candles.length < 2) return null;
  const last = candles[candles.length - 1];
  const prev = candles[candles.length - 2];
  const yr = candles.slice(-252);
  return {
    symbol,
    currency: data.currency ?? "USD",
    exchangeName: data.exchangeName ?? "",
    price: last.close,
    previousClose: prev.close,
    changePct: ((last.close - prev.close) / prev.close) * 100,
    regularMarketTime: data.regularMarketTime,
    asOf: last.time,
    dayHigh: last.high,
    dayLow: last.low,
    weekHigh52: Math.max(...yr.map((c) => c.high).filter(Number.isFinite)),
    weekLow52: Math.min(...yr.map((c) => c.low).filter(Number.isFinite)),
    volume: last.volume,
    marketCap: data.marketCap,
    peRatio: data.trailingPE,
    dividendYield: data.dividendYield,
  };
}
