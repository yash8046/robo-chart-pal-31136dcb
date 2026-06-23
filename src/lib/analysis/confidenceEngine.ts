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
  type EngineDiagnostics, type ConfidenceLevel, type RiskLevel,
  type ClassifiedFactors, type ClassifiedFactor, type DataQuality, type DataQualityGate,
  type InvalidationBlock, type MtfRow,
  DEFAULT_WEIGHTS, TIMEFRAME_WEIGHTS, DIRECTIONAL_WEIGHTS, selectWeights,
} from './types';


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

// ---------- Calibration ----------
// Step 1: magnitude → base confidence.  CONSERVATIVE curve (v2).
//   0   → 35   (no signal at all)
//   20  → 48
//   40  → 58
//   60  → 68
//   80  → 78
//   100 → 88   (raw weighted bias can never alone reach 95)
function baseCalibration(magnitude: number): number {
  const m = Math.max(0, Math.min(100, magnitude));
  const pts: [number, number][] = [
    [0, 35], [20, 48], [40, 58], [60, 68], [80, 78], [100, 88],
  ];
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1];
    const [x1, y1] = pts[i];
    if (m <= x1) {
      const t = (m - x0) / (x1 - x0);
      return y0 + t * (y1 - y0);
    }
  }
  return 88;
}

// Step 2: upper-range compression.  Squashes anything above 80 so that
// 100 → 95, 95 → 92, 90 → 88, 85 → 84, 80 → 80, and pass-through below 80.
function compressUpper(c: number): number {
  if (c <= 80) return c;
  // Linear mapping in the 80..100 range to 80..95 (slope = 0.75)
  return 80 + (c - 80) * 0.75;
}

function confidenceLevelOf(c: number): ConfidenceLevel {
  if (c >= 85) return 'Very High';
  if (c >= 70) return 'High';
  if (c >= 55) return 'Moderate';
  return 'Low';
}

function biasOf(rawBias: number): Bias {
  if (rawBias > 8) return 'BULLISH';
  if (rawBias < -8) return 'BEARISH';
  return 'NEUTRAL';
}

function riskFromDiagnostics(d: EngineDiagnostics): RiskLevel {
  if (d.volatilityRegime === 'extreme' || d.volatilityRegime === 'high') return 'High';
  if (d.volatilityRegime === 'low' && Math.abs(d.trend) < 30) return 'Low';
  return 'Medium';
}

// ---------- Main entry ----------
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

