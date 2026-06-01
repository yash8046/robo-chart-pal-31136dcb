// Strategy entry filters — gate signals on volume, time-of-day, and regime.
// Designed to be cheap (precomputed once per backtest) and self-contained.
import { OHLCV, calcSMA, calcADX, calcBollingerBands } from './technicalIndicators';

/** Wallclock window in IST (UTC+5:30). Bars whose IST hh:mm falls
 *  OUTSIDE every allowed window are blocked. Inclusive start, exclusive end. */
export interface TimeWindow {
  /** "HH:MM" 24h IST. */
  start: string;
  /** "HH:MM" 24h IST, exclusive. */
  end: string;
}

export interface StrategyFilters {
  /** Require bar volume >= multiple × 20-bar average volume. */
  volumeMultiple?: number;
  /** Only allow entries inside any of these IST windows (e.g. skip first
   *  15 min and last 30 min of NSE session). When empty/undefined, all bars pass. */
  allowedWindowsIST?: TimeWindow[];
  /** Block entries when ADX(14) falls below this threshold (weak trend). */
  minADX?: number;
  /** Block entries when ADX(14) exceeds this threshold (overheated / choppy spikes). */
  maxADX?: number;
  /** Block entries when Bollinger Bandwidth percentile (vs trailing 100-bar window)
   *  is below this 0-1 ratio. Catches dead-low-volatility regimes. */
  minBBWPercentile?: number;
  /** Block entries when BBW percentile is above this 0-1 ratio. Catches blow-off vol. */
  maxBBWPercentile?: number;
  /** Max concurrent positions. Engine is single-position today; reserved for
   *  future multi-symbol/multi-leg work. */
  maxOpenPositions?: number;
}

/** Precomputed per-bar series used by passesFilters(). Build once per backtest. */
export interface FilterContext {
  volAvg20: number[];
  adx14: number[];
  bbwPct: number[];   // 0..1 rolling percentile of bandwidth over trailing 100 bars
  istMinutes: number[]; // bar time → minutes since midnight IST
}

const IST_OFFSET_MIN = 5 * 60 + 30;

function parseHHMM(s: string): number {
  const [h, m] = s.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

export function buildFilterContext(candles: OHLCV[]): FilterContext {
  const closes = candles.map(c => c.close);
  const volumes = candles.map(c => c.volume ?? 0);
  const volAvg20 = calcSMA(volumes, 20);
  const adx14 = calcADX(candles, 14);
  const bb = calcBollingerBands(closes, 20, 2);
  const bandwidth = bb.map(b =>
    b && b.middle > 0 ? (b.upper - b.lower) / b.middle : NaN,
  );
  // Rolling percentile rank of bandwidth over trailing 100 bars.
  const window = 100;
  const bbwPct: number[] = new Array(candles.length).fill(NaN);
  for (let i = 0; i < candles.length; i++) {
    const v = bandwidth[i];
    if (!Number.isFinite(v)) continue;
    const start = Math.max(0, i - window + 1);
    let count = 0, below = 0;
    for (let j = start; j <= i; j++) {
      const x = bandwidth[j];
      if (!Number.isFinite(x)) continue;
      count++;
      if (x <= v) below++;
    }
    bbwPct[i] = count > 0 ? below / count : NaN;
  }
  const istMinutes = candles.map(c => {
    // c.time is seconds since epoch (UTC). Convert to IST minutes-of-day.
    const utcMin = Math.floor(c.time / 60);
    const istMin = utcMin + IST_OFFSET_MIN;
    return ((istMin % 1440) + 1440) % 1440;
  });
  return { volAvg20, adx14, bbwPct, istMinutes };
}

export function passesFilters(
  i: number,
  candles: OHLCV[],
  filters: StrategyFilters | undefined,
  ctx: FilterContext,
): boolean {
  if (!filters) return true;

  // Volume gate.
  if (filters.volumeMultiple && filters.volumeMultiple > 0) {
    const avg = ctx.volAvg20[i];
    const v = candles[i].volume ?? 0;
    if (!Number.isFinite(avg) || avg <= 0 || v < avg * filters.volumeMultiple) {
      return false;
    }
  }

  // Time-of-day windows (IST).
  if (filters.allowedWindowsIST && filters.allowedWindowsIST.length > 0) {
    const mins = ctx.istMinutes[i];
    const inAny = filters.allowedWindowsIST.some(w => {
      const s = parseHHMM(w.start);
      const e = parseHHMM(w.end);
      return s <= e ? mins >= s && mins < e : mins >= s || mins < e;
    });
    if (!inAny) return false;
  }

  // ADX regime gate.
  const adx = ctx.adx14[i];
  if (filters.minADX !== undefined && (!Number.isFinite(adx) || adx < filters.minADX)) {
    return false;
  }
  if (filters.maxADX !== undefined && Number.isFinite(adx) && adx > filters.maxADX) {
    return false;
  }

  // BBW percentile regime gate.
  const pct = ctx.bbwPct[i];
  if (filters.minBBWPercentile !== undefined && (!Number.isFinite(pct) || pct < filters.minBBWPercentile)) {
    return false;
  }
  if (filters.maxBBWPercentile !== undefined && Number.isFinite(pct) && pct > filters.maxBBWPercentile) {
    return false;
  }

  return true;
}

/** Convenience presets. */
export const FILTER_PRESETS = {
  /** NSE: skip first 15 min (9:15-9:30) and last 30 min (15:00-15:30). */
  nseAvoidOpenClose: {
    allowedWindowsIST: [{ start: '09:30', end: '15:00' }],
  } as StrategyFilters,
  /** Require >1.5× 20-bar avg volume. */
  highVolume: { volumeMultiple: 1.5 } as StrategyFilters,
  /** Trending regime only. */
  trendingOnly: { minADX: 20 } as StrategyFilters,
  /** Range regime only. */
  rangeOnly: { maxADX: 20 } as StrategyFilters,
};
