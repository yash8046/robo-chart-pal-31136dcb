// Volume Profile — pure compute module.
//
// Approximates per-candle volume distribution from OHLCV using a triangular,
// close-weighted method (peak at C, linearly tapering to L and H). NOT
// tick-accurate — must be labelled "approximated from candle data" in the UI.
// See .lovable/plan.md §1, §4.1.

import { calcATR, type OHLCV } from './technicalIndicators';

// ─── Types ─────────────────────────────────────────────────────────────────

export type VolumeProfileType = 'visible' | 'session' | 'fixed' | 'auto_anchored';
export type Sensitivity = 'fine' | 'normal' | 'coarse';

export interface VolumeProfileConfig {
  id: string;
  type: VolumeProfileType;
  startTime?: number;
  endTime?: number;
  sessionRef?: 'today' | 'yesterday' | { offset: number };
  anchorRef?: { kind: 'swing_high' | 'swing_low' | 'trend_change' };
  sensitivity: Sensitivity;
  valueAreaPct: number;       // default 70
  showPoc: boolean;
  showVa: boolean;
  showHvnLvn: boolean;
  side: 'right' | 'left' | 'symmetric';
  widthPct: number;           // 8..50
  color?: string;
}

export interface VpBin {
  priceLow: number;
  priceHigh: number;
  priceMid: number;
  volume: number;
  inValueArea: boolean;
  isHvn: boolean;
  isLvn: boolean;
}

export interface VolumeProfileResult {
  bins: VpBin[];
  poc: number;
  vah: number;
  val: number;
  totalVolume: number;
  binWidth: number;
  numBins: number;
  rangeStart: number;
  rangeEnd: number;
  computedAt: number;
  approxNote: 'triangular_close_weighted_ohlcv';
}

export const DEFAULT_VP_CONFIG: Omit<VolumeProfileConfig, 'id' | 'type'> = {
  sensitivity: 'normal',
  valueAreaPct: 70,
  showPoc: true,
  showVa: true,
  showHvnLvn: false,
  side: 'right',
  widthPct: 28,
};

const SENSITIVITY_DIVISOR: Record<Sensitivity, number> = {
  fine: 20,
  normal: 10,
  coarse: 5,
};

const MAX_BINS = 240;

// ─── Helpers ───────────────────────────────────────────────────────────────

/**
 * Triangular close-weighted weight at price `p` inside [L, H], peak at C.
 * Returns a non-negative raw weight (normalized externally).
 */
function triangularWeight(p: number, low: number, high: number, close: number): number {
  if (high <= low) return 1;
  const eps = (high - low) * 1e-6;
  if (p <= close) {
    const denom = Math.max(close - low, eps);
    return Math.max(0, (p - low) / denom);
  }
  const denom = Math.max(high - close, eps);
  return Math.max(0, (high - p) / denom);
}

/**
 * Distribute a single candle's volume across the bin array using triangular
 * close-weighting. Mutates `binVolumes` in place. Bins are indexed from
 * priceMin; bin i covers [priceMin + i*w, priceMin + (i+1)*w).
 */