export function runDeterministicAnalysis(input: RunDeterministicAnalysisInput): AnalysisOutput {
  const { candles, symbol, timeframe, assetType, marketRegion = 'IN',
          multiTimeframeCandles = {}, sentimentRaw, contextRaw } = input;

  // 1. Sub-engines ----------------------------------------------------------
  const trend = Math.round(trendScore(candles));
  const momentum = Math.round(momentumScore(candles));
  const technical = Math.round(clamp(trend * 0.6 + momentum * 0.4)); // back-compat

  const vol = volatilityRegime(candles);
  const volumeRes = volumeScore(candles);
  const structureRes = structureScore(candles);

  const mtfMap = { ...multiTimeframeCandles };
  if (!mtfMap[timeframe]) mtfMap[timeframe] = candles;
  const mtf = multiTimeframeAlignment(mtfMap);

  // Sentiment is added later as a bounded adjustment (±5 to rawBias via weight,
  // plus a separate ±10 confidence-point cap — see below).
  const sentimentRawNorm = normalizeSentiment(sentimentRaw);
  // Sentiment factor itself is clamped to ±60 so it cannot dominate.
  const sentiment = clamp(Math.round(sentimentRawNorm), -60, 60);
  const context = clamp(Math.round(contextRaw ?? 0));

  // ADX for trend-strength awareness
  const adx = candles.length >= 30 ? lastValid(calcADX(candles, 14)) : NaN;
  const adxVal = isNaN(adx) ? 0 : Math.round(adx);

  const factorScores: FactorScores = {
    trend,
    momentum,
    volume: Math.round(volumeRes.score),
    structure: Math.round(structureRes.score),
    multiTimeframe: Math.round(mtf.score),
    sentiment,
    context,
    technical,
  };

  // 2. Weighted raw bias ----------------------------------------------------
  const w = DEFAULT_WEIGHTS;
  const rawBias = clamp(
    factorScores.trend          * w.trend +
    factorScores.momentum       * w.momentum +
    factorScores.volume         * w.volume +
    factorScores.structure      * w.structure +
    factorScores.multiTimeframe * w.multiTimeframe +
    factorScores.sentiment      * w.sentiment +
    factorScores.context        * w.context
  );

  // 3. Base calibration (conservative) --------------------------------------
  let confidence = baseCalibration(Math.abs(rawBias));

  // 4. Multi-timeframe bonus (diminishing already applied inside score) -----
  //    Small extra bonus when 3+ TFs are aligned, capped at +5.
  let mtfBonus = 0;
  if (mtf.alignedCount >= 5)      mtfBonus = 5;
  else if (mtf.alignedCount >= 3) mtfBonus = 3;
  else if (mtf.alignedCount >= 2) mtfBonus = 1;
  confidence += mtfBonus;

  // 5. Sentiment contribution cap: ±10 confidence points (already partially
  //    captured via factor weight; this is a soft alignment bonus only).
  let sentBonus = 0;
  if (Math.sign(sentiment) === Math.sign(rawBias) && Math.abs(rawBias) > 15) {
    sentBonus = Math.min(10, Math.abs(sentiment) / 10);
  } else if (Math.sign(sentiment) === -Math.sign(rawBias) && Math.abs(sentiment) > 30) {
    sentBonus = -Math.min(10, Math.abs(sentiment) / 10);
  }
  confidence += sentBonus;

  // 6. Uncertainty penalties (each -1 to -5) -------------------------------
  const penalties: Array<{ name: string; points: number }> = [];
  const pen = (name: string, pts: number) => {
    if (pts <= 0) return;
    penalties.push({ name, points: pts });
    confidence -= pts;
  };

  // Low ADX → weak trend conviction
  if (adxVal > 0 && adxVal < 20) pen('Low ADX (weak trend)', 5);
  else if (adxVal >= 20 && adxVal < 25) pen('Soft ADX', 2);

  // Conflicting timeframes
  const tfVals = Object.values(mtf.perTf);
  if (tfVals.length >= 3) {
    const opposite = tfVals.filter(v => Math.sign(v) === -Math.sign(rawBias) && Math.abs(v) > 20).length;
    if (opposite >= 2) pen('Conflicting timeframes', 5);
    else if (opposite === 1) pen('Mixed timeframes', 2);
  }

  // Low relative volume undermines breakout/trend
  if (volumeRes.rvol < 0.8) pen('Low relative volume', 3);

  // Neutral RSI (between 45 and 55) — no momentum conviction
  const closes = candles.map(c => c.close);
  const rsiNow = closes.length >= 30 ? lastValid(calcRSI(closes, 14)) : NaN;
  if (!isNaN(rsiNow) && rsiNow >= 45 && rsiNow <= 55) pen('Neutral RSI', 3);

  // Sideways structure or transition
  if (structureRes.structure === 'range') pen('Range-bound structure', 4);
  else if (structureRes.structure === 'transition') pen('Transitional structure', 2);

  // High volatility without trend
  if ((vol.regime === 'high' || vol.regime === 'extreme') && Math.abs(trend) < 30) {
    pen('High volatility w/o trend', 5);
  }

  // Weak signal magnitude → extra dampening near neutral
  if (Math.abs(rawBias) < 12) pen('Low signal magnitude', 4);

  // 7. Volatility caps -----------------------------------------------------
  if (vol.regime === 'extreme') confidence = Math.min(confidence, 72);
  else if (vol.regime === 'high') confidence = Math.min(confidence, 80);

  // 8. Upper-range compression --------------------------------------------
  confidence = compressUpper(confidence);

  // 9. HARD CAP at 95.  100% confidence is impossible. --------------------
  confidence = Math.max(0, Math.min(95, Math.round(confidence)));

  const diagnostics: EngineDiagnostics = {
    trend,
    momentum,
    volatilityRegime: vol.regime,
    bbWidthPctile: vol.bbWidthPctile,
    rvol: volumeRes.rvol,
    obvSlope: volumeRes.obvSlope,
    swingStructure: structureRes.structure,
    mtfAlignment: Math.round(mtf.score),
    marketContextBias: context,
    adx: adxVal,
    penalties,
    alignedTimeframes: mtf.alignedCount,
  };

  // 10. Deterministic factor classification (authoritative for UI lists) --
  const classified = classifyFactors({
    factorScores, diagnostics, rsi: rsiNow,
    rvol: volumeRes.rvol, lastCandle: last(candles),
  });

  // 11. Volume / data-quality assessment ----------------------------------
  const dataQuality = assessDataQuality({
    candles, rvol: volumeRes.rvol, assetType, symbol,
  });

  // 12. Deterministic commentary fallback ---------------------------------
  const deterministicCommentary = buildDeterministicCommentary({
    bias: biasOf(rawBias),
    factorScores,
    diagnostics,
    rsi: rsiNow,
  });

  // 13. Deterministic input hash ------------------------------------------
  const lastCandle = last(candles);
  const inputsHash = sha256Sync(JSON.stringify({
    symbol, timeframe,
    lastTime: lastCandle?.time, lastClose: lastCandle?.close?.toFixed(4),
    n: candles.length,
    tfKeys: Object.keys(mtfMap).sort().join(','),
    sentBucket: Math.round(sentiment / 10),
    ctxBucket: Math.round(context / 10),
    f: factorScores,
  }));

  return {
    marketStatus: getMarketStatus(assetType, marketRegion),
    factorScores,
    weights: w,
    rawBias: Math.round(rawBias * 10) / 10,
    finalConfidence: confidence,
    bias: biasOf(rawBias),
    confidenceLevel: confidenceLevelOf(confidence),
    riskLevel: riskFromDiagnostics(diagnostics),
    diagnostics,
    classified,
    dataQuality,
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
}): ClassifiedFactors {
  const { factorScores: fs, diagnostics: d, rsi, rvol } = args;
  const out: ClassifiedFactors = { bullish: [], bearish: [], neutral: [] };
  const push = (f: ClassifiedFactor) => out[f.bucket].push(f);

  const place = (name: string, score: number, posText: string, negText: string, neutText: string) => {
    if (score > NEUTRAL_BAND)       push({ name, score, bucket: 'bullish', detail: posText });
    else if (score < -NEUTRAL_BAND) push({ name, score, bucket: 'bearish', detail: negText });
    else                            push({ name, score, bucket: 'neutral', detail: neutText });
  };

  place('Trend', fs.trend,
    `Underlying uptrend (score ${fs.trend >= 0 ? '+' : ''}${fs.trend})`,
    `Underlying downtrend (score ${fs.trend})`,
    `Trend ambiguous — price drifts around its moving averages (score ${fs.trend})`,
  );
  place('Momentum', fs.momentum,
    `Positive momentum composite (score +${fs.momentum})`,
    `Negative momentum composite (score ${fs.momentum})`,
    `Momentum near zero (score ${fs.momentum})`,
  );
  place('Market Structure', fs.structure,
    `Higher-highs / higher-lows structure (score +${fs.structure})`,
    `Lower-highs / lower-lows structure (score ${fs.structure})`,
    `${d.swingStructure === 'range' ? 'Range-bound' : 'Transitional'} structure (score ${fs.structure})`,
  );
  place('Volume', fs.volume,
    `Buying volume / OBV uptrend (score +${fs.volume})`,
    `Selling volume / OBV downtrend (score ${fs.volume})`,
    `Volume flow neutral (score ${fs.volume})`,
  );
  place('Multi-Timeframe', fs.multiTimeframe,
    `Higher timeframes aligned bullish (${d.alignedTimeframes} aligned)`,
    `Higher timeframes aligned bearish (${d.alignedTimeframes} aligned)`,
    `Timeframes mixed — no clean alignment (${d.alignedTimeframes} aligned)`,
  );
  if (fs.sentiment !== 0) {
    place('Sentiment', fs.sentiment,
      `Positive news / social sentiment (score +${fs.sentiment})`,
      `Negative news / social sentiment (score ${fs.sentiment})`,
      `Sentiment neutral (score ${fs.sentiment})`,
    );
  }
  if (fs.context !== 0) {
    place('Market Context', fs.context,
      `Market context supportive (score +${fs.context})`,
      `Market context unfavourable (score ${fs.context})`,
      `Market context neutral (score ${fs.context})`,
    );
  }

  // ADX is ALWAYS neutral — it measures strength, not direction.
  if (d.adx > 0) {
    push({
      name: 'ADX',
      score: null,
      bucket: 'neutral',
      detail: `ADX ${d.adx} — ${adxStrengthLabel(d.adx)} (strength only, no direction)`,
    });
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

  return { volumeReliable, warnings };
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

