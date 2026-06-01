// Phase D: market-regime detection + higher-timeframe candle aggregation.
// Lives outside strategyEngine.ts so heavy logic stays composable & testable.
import { OHLCV, calcADX, calcBollingerBands } from './technicalIndicators';

export type Regime = 'trending' | 'ranging' | 'volatile';

/** Detect a single dominant regime for the entire candle window. We classify
 *  using the recent ADX(14) + BollingerBand-width (BBW) of the trailing 100
 *  bars (or all bars if fewer). Simple, deterministic, fast.
 *
 *  Heuristic:
 *    BBW percentile > 0.85  → 'volatile' (regardless of ADX)
 *    else ADX > 22         → 'trending'
 *    else                  → 'ranging'
 */
export function detectDominantRegime(candles: OHLCV[]): Regime {
  if (candles.length < 30) return 'ranging';
  const adx = calcADX(candles, 14);
  const closes = candles.map(c => c.close);
  const bb = calcBollingerBands(closes, 20, 2);
  const bw = bb.map(b => (b && b.middle > 0 ? (b.upper - b.lower) / b.middle : NaN));

  // Recent window for "now" reading.
  const tail = Math.min(50, candles.length);
  const adxRecent = adx.slice(-tail).filter(Number.isFinite);
  const bwAll = bw.filter(Number.isFinite);
  const bwRecent = bw.slice(-tail).filter(Number.isFinite);
  if (!adxRecent.length || !bwAll.length || !bwRecent.length) return 'ranging';

  const avgADX = adxRecent.reduce((a, b) => a + b, 0) / adxRecent.length;
  const avgBW = bwRecent.reduce((a, b) => a + b, 0) / bwRecent.length;
  // Percentile rank of current BBW within full history.
  const below = bwAll.filter(v => v <= avgBW).length;
  const bwPct = below / bwAll.length;

  if (bwPct > 0.85) return 'volatile';
  if (avgADX > 22) return 'trending';
  return 'ranging';
}

// ---------------- MTF candle aggregation ----------------

export interface TimeframeSpec {
  /** Stable ID used in RuleCondition.timeframe (e.g. '1h', '4h', '1d'). */
  id: string;
  /** Bar size in minutes. 1h = 60, 4h = 240, 1d = 1440. */
  minutes: number;
}

/** Aggregate base candles into a higher timeframe by bucketing on UTC time.
 *  Returns: htf candles + a per-base-index map → htf index containing that base bar.
 *  This is calendar-aware enough for crypto/24-7 markets; equities sessions
 *  will produce gaps that the strategy engine ignores (htf bar still exists). */
export function aggregateToTimeframe(
  base: OHLCV[],
  tfMinutes: number,
): { htf: OHLCV[]; baseToHtf: number[] } {
  const bucketSec = tfMinutes * 60;
  const htf: OHLCV[] = [];
  const baseToHtf: number[] = new Array(base.length).fill(-1);
  let currentBucket: number | null = null;
  let agg: OHLCV | null = null;
  let htfIdx = -1;

  for (let i = 0; i < base.length; i++) {
    const c = base[i];
    const bucket = Math.floor(c.time / bucketSec) * bucketSec;
    if (bucket !== currentBucket) {
      if (agg) htf.push(agg);
      currentBucket = bucket;
      agg = {
        time: bucket,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
        volume: c.volume ?? 0,
      };
      htfIdx++;
    } else if (agg) {
      if (c.high > agg.high) agg.high = c.high;
      if (c.low < agg.low) agg.low = c.low;
      agg.close = c.close;
      agg.volume = (agg.volume ?? 0) + (c.volume ?? 0);
    }
    baseToHtf[i] = htfIdx;
  }
  if (agg) htf.push(agg);
  return { htf, baseToHtf };
}

/** Infer the base candle interval in minutes from the median spacing. */
export function inferBaseMinutes(base: OHLCV[]): number {
  if (base.length < 3) return 1;
  const gaps: number[] = [];
  for (let i = 1; i < Math.min(50, base.length); i++) {
    const g = base[i].time - base[i - 1].time;
    if (g > 0) gaps.push(g);
  }
  if (!gaps.length) return 1;
  gaps.sort((a, b) => a - b);
  const median = gaps[Math.floor(gaps.length / 2)];
  return Math.max(1, Math.round(median / 60));
}
