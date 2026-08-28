// =============================================================================
// Institutional-Grade Deterministic Confidence Engine — v2 (Emergency Recalibration)
// =============================================================================
// Same inputs always yield same outputs. The LLM never produces numbers.
// v2 changes (vs v1):
//   • Weights rebalanced: trend 30 / momentum 20 / volume 15 / structure 15 /
//     MTF 10 / sentiment 5 / context 5.  Sentiment can no longer dominate.
//   • Base calibration curve is significantly more conservative.
//   • Hard cap: confidence is clamped to 95 (100% is impossible).
//   • Upper-range compression curve squashes inflated scores.
//   • Multi-timeframe alignment uses diminishing returns (1.0, 0.8, 0.6, 0.4…).
//   • Sentiment contribution clamped to ±10 confidence points.
//   • Uncertainty penalties: low ADX, neutral RSI, low volume, conflicting TFs,
//     high volatility w/o trend, sideways structure.
// =============================================================================

import {
  type OHLCV,
  calcSMA, calcEMA, calcRSI, calcMACD, calcBollingerBands,
  calcADX, calcDMI,
} from '@/lib/technicalIndicators';
import {
  type AnalysisOutput, type FactorScores, type FactorWeights, type Bias, type MarketStatus,
  type EngineDiagnostics, type ConfidenceLevel, type RiskLevel, type DirectionLabel,
  type ClassifiedFactors, type ClassifiedFactor, type DataQuality, type DataQualityGate,
  type InvalidationBlock, type MtfRow, type KeyFactorPair,
  DEFAULT_WEIGHTS, TIMEFRAME_WEIGHTS, DIRECTIONAL_WEIGHTS, selectWeights,
} from './types';
import {
  computeAdaptiveWeights,
  computeAdaptiveConfidence,
  filterTimeframesByConviction,
  type AdaptiveFactorKey,
} from './marketRegimeClassifier';


// ---------- small utils ----------
const clamp = (v: number, lo = -100, hi = 100) => Math.max(lo, Math.min(hi, v));
const last = <T,>(a: T[]): T | undefined => a[a.length - 1];
const lastValid = (a: number[]): number => {
  for (let i = a.length - 1; i >= 0; i--) if (!isNaN(a[i])) return a[i];
  return NaN;
};

