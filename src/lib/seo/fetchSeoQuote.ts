// Fetches a Yahoo Finance quote + candles for SEO pages via the existing
// yahoo-finance edge function. Returns null on failure so pages degrade
// gracefully to a "data unavailable" state (which is then flagged noindex).

import { supabase } from "@/integrations/supabase/client";

export interface SeoQuote {
  symbol: string;
  currency: string;
  exchangeName: string;
  price: number;
  previousClose: number;
  changePct: number;
  regularMarketTime?: number;
  candles?: { time: number; open: number; high: number; low: number; close: number; volume: number }[];
  dayHigh?: number;
  dayLow?: number;
  weekHigh52?: number;
  weekLow52?: number;
  marketCap?: number;
  peRatio?: number;
  dividendYield?: number;
  volume?: number;
}

export async function fetchSeoQuote(symbol: string): Promise<SeoQuote | null> {
  // Indian symbols carry ".NS"; anything else is a US listing. Without an
  // explicit region the function would append ".NS" to US tickers.
  const region = symbol.endsWith(".NS") || symbol.endsWith(".BO") ? "IN" : "US";
  try {
    const { data, error } = await supabase.functions.invoke("yahoo-finance", {
      body: { symbol, region, interval: "1d", range: "1y", skipCache: false },
    });
    if (error || !data || !data.regularMarketPrice) return null;
    const changePct =
      data.previousClose && data.previousClose > 0
        ? ((data.regularMarketPrice - data.previousClose) / data.previousClose) * 100
        : 0;
    const candles: SeoQuote["candles"] = data.candles ?? [];
    const last30 = candles.slice(-252); // ~1y
    const highs = last30.map((c) => c.high).filter((n) => Number.isFinite(n));
    const lows = last30.map((c) => c.low).filter((n) => Number.isFinite(n));
    const lastBar = candles[candles.length - 1];
    return {
      symbol,
      currency: data.currency ?? "USD",
      exchangeName: data.exchangeName ?? "",
      price: data.regularMarketPrice,
      previousClose: data.previousClose,
      changePct,
      regularMarketTime: data.regularMarketTime,
      candles,
      dayHigh: lastBar?.high,
      dayLow: lastBar?.low,
      weekHigh52: highs.length ? Math.max(...highs) : undefined,
      weekLow52: lows.length ? Math.min(...lows) : undefined,
      marketCap: data.marketCap,
      peRatio: data.trailingPE,
      dividendYield: data.dividendYield,
      volume: lastBar?.volume,
    };
  } catch {
    return null;
  }
}
