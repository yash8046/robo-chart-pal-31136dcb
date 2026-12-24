type DailyCandle = { time: number; close: number };
type DailyQuote = { regularMarketPrice?: number; regularMarketTime?: number; candles: DailyCandle[] };

const day = (seconds: number) => new Date(seconds * 1000).toISOString().slice(0, 10);

/**
 * Latest price and its move from the previous session's close, from a daily-candle
 * response (oldest first). The daily series can lag the live quote by a session or
 * repeat the current day, so the previous close is the last candle of an earlier day.
 */
export function daySnapshot(quote: DailyQuote): { price: number | null; changePct: number | null } {
  const last = quote.candles[quote.candles.length - 1];
  const live = quote.regularMarketPrice && quote.regularMarketTime
    ? { close: quote.regularMarketPrice, time: quote.regularMarketTime } : null;
  const current = live ?? last;
  if (!current) return { price: null, changePct: null };
  let i = quote.candles.length - 1;
  while (i >= 0 && day(quote.candles[i].time) >= day(current.time)) i--;
  const previous = quote.candles[i]?.close;
  return { price: current.close, changePct: previous > 0 ? ((current.close - previous) / previous) * 100 : null };
}