function sha256Sync(str: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

// ---------- Trend Engine ----------
// Correlation-aware: SMA/EMA above-price signals are highly redundant, so we
// average them into a single "MA stack" sub-signal instead of letting each
// add full weight (prevents inflation when price > every MA simultaneously).
function trendScore(candles: OHLCV[]): number {
  if (candles.length < 50) return 0;
  const closes = candles.map(c => c.close);
  const price = closes[closes.length - 1];

  const sma20 = lastValid(calcSMA(closes, 20));
  const sma50 = lastValid(calcSMA(closes, 50));
  const sma100 = closes.length >= 100 ? lastValid(calcSMA(closes, 100)) : NaN;
  const sma200 = closes.length >= 200 ? lastValid(calcSMA(closes, 200)) : NaN;
  const ema20 = lastValid(calcEMA(closes, 20));
  const ema50 = lastValid(calcEMA(closes, 50));

  // 1) Price-vs-MA stack: collapse to a single signed ratio (correlation-collapsed)
  const stackChecks: boolean[] = [];
  if (!isNaN(sma20))  stackChecks.push(price > sma20);
  if (!isNaN(sma50))  stackChecks.push(price > sma50);
  if (!isNaN(sma100)) stackChecks.push(price > sma100);
  if (!isNaN(sma200)) stackChecks.push(price > sma200);
  if (!isNaN(ema20))  stackChecks.push(price > ema20);
  if (!isNaN(ema50))  stackChecks.push(price > ema50);
  const stackUp = stackChecks.filter(Boolean).length;
  const stackTotal = stackChecks.length || 1;
  const stackSignal = ((stackUp / stackTotal) * 2 - 1) * 100; // -100..+100

  // 2) MA-cross structure (independent, lower weight)
  let crossSignal = 0, crossW = 0;
  if (!isNaN(sma20) && !isNaN(sma50)) { crossSignal += sma20 > sma50 ? 1 : -1; crossW++; }
  if (!isNaN(sma50) && !isNaN(sma200)) { crossSignal += sma50 > sma200 ? 1 : -1; crossW++; }
  const crossScore = crossW ? (crossSignal / crossW) * 100 : 0;

  // 3) Slope of EMA50 (how steep is the trend) — magnitude-aware
  let slopeScore = 0;
  if (!isNaN(ema50) && closes.length >= 60) {
    const ema50Arr = calcEMA(closes, 50);
    const past = ema50Arr[ema50Arr.length - 11];
    if (!isNaN(past) && past > 0) {
      const pctChange = ((ema50 - past) / past) * 100;
      slopeScore = clamp(pctChange * 8); // 1.25% slope over 10 bars → ~10 score
    }
  }

  // Weighted blend — stack carries the most weight but cannot pin to ±100 alone.
  const composite = stackSignal * 0.55 + crossScore * 0.25 + slopeScore * 0.20;
  return clamp(composite);
}

// ---------- Momentum Engine ----------
// RSI, MACD, and histogram are correlated. Collapse to a single composite.
function momentumScore(candles: OHLCV[]): number {
  if (candles.length < 30) return 0;
  const closes = candles.map(c => c.close);
  const rsi = lastValid(calcRSI(closes, 14));
  const macdArr = calcMACD(closes);
  const m = macdArr[macdArr.length - 1];

  // RSI mapped with neutral dead-zone around 50
  let rsiScore = 0;
  if (!isNaN(rsi)) {
    const r = ((rsi - 50) / 50) * 100;       // -100..+100
    // dead zone 45..55 → halved
    rsiScore = Math.abs(rsi - 50) < 5 ? r * 0.4 : r;
    // overbought/oversold dampening (mean-reversion risk)
    if (rsi > 75) rsiScore = 60 - (rsi - 75) * 1.5;
    if (rsi < 25) rsiScore = -60 + (25 - rsi) * 1.5;
  }

  // MACD cross + histogram strength (correlated → averaged, not summed)
  let macdScore = 0;
  if (m && !isNaN(m.macd) && !isNaN(m.signal)) {
    const cross = m.macd > m.signal ? 1 : -1;
    const histStrength = clamp((m.histogram / (Math.abs(m.macd) + 1e-9)) * 100);
    macdScore = cross * 50 * 0.6 + histStrength * 0.4;
  }

  // ROC (10-period) — independent
  let rocScore = 0;
  if (closes.length > 11) {
    const roc = ((closes[closes.length - 1] / closes[closes.length - 11]) - 1) * 100;
    rocScore = clamp(roc * 4);
  }

  // Equal blend of the three independent momentum families.
  const composite = rsiScore * 0.40 + macdScore * 0.35 + rocScore * 0.25;
  return clamp(composite);
}

// ---------- Volatility Engine ----------
function volatilityRegime(candles: OHLCV[]): { regime: EngineDiagnostics['volatilityRegime']; bbWidthPctile: number } {
  if (candles.length < 50) return { regime: 'normal', bbWidthPctile: 50 };
  const closes = candles.map(c => c.close);
  const bb = calcBollingerBands(closes, 20, 2);
  const widths = bb.map(b => isNaN(b.middle) ? NaN : (b.upper - b.lower) / b.middle);
  const valid = widths.filter(w => !isNaN(w));
  if (valid.length < 20) return { regime: 'normal', bbWidthPctile: 50 };
  const currentW = valid[valid.length - 1];
  const sorted = [...valid].sort((a, b) => a - b);
  const idx = sorted.findIndex(v => v >= currentW);
  const pctile = (idx === -1 ? 100 : (idx / sorted.length) * 100);
  let regime: EngineDiagnostics['volatilityRegime'] = 'normal';
  if (pctile < 20) regime = 'low';
  else if (pctile > 80 && pctile <= 95) regime = 'high';
  else if (pctile > 95) regime = 'extreme';
  return { regime, bbWidthPctile: Math.round(pctile) };
}

// ---------- Volume Engine ----------
function volumeScore(candles: OHLCV[]): { score: number; rvol: number; obvSlope: number } {
  if (candles.length < 30) return { score: 0, rvol: 1, obvSlope: 0 };
  const vols = candles.map(c => c.volume || 0);
  const closes = candles.map(c => c.close);
  const avg20 = vols.slice(-20).reduce((a, b) => a + b, 0) / 20;
  const rvol = avg20 > 0 ? vols[vols.length - 1] / avg20 : 1;

  // OBV slope (last 20 bars, normalized)
  const obv: number[] = [0];
  for (let i = 1; i < closes.length; i++) {
    const d = closes[i] > closes[i - 1] ? vols[i] : closes[i] < closes[i - 1] ? -vols[i] : 0;
    obv.push(obv[i - 1] + d);
  }
  const win = obv.slice(-20);
  const first = win[0], lastV = win[win.length - 1];
  const range = Math.max(...win.map(Math.abs)) || 1;
  const obvSlope = clamp(((lastV - first) / range) * 100);

  // Directional volume: last bar up/down × rvol (capped to avoid spikes pinning ±100)
  const dir = closes[closes.length - 1] > closes[closes.length - 2] ? 1 : -1;
  const rvolScore = clamp((rvol - 1) * 60) * dir;
  const score = clamp(rvolScore * 0.5 + obvSlope * 0.5);

  return { score, rvol: Number(rvol.toFixed(2)), obvSlope: Math.round(obvSlope) };
}

// ---------- Market Structure Engine ----------
function structureScore(candles: OHLCV[]): { score: number; structure: EngineDiagnostics['swingStructure'] } {
  if (candles.length < 30) return { score: 0, structure: 'range' };
  const window = candles.slice(-50);
  const highs: number[] = [];
  const lows: number[] = [];
  for (let i = 2; i < window.length - 2; i++) {
    const h = window[i].high, l = window[i].low;
    if (h > window[i-1].high && h > window[i-2].high && h > window[i+1].high && h > window[i+2].high) highs.push(h);
    if (l < window[i-1].low && l < window[i-2].low && l < window[i+1].low && l < window[i+2].low) lows.push(l);
  }
  let hh = 0, hl = 0, lh = 0, ll = 0;
  for (let i = 1; i < highs.length; i++) (highs[i] > highs[i-1] ? hh++ : lh++);
  for (let i = 1; i < lows.length; i++) (lows[i] > lows[i-1] ? hl++ : ll++);

  const bullCount = hh + hl;
  const bearCount = lh + ll;
  const total = bullCount + bearCount;
  // Cap raw score to ±80 — pure swing pivots shouldn't pin at ±100
  let score = total > 0 ? ((bullCount - bearCount) / total) * 80 : 0;

  let structure: EngineDiagnostics['swingStructure'] = 'range';
  if (bullCount >= 2 && bearCount === 0) structure = 'uptrend';
  else if (bearCount >= 2 && bullCount === 0) structure = 'downtrend';
  else if (Math.abs(bullCount - bearCount) <= 1) structure = total < 2 ? 'range' : 'transition';
  else structure = bullCount > bearCount ? 'uptrend' : 'downtrend';

  return { score: clamp(score), structure };
}

// ---------- Multi-Timeframe alignment ----------
// Uses DIMINISHING RETURNS — N-th aligned TF contributes 1.0, 0.8, 0.6, 0.4, 0.3,
// 0.2, 0.15, 0.1, … so confidence cannot run away when every TF is aligned.
const MTF_DIMINISH = [1.0, 0.8, 0.6, 0.4, 0.3, 0.2, 0.15, 0.1, 0.08, 0.05];
function diminishingMultiplier(rank: number): number {
  return rank < MTF_DIMINISH.length ? MTF_DIMINISH[rank] : 0.05;
}

export function multiTimeframeAlignment(byTimeframe: Record<string, OHLCV[]>): { score: number; perTf: Record<string, number>; alignedCount: number } {
  const perTf: Record<string, number> = {};
  const tfScores: Array<{ tf: string; t: number; w: number }> = [];
  for (const [tf, candles] of Object.entries(byTimeframe)) {
    if (!candles || candles.length < 50) continue;
    const w = TIMEFRAME_WEIGHTS[tf] ?? 1;
    const t = trendScore(candles);
    perTf[tf] = Math.round(t);
    tfScores.push({ tf, t, w });
  }
  if (!tfScores.length) return { score: 0, perTf, alignedCount: 0 };

  // Sort by descending absolute strength × timeframe weight — strongest signals first
  tfScores.sort((a, b) => Math.abs(b.t) * b.w - Math.abs(a.t) * a.w);
  const dominantSign = Math.sign(
    tfScores.reduce((s, x) => s + x.t * x.w, 0)
  ) || 1;

  let num = 0, den = 0, aligned = 0, rank = 0;
  for (const { t, w } of tfScores) {
    const isAligned = Math.sign(t) === dominantSign && Math.abs(t) > 10;
    const mult = isAligned ? diminishingMultiplier(rank) : 1;
    num += t * w * mult;
    den += w * mult;
    if (isAligned) { aligned++; rank++; }
  }
  return { score: den > 0 ? clamp(num / den) : 0, perTf, alignedCount: aligned };
}

// ---------- Market Session Engine ----------
export function getMarketStatus(assetType: 'stock' | 'crypto', marketRegion: 'IN' | 'US' = 'IN', now = new Date()): MarketStatus {
  if (assetType === 'crypto') return 'crypto_24x7';
  const tz = marketRegion === 'IN' ? 'Asia/Kolkata' : 'America/New_York';
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hour12: false, weekday: 'short',
    hour: '2-digit', minute: '2-digit',
  }).formatToParts(now);
  const get = (t: string) => parts.find(p => p.type === t)?.value || '';
  const wd = get('weekday');
  const hour = parseInt(get('hour'), 10);
  const min = parseInt(get('minute'), 10);
  const mins = hour * 60 + min;
  if (wd === 'Sat' || wd === 'Sun') return 'weekend';
  if (marketRegion === 'IN') {
    if (mins >= 9 * 60 && mins < 9 * 60 + 15) return 'pre_market';
    if (mins >= 9 * 60 + 15 && mins <= 15 * 60 + 30) return 'open';
    if (mins > 15 * 60 + 30 && mins <= 16 * 60) return 'post_market';
    return 'closed';
  }
  if (mins >= 4 * 60 && mins < 9 * 60 + 30) return 'pre_market';
  if (mins >= 9 * 60 + 30 && mins < 16 * 60) return 'open';
  if (mins >= 16 * 60 && mins < 20 * 60) return 'post_market';
  return 'closed';
}