function distributeCandle(
  c: OHLCV,
  binVolumes: number[],
  priceMin: number,
  binWidth: number,
): void {
  if (!Number.isFinite(c.volume) || c.volume <= 0) return;
  const numBins = binVolumes.length;

  // Doji — all volume goes to the single bin containing close.
  if (c.high <= c.low) {
    const idx = Math.min(
      numBins - 1,
      Math.max(0, Math.floor((c.close - priceMin) / binWidth)),
    );
    binVolumes[idx] += c.volume;
    return;
  }

  const loIdx = Math.min(numBins - 1, Math.max(0, Math.floor((c.low - priceMin) / binWidth)));
  const hiIdx = Math.min(numBins - 1, Math.max(0, Math.floor((c.high - priceMin) / binWidth)));

  // Pass 1: compute raw weights for each overlapping bin.
  const range = c.high - c.low;
  const weights: number[] = new Array(hiIdx - loIdx + 1);
  let sumW = 0;
  for (let i = loIdx; i <= hiIdx; i++) {
    const binLo = priceMin + i * binWidth;
    const binHi = binLo + binWidth;
    const overlapLo = Math.max(binLo, c.low);
    const overlapHi = Math.min(binHi, c.high);
    const overlap = Math.max(0, overlapHi - overlapLo);
    if (overlap <= 0) {
      weights[i - loIdx] = 0;
      continue;
    }
    const mid = (overlapLo + overlapHi) / 2;
    const w = triangularWeight(mid, c.low, c.high, c.close) * (overlap / range);
    weights[i - loIdx] = w;
    sumW += w;
  }

  if (sumW <= 0) {
    // Fallback — distribute uniformly across overlap.
    const span = hiIdx - loIdx + 1;
    const each = c.volume / span;
    for (let i = loIdx; i <= hiIdx; i++) binVolumes[i] += each;
    return;
  }

  // Pass 2: normalize and add.
  for (let i = loIdx; i <= hiIdx; i++) {
    binVolumes[i] += c.volume * (weights[i - loIdx] / sumW);
  }
}

/**
 * ATR-relative bin width. Falls back to range/40 when ATR is unavailable
 * (insufficient candles). Caps total bin count at MAX_BINS by widening.
 */
export function computeBinWidth(
  candles: OHLCV[],
  sensitivity: Sensitivity,
  priceMin: number,
  priceMax: number,
): number {
  const divisor = SENSITIVITY_DIVISOR[sensitivity];
  let atr = 0;
  if (candles.length >= 14) {
    const arr = calcATR(candles, 14);
    for (let i = arr.length - 1; i >= 0; i--) {
      if (Number.isFinite(arr[i]) && arr[i] > 0) { atr = arr[i]; break; }
    }
  }
  const range = Math.max(priceMax - priceMin, Number.EPSILON);
  let bw = atr > 0 ? atr / divisor : range / 40;
  // Guard tiny/huge values.
  if (!Number.isFinite(bw) || bw <= 0) bw = range / 40;
  // Cap bin count.
  const numBins = Math.ceil(range / bw);
  if (numBins > MAX_BINS) bw = range / MAX_BINS;
  return bw;
}

/**
 * Compute POC/VAH/VAL using volume-weighted expansion from POC bin outward
 * until cumulative volume reaches `valueAreaPct` of total.
 */
function computeValueArea(
  binVolumes: number[],
  valueAreaPct: number,
): { pocIdx: number; loIdx: number; hiIdx: number } {
  const n = binVolumes.length;
  if (n === 0) return { pocIdx: -1, loIdx: -1, hiIdx: -1 };

  let pocIdx = 0;
  let pocVol = -Infinity;
  let total = 0;
  for (let i = 0; i < n; i++) {
    total += binVolumes[i];
    if (binVolumes[i] > pocVol) { pocVol = binVolumes[i]; pocIdx = i; }
  }

  if (total <= 0) return { pocIdx, loIdx: pocIdx, hiIdx: pocIdx };

  const target = total * (valueAreaPct / 100);
  let lo = pocIdx, hi = pocIdx;
  let acc = binVolumes[pocIdx];
  while (acc < target && (lo > 0 || hi < n - 1)) {
    const up = hi < n - 1 ? binVolumes[hi + 1] : -1;
    const down = lo > 0 ? binVolumes[lo - 1] : -1;
    if (up < 0 && down < 0) break;
    if (up >= down) { hi++; acc += up; }
    else { lo--; acc += down; }
  }
  return { pocIdx, loIdx: lo, hiIdx: hi };
}

/**
 * Tag HVN/LVN: a bin is HVN if its volume is a strict local max in a 5-bin
 * window AND > 1.5× window-median; LVN if local min AND < 0.5× window-median.
 * Bins within ±2 of POC are suppressed.
 */
