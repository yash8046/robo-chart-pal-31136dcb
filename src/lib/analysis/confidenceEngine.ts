// =============================================================================
// Institutional-Grade Deterministic Confidence Engine
// =============================================================================
// The LLM never produces numbers. This module produces ALL scores, bias, and
// confidence purely from market data — same inputs always yield same outputs.
// =============================================================================

import {
  type OHLCV,
  calcSMA, calcEMA, calcRSI, calcMACD, calcBollingerBands,
  calcATR, calcADX, calcVolatility,
} from '@/lib/technicalIndicators';
import {
  type AnalysisOutput, type FactorScores, type Bias, type MarketStatus,
  type EngineDiagnostics, type ConfidenceLevel, type RiskLevel,
  DEFAULT_WEIGHTS, TIMEFRAME_WEIGHTS,
} from './types';

// ---------- small utils ----------
const clamp = (v: number, lo = -100, hi = 100) => Math.max(lo, Math.min(hi, v));
const last = <T,>(a: T[]): T | undefined => a[a.length - 1];
const lastValid = (a: number[]): number => {
  for (let i = a.length - 1; i >= 0; i--) if (!isNaN(a[i])) return a[i];
  return NaN;
};

function sha256Sync(str: string): string {
  // simple deterministic hash (FNV-1a) — sufficient for cache keys
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

// ---------- Trend Engine ----------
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

  let score = 0;
  let weights = 0;
  const add = (cond: boolean, w: number) => { score += (cond ? 1 : -1) * w; weights += w; };

  if (!isNaN(sma20)) { add(price > sma20, 1); }
  if (!isNaN(sma50)) { add(price > sma50, 1.5); }
  if (!isNaN(sma100)) { add(price > sma100, 2); }
  if (!isNaN(sma200)) { add(price > sma200, 2.5); }
  if (!isNaN(ema20)) { add(price > ema20, 1); }
  if (!isNaN(ema50)) { add(price > ema50, 1.5); }
  if (!isNaN(sma20) && !isNaN(sma50)) { add(sma20 > sma50, 1.5); } // golden/death cross proxy
  if (!isNaN(sma50) && !isNaN(sma200)) { add(sma50 > sma200, 2); }

  return weights > 0 ? clamp((score / weights) * 100) : 0;
}

// ---------- Momentum Engine ----------
function momentumScore(candles: OHLCV[]): number {
  if (candles.length < 30) return 0;
  const closes = candles.map(c => c.close);
  const rsi = lastValid(calcRSI(closes, 14));
  const macdArr = calcMACD(closes);
  const m = macdArr[macdArr.length - 1];

  let score = 0;
  let w = 0;

  if (!isNaN(rsi)) {
    // map RSI 0..100 → -100..+100 with neutral band around 50
    const r = ((rsi - 50) / 50) * 100;
    // overbought/oversold dampening above 70 / below 30
    let adj = r;
    if (rsi > 70) adj = 60 + (rsi - 70) * 1.5;
    if (rsi < 30) adj = -60 - (30 - rsi) * 1.5;
    score += clamp(adj) * 2;
    w += 2;
  }
  if (m && !isNaN(m.macd) && !isNaN(m.signal)) {
    const cross = m.macd > m.signal ? 1 : -1;
    const histStrength = clamp((m.histogram / (Math.abs(m.macd) + 1e-9)) * 200);
    score += cross * 50 + histStrength * 0.5;
    w += 1.5;
  }
  // Rate of change (10-period)
  if (closes.length > 11) {
    const roc = ((closes[closes.length - 1] / closes[closes.length - 11]) - 1) * 100;
    score += clamp(roc * 5);
    w += 1;
  }

  return w > 0 ? clamp(score / w) : 0;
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

  // Directional volume: last bar up/down × rvol
  const dir = closes[closes.length - 1] > closes[closes.length - 2] ? 1 : -1;
  const rvolScore = clamp((rvol - 1) * 100) * dir;
  const score = clamp(rvolScore * 0.5 + obvSlope * 0.5);

  return { score, rvol: Number(rvol.toFixed(2)), obvSlope: Math.round(obvSlope) };
}