// ---------- Sentiment normalization ----------
export function normalizeSentiment(raw: number | undefined): number {
  if (raw === undefined || raw === null || isNaN(raw)) return 0;
  const v = Math.abs(raw) <= 1.5 ? raw * 100 : raw;
  return clamp(Math.round(v));
}

// ---------- Calibration (spec v6 — floor raised to 50) ----------
// Floor lifted from 32 → 50 so users never see misleadingly low confidence.
// Even a no-signal setup reports 'Moderate' (50). A typical clean setup
// lands in the 65-80 range; only fully-aligned multi-factor confluence
// reaches 90+.
//   0   → 50  (no signal — UI shows "Moderate")
//   20  → 58
//   40  → 67
//   60  → 76
//   80  → 85
//   100 → 92
function baseCalibration(magnitude: number): number {
  const m = Math.max(0, Math.min(100, magnitude));
  const pts: [number, number][] = [
    [0, 50], [20, 58], [40, 67], [60, 76], [80, 85], [100, 92],
  ];
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1];
    const [x1, y1] = pts[i];
    if (m <= x1) {
      const t = (m - x0) / (x1 - x0);
      return y0 + t * (y1 - y0);
    }
  }
  return 92;
}

// Upper-range compression: 80..100 mapped to 80..95 (slope 0.75).
function compressUpper(c: number): number {
  if (c <= 80) return c;
  return 80 + (c - 80) * 0.75;
}

function confidenceLevelOf(c: number): ConfidenceLevel {
  // Spec v5 bands — 0-30 Weak, 30-50 Moderate, 50-70 Strong, 70-85 High Conviction, 85+ Exceptional.
  if (c >= 85) return 'Exceptional';
  if (c >= 70) return 'High Conviction';
  if (c >= 50) return 'Strong';
  if (c >= 30) return 'Moderate';
  return 'Weak';
}

function biasOf(rawBias: number): Bias {
  // Direction enum derived ONLY from rawBias (never from confidence). NEUTRAL when |raw| ≤ 5.
  if (rawBias >  5) return 'BULLISH';
  if (rawBias < -5) return 'BEARISH';
  return 'NEUTRAL';
}

function riskFromDiagnostics(d: EngineDiagnostics): RiskLevel {
  if (d.volatilityRegime === 'extreme' || d.volatilityRegime === 'high') return 'High';
  if (d.volatilityRegime === 'low' && Math.abs(d.trend) < 30) return 'Low';
  return 'Medium';
}

export interface RunDeterministicAnalysisInput {
  symbol: string;
  timeframe: string;
  candles: OHLCV[];
  assetType: 'stock' | 'crypto';
  marketRegion?: 'IN' | 'US';
  multiTimeframeCandles?: Record<string, OHLCV[]>;
  sentimentRaw?: number;
  contextRaw?: number;
}

// ---------- Direction label thresholds (spec v4) ----------
// Direction is computed ONLY from raw bias; confidence is computed separately.
//   raw >  +30 → Strong Bullish
//   raw >  +15 → Bullish
//   raw >  +5  → Slightly Bullish
//   raw ∈ [-5,+5] → Neutral
//   raw <  -5  → Slightly Bearish
//   raw <  -15 → Bearish
//   raw <  -30 → Strong Bearish
function directionLabelOf(rawBias: number): { bias: Bias; label: DirectionLabel } {
  if (rawBias >  30) return { bias: 'BULLISH', label: 'Strong Bullish' };
  if (rawBias >  15) return { bias: 'BULLISH', label: 'Bullish' };
  if (rawBias >   5) return { bias: 'BULLISH', label: 'Slightly Bullish' };
  if (rawBias < -30) return { bias: 'BEARISH', label: 'Strong Bearish' };
  if (rawBias < -15) return { bias: 'BEARISH', label: 'Bearish' };
  if (rawBias <  -5) return { bias: 'BEARISH', label: 'Slightly Bearish' };
  return { bias: 'NEUTRAL', label: 'Neutral' };
}

