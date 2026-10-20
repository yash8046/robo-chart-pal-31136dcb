export interface OHLCVCandle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export function intradaySeconds(timeframe: string): number | null {
  const match = /^(\d+)(m|h|H)$/.exec(timeframe);
  return match ? Number(match[1]) * (match[2] === 'm' ? 60 : 3600) : null;
}

/** Preserve OHLCV and exchange-session boundaries, never fabricate finer bars. */
export function aggregateCandles<T extends OHLCVCandle>(candles: T[], seconds: number, sessionAligned = false): T[] {
  const buckets = new Map<number, T>();
  let anchor = 0;
  let previous = 0;
  for (const candle of [...candles].sort((a, b) => a.time - b.time)) {
    if (sessionAligned && (!previous || candle.time - previous > 3600)) anchor = candle.time;
    const time = anchor + Math.floor((candle.time - anchor) / seconds) * seconds;
    const existing = buckets.get(time);
    buckets.set(time, existing ? {
      ...existing, high: Math.max(existing.high, candle.high), low: Math.min(existing.low, candle.low),
      close: candle.close, volume: existing.volume + candle.volume,
    } : { ...candle, time });
    previous = candle.time;
  }
  return [...buckets.values()];
}

export function cryptoSourceInterval(interval: string): string {
  return interval === '45m' ? '15m' : interval === '3h' ? '1h' : interval;
}

/** Intraday labels describe candle duration: change is measured from that candle's open. */
export function detailChangeReference(candles: OHLCVCandle[], timeframe: string, dailyClose?: number, crypto = false): number | null {
  if (!candles.length) return null;
  if (intradaySeconds(timeframe) || (crypto && (/^(1|3)[dw]$/.test(timeframe) || timeframe === '1M'))) {
    return candles[candles.length - 1].open || null;
  }
  if (timeframe === '1D' && dailyClose && dailyClose > 0) return dailyClose;
  return candles[0].open || null;
}