function tagHvnLvn(bins: VpBin[], pocIdx: number): void {
  const n = bins.length;
  if (n < 5) return;
  const half = 2;
  for (let i = half; i < n - half; i++) {
    if (Math.abs(i - pocIdx) <= 2) continue;
    const window: number[] = [];
    for (let j = i - half; j <= i + half; j++) window.push(bins[j].volume);
    const sorted = [...window].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    const v = bins[i].volume;
    const isLocalMax = window.every(x => v >= x) && v > bins[i - 1].volume && v > bins[i + 1].volume;
    const isLocalMin = window.every(x => v <= x) && v < bins[i - 1].volume && v < bins[i + 1].volume;
    if (isLocalMax && v > 1.5 * median) bins[i].isHvn = true;
    else if (isLocalMin && median > 0 && v < 0.5 * median) bins[i].isLvn = true;
  }
}

// ─── Public API ────────────────────────────────────────────────────────────

/**
 * Compute a Volume Profile for the supplied candle subset.
 *
 * Caller is responsible for slicing `candles` to the desired range (visible,
 * session, fixed, anchored). This function operates on the full input array.
 */
export function calculateVolumeProfile(
  candles: OHLCV[],
  config: VolumeProfileConfig,
): VolumeProfileResult {
  const empty: VolumeProfileResult = {
    bins: [],
    poc: NaN, vah: NaN, val: NaN,
    totalVolume: 0,
    binWidth: 0, numBins: 0,
    rangeStart: 0, rangeEnd: 0,
    computedAt: Date.now(),
    approxNote: 'triangular_close_weighted_ohlcv',
  };

  if (!candles || candles.length === 0) return empty;

  let priceMin = Infinity, priceMax = -Infinity;
  for (const c of candles) {
    if (c.low < priceMin) priceMin = c.low;
    if (c.high > priceMax) priceMax = c.high;
  }
  if (!Number.isFinite(priceMin) || !Number.isFinite(priceMax) || priceMax <= priceMin) {
    return empty;
  }

  const binWidth = computeBinWidth(candles, config.sensitivity, priceMin, priceMax);
  const numBins = Math.max(1, Math.min(MAX_BINS, Math.ceil((priceMax - priceMin) / binWidth)));
  const binVolumes = new Array<number>(numBins).fill(0);

  for (const c of candles) {
    distributeCandle(c, binVolumes, priceMin, binWidth);
  }

  const { pocIdx, loIdx, hiIdx } = computeValueArea(binVolumes, config.valueAreaPct);

  const bins: VpBin[] = binVolumes.map((vol, i) => {
    const lo = priceMin + i * binWidth;
    const hi = lo + binWidth;
    return {
      priceLow: lo,
      priceHigh: hi,
      priceMid: (lo + hi) / 2,
      volume: vol,
      inValueArea: i >= loIdx && i <= hiIdx,
      isHvn: false,
      isLvn: false,
    };
  });

  if (config.showHvnLvn && pocIdx >= 0) tagHvnLvn(bins, pocIdx);

  const totalVolume = binVolumes.reduce((s, v) => s + v, 0);

  return {
    bins,
    poc: pocIdx >= 0 ? bins[pocIdx].priceMid : NaN,
    vah: hiIdx >= 0 ? bins[hiIdx].priceHigh : NaN,
    val: loIdx >= 0 ? bins[loIdx].priceLow : NaN,
    totalVolume,
    binWidth,
    numBins,
    rangeStart: Number((candles[0] as any).time) || 0,
    rangeEnd: Number((candles[candles.length - 1] as any).time) || 0,
    computedAt: Date.now(),
    approxNote: 'triangular_close_weighted_ohlcv',
  };
}

/**
 * Stable hash for memoization. Includes the candle window's identity (first
 * and last time, count) plus config fields that affect output.
 */
export function volumeProfileCacheKey(
  symbol: string,
  timeframe: string,
  candles: OHLCV[],
  config: VolumeProfileConfig,
): string {
  const first = candles[0]?.time ?? 0;
  const last = candles[candles.length - 1]?.time ?? 0;
  const cfg = `${config.type}|${config.sensitivity}|${config.valueAreaPct}|${config.showHvnLvn ? 1 : 0}`;
  return `${symbol}|${timeframe}|${first}|${last}|${candles.length}|${cfg}`;
}