// Back-compat: existing call sites use labelOf for per-TF row labels (uses same thresholds).
function labelOf(rawBias: number): { bias: Bias; label: string } {
  const d = directionLabelOf(rawBias);
  return { bias: d.bias, label: d.label };
}

// Trading-stance heuristic. Direction + confidence band → stance string.
function tradingStanceOf(label: DirectionLabel, level: ConfidenceLevel): string {
  if (label === 'Neutral') return 'Range / No-Trade';
  if (level === 'Weak') return 'Wait for confirmation';
  if (label === 'Slightly Bullish' || label === 'Slightly Bearish') {
    return level === 'Exceptional' || level === 'High Conviction'
      ? 'Cautious participation'
      : 'Wait for confirmation';
  }
  if ((label === 'Strong Bullish' || label === 'Strong Bearish') &&
      (level === 'High Conviction' || level === 'Exceptional')) {
    return 'Trend Following (High Conviction)';
  }
  return 'Trend Following';
}

// ---------- Directional Trend-Strength (DMI) — replaces standalone ADX factor ----------
function directionalTrendFactor(candles: OHLCV[]): { score: number; plusDI: number; minusDI: number; gap: number; adx: number } {
  if (candles.length < 30) return { score: 0, plusDI: 0, minusDI: 0, gap: 0, adx: 0 };
  const { plusDI, minusDI, adx } = calcDMI(candles, 14);
  const p = lastValid(plusDI);
  const m = lastValid(minusDI);
  const a = lastValid(adx);
  if (isNaN(p) || isNaN(m) || isNaN(a)) return { score: 0, plusDI: 0, minusDI: 0, gap: 0, adx: 0 };
  const dir = Math.sign(p - m);
  const gap = (Math.abs(p - m) / (p + m + 1e-9)) * 100;
  let adxMult = 0;
  if (a >= 35) adxMult = 1;
  else if (a >= 18) adxMult = (a - 18) / 17;
  const score = clamp(dir * gap * adxMult);
  return {
    score: Math.round(score),
    plusDI: Math.round(p * 10) / 10,
    minusDI: Math.round(m * 10) / 10,
    gap: Math.round(gap),
    adx: Math.round(a),
  };
}

// ---------- Swing pivots (for invalidation level) ----------
function lastSwings(candles: OHLCV[], lookback = 50): { swingHigh: number | null; swingLow: number | null } {
  const w = candles.slice(-lookback);
  let swingHigh: number | null = null;
  let swingLow: number | null = null;
  for (let i = w.length - 3; i >= 2; i--) {
    const h = w[i].high, l = w[i].low;
    if (swingHigh === null && h > w[i-1].high && h > w[i-2].high && h > w[i+1].high && h > w[i+2].high) swingHigh = h;
    if (swingLow === null  && l < w[i-1].low  && l < w[i-2].low  && l < w[i+1].low  && l < w[i+2].low)  swingLow = l;
    if (swingHigh !== null && swingLow !== null) break;
  }
  return { swingHigh, swingLow };
}

function buildInvalidation(bias: Bias, candles: OHLCV[], dmi: { plusDI: number; minusDI: number }): InvalidationBlock {
  const { swingHigh, swingLow } = lastSwings(candles);
  const fmt = (n: number) => n >= 100 ? n.toFixed(2) : n.toFixed(4);
  let price: InvalidationBlock['price'] = null;
  let indicator: InvalidationBlock['indicator'] = null;
  if (bias === 'BEARISH' && swingHigh !== null) {
    price = { level: swingHigh, side: 'above', text: `A close above ${fmt(swingHigh)} would invalidate this bearish read.` };
    indicator = { name: 'DMI / RSI', condition: '+DI crosses back above −DI with ADX ≥ 20, or RSI(14) reclaims 50.' };
  } else if (bias === 'BULLISH' && swingLow !== null) {
    price = { level: swingLow, side: 'below', text: `A close below ${fmt(swingLow)} would invalidate this bullish read.` };
    indicator = { name: 'DMI / RSI', condition: '−DI crosses back above +DI with ADX ≥ 20, or RSI(14) loses 50.' };
  } else if (bias === 'NEUTRAL' && swingHigh !== null && swingLow !== null) {
    price = { level: swingHigh, side: 'above', text: `Bias would shift bullish on a close above ${fmt(swingHigh)}, bearish below ${fmt(swingLow)}.` };
    indicator = { name: 'DMI', condition: `Currently +DI ${dmi.plusDI} vs −DI ${dmi.minusDI}; watch for a sustained cross.` };
  }
  return { price, indicator, disclaimer: 'Observational · Not a trade recommendation' };
}