// ---------- Market Structure Engine ----------
function structureScore(candles: OHLCV[]): { score: number; structure: EngineDiagnostics['swingStructure'] } {
  if (candles.length < 30) return { score: 0, structure: 'range' };
  // Use simple swing pivots: 5-bar fractals on last 50 bars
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
  let score = total > 0 ? ((bullCount - bearCount) / total) * 100 : 0;

  let structure: EngineDiagnostics['swingStructure'] = 'range';
  if (bullCount >= 2 && bearCount === 0) structure = 'uptrend';
  else if (bearCount >= 2 && bullCount === 0) structure = 'downtrend';
  else if (Math.abs(bullCount - bearCount) <= 1) structure = total < 2 ? 'range' : 'transition';
  else structure = bullCount > bearCount ? 'uptrend' : 'downtrend';

  return { score: clamp(score), structure };
}

// ---------- Multi-Timeframe alignment ----------
// Caller passes a map of timeframe → candles. We compute trend on each and
// weight per TIMEFRAME_WEIGHTS. Output normalized to [-100, +100].
export function multiTimeframeAlignment(byTimeframe: Record<string, OHLCV[]>): { score: number; perTf: Record<string, number> } {
  let num = 0, den = 0;
  const perTf: Record<string, number> = {};
  for (const [tf, candles] of Object.entries(byTimeframe)) {
    if (!candles || candles.length < 50) continue;
    const w = TIMEFRAME_WEIGHTS[tf] ?? 1;
    const t = trendScore(candles);
    perTf[tf] = Math.round(t);
    num += t * w;
    den += w;
  }
  return { score: den > 0 ? clamp(num / den) : 0, perTf };
}

// ---------- Market Session Engine ----------
export function getMarketStatus(assetType: 'stock' | 'crypto', marketRegion: 'IN' | 'US' = 'IN', now = new Date()): MarketStatus {
  if (assetType === 'crypto') return 'crypto_24x7';
  // Convert "now" to the exchange's local clock by reading the relevant zone parts.
  const tz = marketRegion === 'IN' ? 'Asia/Kolkata' : 'America/New_York';
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hour12: false, weekday: 'short',
    hour: '2-digit', minute: '2-digit',
  }).formatToParts(now);
  const get = (t: string) => parts.find(p => p.type === t)?.value || '';
  const wd = get('weekday'); // Mon..Sun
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
  // US
  if (mins >= 4 * 60 && mins < 9 * 60 + 30) return 'pre_market';
  if (mins >= 9 * 60 + 30 && mins < 16 * 60) return 'open';
  if (mins >= 16 * 60 && mins < 20 * 60) return 'post_market';
  return 'closed';
}

// ---------- Sentiment normalization ----------
// Accepts an arbitrary "finalScore" from the existing sentiment edge function
// (range can be -1..1 or -100..100). Returns -100..+100, clamped.
export function normalizeSentiment(raw: number | undefined): number {
  if (raw === undefined || raw === null || isNaN(raw)) return 0;
  const v = Math.abs(raw) <= 1.5 ? raw * 100 : raw;
  return clamp(Math.round(v));
}

// ---------- Confidence calibration ----------
// Piecewise mapping magnitude (0..100) → confidence (0..100), per spec.
function calibrateConfidence(magnitude: number): number {
  const m = Math.max(0, Math.min(100, magnitude));
  // Curve points: (magnitude, confidence)
  const pts: [number, number][] = [
    [0, 45], [10, 55], [30, 65], [55, 75], [75, 85], [90, 92], [100, 96],
  ];
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1];
    const [x1, y1] = pts[i];
    if (m <= x1) {
      const t = (m - x0) / (x1 - x0);
      return y0 + t * (y1 - y0);
    }
  }
  return 96;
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
  if (d.volatilityRegime === 'extreme') return 'High';
  if (d.volatilityRegime === 'high') return 'High';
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
  /** Optional: candles for other timeframes keyed by tf (e.g. '1h','4h','1d'). */
  multiTimeframeCandles?: Record<string, OHLCV[]>;
  /** Sentiment finalScore from existing sentiment service. -1..1 or -100..100. */
  sentimentRaw?: number;
  /** Index/BTC context. -100..+100. */
  contextRaw?: number;
}