export function runDeterministicAnalysis(input: RunDeterministicAnalysisInput): AnalysisOutput {
  const { candles, symbol, timeframe, assetType, marketRegion = 'IN',
          multiTimeframeCandles = {}, sentimentRaw, contextRaw } = input;

  // 1. Sub-engines ----------------------------------------------------------
  const trend = Math.round(trendScore(candles));
  const momentum = Math.round(momentumScore(candles));
  const technical = Math.round(clamp(trend * 0.6 + momentum * 0.4));

  const vol = volatilityRegime(candles);
  const volumeRes = volumeScore(candles);
  const structureRes = structureScore(candles);

  const mtfMap = { ...multiTimeframeCandles };
  if (!mtfMap[timeframe]) mtfMap[timeframe] = candles;
  const mtf = multiTimeframeAlignment(mtfMap);

  const sentimentRawNorm = normalizeSentiment(sentimentRaw);
  const sentiment = clamp(Math.round(sentimentRawNorm), -60, 60);
  const context = clamp(Math.round(contextRaw ?? 0));

  // Directional Trend-Strength (DMI) — replaces standalone ADX factor
  const dmi = directionalTrendFactor(candles);

  const factorScores: FactorScores = {
    trend, momentum,
    volume: Math.round(volumeRes.score),
    structure: Math.round(structureRes.score),
    multiTimeframe: Math.round(mtf.score),
    sentiment, context, technical,
  };

  // 2. Data-Quality Gates (spec §8) ----------------------------------------
  // MTF only contributes when ≥2 REAL timeframes are supplied — otherwise it's
  // a duplicate of trendScore on the same candles and double-counts bias.
  const realMtfCount = Object.keys(multiTimeframeCandles).length;
  const factorContributing: Record<keyof FactorScores, boolean> = {
    trend: true, momentum: true, volume: true, structure: true,
    multiTimeframe: realMtfCount >= 2,
    sentiment: sentiment !== 0, context: context !== 0,
    technical: true,
  };
  const dqWarnings: string[] = [];
  const gates: DataQualityGate[] = [];

  // Stale price
  const lastCandle = last(candles);
  const tfMs = (timeframe === '1d' || timeframe === 'D') ? 86400000
             : (timeframe === '1w' || timeframe === 'W') ? 7*86400000
             : (timeframe.endsWith('h') ? parseInt(timeframe) * 3600000 : parseInt(timeframe) * 60000) || 86400000;
  const lastT = lastCandle ? (lastCandle.time > 1e12 ? lastCandle.time : lastCandle.time * 1000) : 0;
  const stalePrice = lastT > 0 && (Date.now() - lastT) > tfMs * 4 && assetType === 'crypto';
  gates.push({ name: 'stale_price', triggered: !!stalePrice, action: stalePrice ? 'exclude' : 'none', excludes: stalePrice ? ['volume', 'sentiment'] : undefined });
  if (stalePrice) {
    factorContributing.volume = false;
    factorContributing.sentiment = false;
    dqWarnings.push('Price feed appears stale — recent factors excluded.');
  }

  // Insufficient history
  if (candles.length < 50) {
    factorContributing.multiTimeframe = false;
    factorContributing.structure = false;
    gates.push({ name: 'insufficient_history', triggered: true, action: 'exclude', excludes: ['multiTimeframe', 'structure'] });
    dqWarnings.push('Insufficient history for full analysis (need ≥50 bars).');
  } else {
    gates.push({ name: 'insufficient_history', triggered: false, action: 'none' });
  }

  // Volume reliability (re-use existing assessor, then EXCLUDE if unreliable)
  const dq = assessDataQuality({ candles, rvol: volumeRes.rvol, assetType, symbol });
  gates.push({ name: 'volume_reliable', triggered: !dq.volumeReliable, action: dq.volumeReliable ? 'none' : 'exclude', excludes: dq.volumeReliable ? undefined : ['volume'] });
  if (!dq.volumeReliable) {
    factorContributing.volume = false;
    for (const w of dq.warnings) if (!dqWarnings.includes(w)) dqWarnings.push(w);
  }

  // 3. Adaptive factor weights (regime + volatility aware) ----------------
  // Weights now respond to ADX (trend strength) + BB-width pctile (volatility).
  // Sums to 100% across the 7 factors AFTER excluding any non-contributing factor.
  const adaptive = computeAdaptiveWeights({
    adx: dmi.adx > 0 ? dmi.adx : null,
    bbWidthPctile: vol.bbWidthPctile,
    contributing: {
      trend: factorContributing.trend,
      momentum: factorContributing.momentum,
      volume: factorContributing.volume,
      structure: factorContributing.structure,
      multiTimeframe: factorContributing.multiTimeframe,
      sentiment: factorContributing.sentiment,
      context: factorContributing.context,
    },
    volumeDataQualityFlag: !dq.volumeReliable,
  });

  const weightsNormalized: FactorWeights = {
    trend:          adaptive.weights.trend,
    momentum:       adaptive.weights.momentum,
    volume:         adaptive.weights.volume,
    structure:      adaptive.weights.structure,
    multiTimeframe: adaptive.weights.multiTimeframe,
    sentiment:      adaptive.weights.sentiment,
    context:        adaptive.weights.context,
    technical:      0,
  };

  const rawBias = clamp(
    factorScores.trend          * weightsNormalized.trend +
    factorScores.momentum       * weightsNormalized.momentum +
    factorScores.volume         * weightsNormalized.volume +
    factorScores.structure      * weightsNormalized.structure +
    factorScores.multiTimeframe * weightsNormalized.multiTimeframe +
    factorScores.sentiment      * weightsNormalized.sentiment +
    factorScores.context        * weightsNormalized.context
  );

  // 4. Cross-timeframe agreement input — use FILTERED selected TFs ---------
  // Build per-TF Bullish/Bearish/Neutral labels from current per-TF scores,
  // then run the same 3..6 filter the UI uses so confidence reflects the
  // displayed conviction set, not the raw 13.
  const tfEntries = Object.entries(mtf.perTf).map(([tf, score]) => {
    const lbl: 'Bullish' | 'Bearish' | 'Neutral' =
      score > 15 ? 'Bullish' : score < -15 ? 'Bearish' : 'Neutral';
    // synthetic bull/bear counts derived from magnitude so the conviction
    // filter (which expects counts) can rank them.
    const bull = score > 0 ? Math.round(Math.abs(score) / 10) : 0;
    const bear = score < 0 ? Math.round(Math.abs(score) / 10) : 0;
    return { tf, score, label: lbl, bullCount: bull, bearCount: bear };
  });
  const tfFilter = filterTimeframesByConviction(
    tfEntries.map(e => ({ item: e, bullCount: e.bullCount, bearCount: e.bearCount })),
    { min: 3, max: 6, threshold: 0.5 },
  );
  const selectedTfLabels = tfFilter.selected.map(e => e.label);

  // 5. Adaptive confidence formula (magnitude + factor + TF agreement) -----
  const anyDqFlag =
    !dq.volumeReliable ||
    !factorContributing.volume ||
    !factorContributing.structure ||
    !factorContributing.multiTimeframe;

  const confResult = computeAdaptiveConfidence({
    finalRawBias: rawBias,
    factorScores: {
      trend: factorContributing.trend ? factorScores.trend : 0,
      momentum: factorContributing.momentum ? factorScores.momentum : 0,
      volume: factorContributing.volume ? factorScores.volume : 0,
      structure: factorContributing.structure ? factorScores.structure : 0,
      multiTimeframe: factorContributing.multiTimeframe ? factorScores.multiTimeframe : 0,
      sentiment: factorContributing.sentiment ? factorScores.sentiment : 0,
      context: factorContributing.context ? factorScores.context : 0,
    },
    selectedTimeframeLabels: selectedTfLabels,
    anyFactorHasDataQualityFlag: anyDqFlag,
  });

  // Use calibrated magnitude curve (50→92 ceiling) instead of raw magnitude×3,
  // then nudge by factor & TF agreement. Prevents 90% confidence from a 20-bias.
  const magConf = baseCalibration(Math.abs(rawBias));
  const factorAdj = (confResult.factorAgreementScore - 50) * 0.10;   // ±5
  const tfAdj     = (confResult.tfAgreementScore - 50)     * 0.10;   // ±5
  // Dampen when MTF is conflicting/neutral — headline can't claim high conviction
  // if the per-TF agreement is weak.
  const tfDampener = confResult.tfAgreementScore < 40 ? -8 : 0;
  let confidence = magConf + factorAdj + tfAdj + tfDampener;
  confidence = compressUpper(confidence);
  if (anyDqFlag) confidence = Math.min(confidence, 80);
  confidence = Math.max(30, Math.min(92, Math.round(confidence)));

  // Audit trail — surfaced via diagnostics.penalties so the existing UI shows it.
  const penalties: Array<{ name: string; points: number }> = [
    { name: `Adaptive: ${adaptive.regimeLabel} market / ${adaptive.volatilityRegime} vol`, points: 0 },
    { name: `Magnitude (|bias|=${Math.round(Math.abs(rawBias))})`, points: Math.round(magConf - 50) },
    { name: `Factor agreement`, points: Math.round(factorAdj) },
    { name: `TF agreement (${selectedTfLabels.length}/${tfEntries.length} TFs)`, points: Math.round(tfAdj) },
  ];
  if (tfDampener) penalties.push({ name: 'TF conflict dampener', points: tfDampener });
  if (anyDqFlag) penalties.push({ name: 'Data-quality cap (≤80)', points: 0 });

  // Preserve downstream variables used later in the file.
  const tfVals = Object.values(mtf.perTf);
  const closes = candles.map(c => c.close);
  const rsiNow = closes.length >= 30 ? lastValid(calcRSI(closes, 14)) : NaN;
  const adxWeak = dmi.adx > 0 && dmi.adx < 25;

  // 6. Single-source regime label (spec §2.1) ------------------------------
  const regime: EngineDiagnostics['regime'] =
    trend >  30 ? 'trending up' :
    trend < -30 ? 'trending down' : 'ranging';

  const diagnostics: EngineDiagnostics = {
    trend, momentum,
    volatilityRegime: vol.regime,
    bbWidthPctile: vol.bbWidthPctile,
    rvol: volumeRes.rvol,
    obvSlope: volumeRes.obvSlope,
    swingStructure: structureRes.structure,
    mtfAlignment: Math.round(mtf.score),
    marketContextBias: context,
    adx: dmi.adx,
    plusDI: dmi.plusDI,
    minusDI: dmi.minusDI,
    dmiGap: dmi.gap,
    directionalTrend: dmi.score,
    regime,
    penalties,
    alignedTimeframes: mtf.alignedCount,
  };

  // 7. Direction label (spec v4) — derived ONLY from rawBias, never confidence.
  let { bias, label: directionLabel } = directionLabelOf(rawBias);

  // ADX < 25 → demote "Strong *" unless trend, momentum & structure all strongly agree.
  if (adxWeak && (directionLabel === 'Strong Bullish' || directionLabel === 'Strong Bearish')) {
    const dir = directionLabel === 'Strong Bullish' ? 1 : -1;
    const allStrong =
      Math.sign(trend) === dir && Math.abs(trend) >= 55 &&
      Math.sign(momentum) === dir && Math.abs(momentum) >= 55 &&
      Math.sign(structureRes.score) === dir && Math.abs(structureRes.score) >= 55;
    if (!allStrong) directionLabel = (dir > 0 ? 'Bullish' : 'Bearish') as DirectionLabel;
  }

  // NEW (spec v4): MTF majority-neutral → never let trend score alone upgrade direction.
  // If >60% of TFs are neutral/mixed, demote "Strong *" one step (already penalized confidence).
  if (tfVals.length >= 3) {
    const neutralLike = tfVals.filter(v => Math.abs(v) <= 15).length;
    if (neutralLike / tfVals.length > 0.6) {
      if (directionLabel === 'Strong Bullish') directionLabel = 'Bullish';
      else if (directionLabel === 'Strong Bearish') directionLabel = 'Bearish';
    }
  }

  const confidenceLevel: ConfidenceLevel = confidenceLevelOf(confidence);
  const tradingStance = tradingStanceOf(directionLabel, confidenceLevel);

  // 8. Classification — ADX never in directional buckets ------------------
  const classified = classifyFactors({
    factorScores, diagnostics, rsi: rsiNow,
    rvol: volumeRes.rvol, lastCandle: last(candles),
    factorContributing,
  });

  // 9. Invalidation block --------------------------------------------------
  const invalidation = buildInvalidation(bias, candles, dmi);

  // 10. MTF table rows (per-TF label uses SAME labelOf threshold) ----------
  const mtfTable: MtfRow[] = Object.entries(mtf.perTf).map(([tf, score]) => ({
    timeframe: tf,
    rawBias: score,
    label: labelOf(score).label,
    aligned: Math.sign(score) === Math.sign(rawBias) && Math.abs(score) > 10 ? 1 : 0,
    total: 1,
    stale: false,
  }));

  // 11. Data-Quality consolidation ----------------------------------------
  const dataQuality: DataQuality = {
    volumeReliable: dq.volumeReliable,
    warnings: dqWarnings,
    gates,
  };

  // 12. Self-consistency assertions (spec §10) ----------------------------
  // Excluded factors must NOT appear in bullish/bearish buckets (defensive scrub).
  const excluded = new Set<string>();
  if (!factorContributing.volume) excluded.add('Volume');
  if (!factorContributing.structure) excluded.add('Market Structure');
  if (!factorContributing.multiTimeframe) excluded.add('Multi-Timeframe');
  if (!factorContributing.sentiment) excluded.add('Sentiment');
  if (excluded.size) {
    classified.bullish = classified.bullish.filter(f => !excluded.has(f.name));
    classified.bearish = classified.bearish.filter(f => !excluded.has(f.name));
  }
  // ADX never in directional buckets (already enforced by classifier; double-check).
  classified.bullish = classified.bullish.filter(f => f.name !== 'ADX');
  classified.bearish = classified.bearish.filter(f => f.name !== 'ADX');

  const deterministicCommentary = buildDeterministicCommentary({
    bias, factorScores, diagnostics, rsi: rsiNow,
  });

  const inputsHash = sha256Sync(JSON.stringify({
    symbol, timeframe, assetType, marketRegion,
    lastTime: lastCandle?.time, lastClose: lastCandle?.close?.toFixed(4),
    n: candles.length,
    tfKeys: Object.keys(mtfMap).sort().join(','),
    sentBucket: Math.round(sentiment / 10),
    ctxBucket: Math.round(context / 10),
    f: factorScores,
    contrib: factorContributing,
    dmi: dmi.score,
  }));

  return {
    marketStatus: getMarketStatus(assetType, marketRegion),
    factorScores,
    weights: selectWeights(assetType, marketRegion),
    factorContributing,
    weightsNormalized,
    rawBias: Math.round(rawBias * 10) / 10,
    finalConfidence: confidence,
    bias,
    directionLabel,
    confidenceLevel,
    tradingStance,
    riskLevel: riskFromDiagnostics(diagnostics),
    diagnostics,
    classified,
    keyFactors: selectKeyFactors(classified),
    dataQuality,
    invalidation,
    mtfTable,
    deterministicCommentary,
    inputsHash,
    generatedAt: Date.now(),
    keyDrivers: [],
    riskFactors: [],
    commentary: '',
  };
}

export function biasLabel(b: Bias): string {
  return b === 'BULLISH' ? 'BULLISH BIAS' : b === 'BEARISH' ? 'BEARISH BIAS' : 'NEUTRAL BIAS';
}

/**
 * Picks the two headline Key Factors shown in the AI Analysis UI:
 *   • market    — an external market / macro / news / sentiment driver
 *   • technical — an indicator / price-action driver
 * Never returns two technical factors, and never fabricates a market factor:
 * when no genuine market driver exists the market slot stays null.
 */
const MARKET_FACTOR_NAMES = new Set(['Sentiment', 'Market Context']);

export function selectKeyFactors(classified: ClassifiedFactors): KeyFactorPair {
  const all = [...classified.bullish, ...classified.bearish, ...classified.neutral];
  const strength = (f: ClassifiedFactor) => Math.abs(f.score ?? 0);

  const market = all
    .filter(f => MARKET_FACTOR_NAMES.has(f.name))
    .sort((a, b) => strength(b) - strength(a))[0] ?? null;

  const technicalPool = all.filter(f => !MARKET_FACTOR_NAMES.has(f.name));
  // Prefer a directional (bullish/bearish) technical factor with the largest
  // absolute contribution; fall back to RSI Band, then anything technical.
  const directional = technicalPool
    .filter(f => f.bucket !== 'neutral')
    .sort((a, b) => strength(b) - strength(a));
  const technical =
    directional[0]
    ?? technicalPool.find(f => f.name === 'RSI Band')
    ?? technicalPool[0]
    ?? null;

  return { market, technical };
}