export function runDeterministicAnalysis(input: RunDeterministicAnalysisInput): AnalysisOutput {
  const { candles, symbol, timeframe, assetType, marketRegion = 'IN',
          multiTimeframeCandles = {}, sentimentRaw, contextRaw } = input;

  // 1. Sub-engines
  const trend = Math.round(trendScore(candles));
  const momentum = Math.round(momentumScore(candles));
  // Technical = blend of trend (60%) + momentum (40%)
  const technical = Math.round(clamp(trend * 0.6 + momentum * 0.4));

  const vol = volatilityRegime(candles);
  const volumeRes = volumeScore(candles);
  const structureRes = structureScore(candles);

  // Inject current-timeframe candles into MTF map so single-timeframe still scores.
  const mtfMap = { ...multiTimeframeCandles };
  if (!mtfMap[timeframe]) mtfMap[timeframe] = candles;
  const mtf = multiTimeframeAlignment(mtfMap);

  const sentiment = normalizeSentiment(sentimentRaw);
  const context = clamp(Math.round(contextRaw ?? 0));

  const factorScores: FactorScores = {
    technical,
    multiTimeframe: Math.round(mtf.score),
    structure: Math.round(structureRes.score),
    volume: Math.round(volumeRes.score),
    sentiment,
    context,
  };

  // 2. Weighted raw bias
  const w = DEFAULT_WEIGHTS;
  const rawBias = clamp(
    factorScores.technical * w.technical +
    factorScores.multiTimeframe * w.multiTimeframe +
    factorScores.structure * w.structure +
    factorScores.volume * w.volume +
    factorScores.sentiment * w.sentiment +
    factorScores.context * w.context
  );

  // 3. Calibration
  let confidence = calibrateConfidence(Math.abs(rawBias));

  // 4. MTF alignment boost / conflict penalty
  const tfVals = Object.values(mtf.perTf);
  if (tfVals.length >= 3) {
    const sameSign = tfVals.filter(v => Math.sign(v) === Math.sign(rawBias) && Math.abs(v) > 10).length;
    if (sameSign >= 5) confidence += 4;
    else if (sameSign >= 3) confidence += 2;
    const opposite = tfVals.filter(v => Math.sign(v) === -Math.sign(rawBias) && Math.abs(v) > 20).length;
    if (opposite >= 2) confidence -= 5;
  }

  // 5. Volatility caps
  if (vol.regime === 'extreme') confidence = Math.min(confidence, 75);
  else if (vol.regime === 'high') confidence = Math.min(confidence, 82);

  confidence = Math.max(0, Math.min(100, Math.round(confidence)));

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
  };

  // 6. Deterministic input hash for caching
  const lastCandle = last(candles);
  const inputsHash = sha256Sync(JSON.stringify({
    symbol, timeframe,
    lastTime: lastCandle?.time, lastClose: lastCandle?.close?.toFixed(4),
    n: candles.length,
    tfKeys: Object.keys(mtfMap).sort().join(','),
    sentBucket: Math.round((sentiment) / 10),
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
    inputsHash,
    generatedAt: Date.now(),
    keyDrivers: [],
    riskFactors: [],
    commentary: '',
  };
}

// Lightweight helper for components that want a quick label.
export function biasLabel(b: Bias): string {
  return b === 'BULLISH' ? 'BULLISH BIAS' : b === 'BEARISH' ? 'BEARISH BIAS' : 'NEUTRAL BIAS';
}