// =============================================================================
// Factor Classification — places every factor into its correct bucket based on
// its *actual contribution*. Positive score → bullish. Negative → bearish.
// |score| ≤ NEUTRAL_BAND → neutral. Direction-less metrics (e.g. ADX strength)
// are ALWAYS neutral.
// =============================================================================
const NEUTRAL_BAND = 10;

function adxStrengthLabel(adx: number): string {
  if (adx < 20) return 'weak / non-trending';
  if (adx < 25) return 'developing trend';
  if (adx < 40) return 'confirmed trend';
  return 'strong trend';
}

function rsiBandLabel(rsi: number): { bucket: 'bullish' | 'bearish' | 'neutral'; text: string } {
  if (rsi >= 70) return { bucket: 'bearish', text: `RSI ${rsi.toFixed(0)} — overbought, mean-reversion risk` };
  if (rsi >= 55) return { bucket: 'bullish', text: `RSI ${rsi.toFixed(0)} — bullish momentum` };
  if (rsi >  45) return { bucket: 'neutral', text: `RSI ${rsi.toFixed(0)} — neutral momentum, no edge` };
  if (rsi >= 30) return { bucket: 'bearish', text: `RSI ${rsi.toFixed(0)} — mild bearish momentum, above oversold` };
  return { bucket: 'bullish', text: `RSI ${rsi.toFixed(0)} — oversold, mean-reversion potential` };
}

function classifyFactors(args: {
  factorScores: FactorScores;
  diagnostics: EngineDiagnostics;
  rsi: number;
  rvol: number;
  lastCandle: OHLCV | undefined;
  factorContributing?: Record<keyof FactorScores, boolean>;
}): ClassifiedFactors {
  const { factorScores: fs, diagnostics: d, rsi, rvol, factorContributing } = args;
  const out: ClassifiedFactors = { bullish: [], bearish: [], neutral: [] };
  const push = (f: ClassifiedFactor) => out[f.bucket].push(f);
  const contrib = (k: keyof FactorScores) => !factorContributing || factorContributing[k];

  const place = (name: string, score: number, posText: string, negText: string, neutText: string) => {
    if (score > NEUTRAL_BAND)       push({ name, score, bucket: 'bullish', detail: posText });
    else if (score < -NEUTRAL_BAND) push({ name, score, bucket: 'bearish', detail: negText });
    else                            push({ name, score, bucket: 'neutral', detail: neutText });
  };

  if (contrib('trend')) place('Trend', fs.trend,
    `Underlying uptrend (score +${fs.trend})`,
    `Underlying downtrend (score ${fs.trend})`,
    `Trend ambiguous — price drifts around its moving averages (score ${fs.trend})`);
  if (contrib('momentum')) place('Momentum', fs.momentum,
    `Positive momentum composite (score +${fs.momentum})`,
    `Negative momentum composite (score ${fs.momentum})`,
    `Momentum near zero (score ${fs.momentum})`);
  if (contrib('structure')) place('Market Structure', fs.structure,
    `Higher-highs / higher-lows structure (score +${fs.structure})`,
    `Lower-highs / lower-lows structure (score ${fs.structure})`,
    `${d.swingStructure === 'range' ? 'Range-bound' : 'Transitional'} structure (score ${fs.structure})`);
  if (contrib('volume')) place('Volume', fs.volume,
    `Buying volume / OBV uptrend (score +${fs.volume})`,
    `Selling volume / OBV downtrend (score ${fs.volume})`,
    `Volume flow neutral (score ${fs.volume})`);
  if (contrib('multiTimeframe')) place('Multi-Timeframe', fs.multiTimeframe,
    `Higher timeframes aligned bullish (${d.alignedTimeframes} aligned)`,
    `Higher timeframes aligned bearish (${d.alignedTimeframes} aligned)`,
    `Timeframes mixed — no clean alignment (${d.alignedTimeframes} aligned)`);
  if (contrib('sentiment') && fs.sentiment !== 0) {
    place('Sentiment', fs.sentiment,
      `Positive news / social sentiment (score +${fs.sentiment})`,
      `Negative news / social sentiment (score ${fs.sentiment})`,
      `Sentiment neutral (score ${fs.sentiment})`);
  }
  if (contrib('context') && fs.context !== 0) {
    place('Market Context', fs.context,
      `Market context supportive (score +${fs.context})`,
      `Market context unfavourable (score ${fs.context})`,
      `Market context neutral (score ${fs.context})`);
  }

  // Directional Trend-Strength (DMI) — directional bucket with ADX context.
  if (d.adx > 0) {
    const strengthCtx = `+DI ${d.plusDI} vs −DI ${d.minusDI} · ADX ${d.adx} (${adxStrengthLabel(d.adx)})`;
    if (d.directionalTrend > NEUTRAL_BAND) {
      push({ name: 'Directional Trend (DMI)', score: d.directionalTrend, bucket: 'bullish',
        detail: `+DI dominant with ADX ${d.adx} → directional bullish pressure. ${strengthCtx}` });
    } else if (d.directionalTrend < -NEUTRAL_BAND) {
      push({ name: 'Directional Trend (DMI)', score: d.directionalTrend, bucket: 'bearish',
        detail: `−DI dominant with ADX ${d.adx} → directional bearish pressure. ${strengthCtx}` });
    } else {
      push({ name: 'Directional Trend (DMI)', score: d.directionalTrend, bucket: 'neutral',
        detail: `No clear DMI direction (${strengthCtx}).` });
    }
  }

  // Standalone RSI band — independent of the composite momentum score.
  if (!isNaN(rsi)) {
    const r = rsiBandLabel(rsi);
    push({ name: 'RSI Band', score: null, bucket: r.bucket, detail: r.text });
  }

  // Volatility regime is neutral context.
  push({
    name: 'Volatility',
    score: null,
    bucket: 'neutral',
    detail: `Volatility regime: ${d.volatilityRegime} (BB-width ${d.bbWidthPctile}th pctile)`,
  });

  // Relative-volume context (when not extreme enough to be the volume factor).
  if (rvol > 0 && Math.abs(fs.volume) <= NEUTRAL_BAND) {
    push({
      name: 'Relative Volume',
      score: null,
      bucket: 'neutral',
      detail: `Relative volume ${rvol.toFixed(2)}× — ${rvol < 0.8 ? 'below average' : rvol > 1.5 ? 'elevated' : 'in line with average'}`,
    });
  }

  return out;
}

// =============================================================================
// Volume / Data-Quality Assessment.
// =============================================================================
function assessDataQuality(args: {
  candles: OHLCV[];
  rvol: number;
  assetType: 'stock' | 'crypto';
  symbol: string;
}): DataQuality {
  const { candles, rvol, assetType } = args;
  const warnings: string[] = [];
  const lastC = last(candles);
  const lastVol = lastC?.volume ?? 0;
  const moved = lastC && lastC.close !== lastC.open;
  const totalVol = candles.slice(-20).reduce((a, b) => a + (b.volume || 0), 0);

  let volumeReliable = true;

  if (totalVol === 0) {
    volumeReliable = false;
    warnings.push('Volume data unavailable or incomplete for this asset.');
  } else if (lastVol === 0 && moved) {
    volumeReliable = false;
    warnings.push('Last bar shows price movement with zero reported volume — likely a data-feed gap, not low liquidity.');
  } else if (rvol < 0.05 && assetType === 'stock') {
    volumeReliable = false;
    warnings.push('Relative volume near zero on a liquid asset — likely a data-feed gap, not actual low liquidity.');
  }

  return { volumeReliable, warnings, gates: [] };
}

// =============================================================================
// Deterministic commentary — used as a fallback / validator against the LLM.
// =============================================================================
function buildDeterministicCommentary(args: {
  bias: Bias;
  factorScores: FactorScores;
  diagnostics: EngineDiagnostics;
  rsi: number;
}): string {
  const { bias, factorScores: fs, diagnostics: d } = args;
  const parts: string[] = [];
  const labelFor = (s: number) => s > NEUTRAL_BAND ? 'bullish' : s < -NEUTRAL_BAND ? 'bearish' : 'neutral';

  const trendL = labelFor(fs.trend);
  const momL = labelFor(fs.momentum);
  const structL = labelFor(fs.structure);

  // Headline: align with bias, but explicitly mention conflicts.
  parts.push(`Overall ${bias.toLowerCase()} bias with trend ${trendL} (${fs.trend}), momentum ${momL} (${fs.momentum}), structure ${structL} (${fs.structure}).`);

  // Conflict callout
  const signs = [Math.sign(fs.trend), Math.sign(fs.momentum), Math.sign(fs.structure)].filter(Boolean);
  const positives = signs.filter(s => s > 0).length;
  const negatives = signs.filter(s => s < 0).length;
  if (positives && negatives) {
    parts.push(`Signals are mixed: ${positives} positive vs ${negatives} negative core factor(s) — partial offset rather than a clean setup.`);
  }

  parts.push(`ADX ${d.adx} indicates ${adxStrengthLabel(d.adx)}; volatility ${d.volatilityRegime}.`);
  return parts.join(' ');
}

/**
 * Validate that an LLM-produced commentary aligns with the deterministic bias.
 * Returns true if the text appears to contradict the engine (in which case the
 * caller should substitute the deterministic commentary).
 */
export function commentaryContradictsBias(text: string, bias: Bias): boolean {
  if (!text) return false;
  const t = text.toLowerCase();
  if (bias === 'BEARISH' && /\bstrong(ly)?\s+bullish\b/.test(t)) return true;
  if (bias === 'BULLISH' && /\bstrong(ly)?\s+bearish\b/.test(t)) return true;
  if (bias === 'NEUTRAL' && /\bstrong(ly)?\s+(bullish|bearish)\b/.test(t)) return true;
  return false;
}

