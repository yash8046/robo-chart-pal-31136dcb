// Technical Analysis Summary Engine
// Classifies indicators as Bullish/Bearish/Neutral and aggregates into a structured summary.
// This is a DECISION SUPPORT TOOL, not a DECISION MAKING SYSTEM.

import type { OHLCV } from './technicalIndicators';
import { calcRSI, calcMACD, calcEMA, calcBollingerBands, calcSMA } from './technicalIndicators';

export type SignalType = 'Bullish' | 'Bearish' | 'Neutral';

export interface IndicatorClassification {
  name: string;
  value?: number;
  signal: SignalType;
  reason: string;
}

export interface TechnicalSummaryResult {
  summary: 'Strongly Bullish' | 'Bullish' | 'Neutral' | 'Bearish' | 'Strongly Bearish';
  counts: { bullish: number; bearish: number; neutral: number };
  indicators: IndicatorClassification[];
}

// ============ Stochastic Oscillator ============

function calcStochastic(candles: OHLCV[], kPeriod = 14, dPeriod = 3): { k: number; d: number } {
  if (candles.length < kPeriod) return { k: 50, d: 50 };

  const kValues: number[] = [];
  for (let i = kPeriod - 1; i < candles.length; i++) {
    const slice = candles.slice(i - kPeriod + 1, i + 1);
    const high = Math.max(...slice.map(c => c.high));
    const low = Math.min(...slice.map(c => c.low));
    const range = high - low;
    kValues.push(range === 0 ? 50 : ((candles[i].close - low) / range) * 100);
  }

  // %D = SMA of %K
  const dValues: number[] = [];
  for (let i = dPeriod - 1; i < kValues.length; i++) {
    let sum = 0;
    for (let j = i - dPeriod + 1; j <= i; j++) sum += kValues[j];
    dValues.push(sum / dPeriod);
  }

  return {
    k: kValues[kValues.length - 1] ?? 50,
    d: dValues[dValues.length - 1] ?? 50,
  };
}

// ============ Volume Trend ============

function classifyVolumeTrend(candles: OHLCV[], lookback = 20): { trend: 'increasing' | 'decreasing' | 'stable'; ratio: number } {
  if (candles.length < lookback * 2) return { trend: 'stable', ratio: 1 };

  const recentVols = candles.slice(-lookback).map(c => c.volume);
  const priorVols = candles.slice(-lookback * 2, -lookback).map(c => c.volume);

  const recentAvg = recentVols.reduce((a, b) => a + b, 0) / recentVols.length;
  const priorAvg = priorVols.reduce((a, b) => a + b, 0) / priorVols.length;

  const ratio = priorAvg === 0 ? 1 : recentAvg / priorAvg;

  if (ratio > 1.2) return { trend: 'increasing', ratio };
  if (ratio < 0.8) return { trend: 'decreasing', ratio };
  return { trend: 'stable', ratio };
}

// ============ Classifier Functions ============

function classifyRSI(candles: OHLCV[]): IndicatorClassification {
  const closes = candles.map(c => c.close);
  const rsi = calcRSI(closes, 14);
  const val = rsi[rsi.length - 1];
  if (isNaN(val)) return { name: 'RSI (14)', signal: 'Neutral', reason: 'Insufficient data' };

  if (val > 70) return { name: 'RSI (14)', value: parseFloat(val.toFixed(1)), signal: 'Bearish', reason: 'RSI above 70 — overbought zone' };
  if (val < 30) return { name: 'RSI (14)', value: parseFloat(val.toFixed(1)), signal: 'Bullish', reason: 'RSI below 30 — oversold zone' };
  if (val > 60) return { name: 'RSI (14)', value: parseFloat(val.toFixed(1)), signal: 'Bullish', reason: 'RSI showing upward momentum' };
  if (val < 40) return { name: 'RSI (14)', value: parseFloat(val.toFixed(1)), signal: 'Bearish', reason: 'RSI showing downward momentum' };
  return { name: 'RSI (14)', value: parseFloat(val.toFixed(1)), signal: 'Neutral', reason: 'RSI in neutral zone (40–60)' };
}

function classifyMACD(candles: OHLCV[]): IndicatorClassification[] {
  const closes = candles.map(c => c.close);
  const macd = calcMACD(closes);
  const last = macd[macd.length - 1];
  const prev = macd.length > 1 ? macd[macd.length - 2] : null;

  if (!last || isNaN(last.macd)) return [{ name: 'MACD (12,26,9)', signal: 'Neutral', reason: 'Insufficient data' }];

  const results: IndicatorClassification[] = [];

  // MACD Line vs Signal
  if (last.macd > last.signal) {
    results.push({ name: 'MACD Line', value: parseFloat(last.macd.toFixed(4)), signal: 'Bullish', reason: 'MACD line above signal line' });
  } else if (last.macd < last.signal) {
    results.push({ name: 'MACD Line', value: parseFloat(last.macd.toFixed(4)), signal: 'Bearish', reason: 'MACD line below signal line' });
  } else {
    results.push({ name: 'MACD Line', value: parseFloat(last.macd.toFixed(4)), signal: 'Neutral', reason: 'MACD line at signal line' });
  }

  // MACD Histogram momentum
  if (prev && !isNaN(prev.histogram)) {
    if (last.histogram > 0 && last.histogram > prev.histogram) {
      results.push({ name: 'MACD Histogram', signal: 'Bullish', reason: 'Histogram positive and increasing' });
    } else if (last.histogram < 0 && last.histogram < prev.histogram) {
      results.push({ name: 'MACD Histogram', signal: 'Bearish', reason: 'Histogram negative and decreasing' });
    } else {
      results.push({ name: 'MACD Histogram', signal: 'Neutral', reason: 'Histogram momentum mixed' });
    }
  }

  return results;
}

function classifyEMAs(candles: OHLCV[]): IndicatorClassification[] {
  const closes = candles.map(c => c.close);
  const price = closes[closes.length - 1];
  const ema20 = calcEMA(closes, 20);
  const ema50 = calcEMA(closes, 50);
  const ema200 = calcEMA(closes, 200);

  const e20 = ema20[ema20.length - 1];
  const e50 = ema50[ema50.length - 1];
  const e200 = ema200[ema200.length - 1];

  const results: IndicatorClassification[] = [];

  // Price vs EMA20
  if (!isNaN(e20)) {
    results.push({
      name: 'Price vs EMA 20',
      value: parseFloat(e20.toFixed(2)),
      signal: price > e20 ? 'Bullish' : price < e20 ? 'Bearish' : 'Neutral',
      reason: price > e20 ? 'Price trading above 20 EMA' : price < e20 ? 'Price trading below 20 EMA' : 'Price at 20 EMA',
    });
  }

  // Price vs EMA50
  if (!isNaN(e50)) {
    results.push({
      name: 'Price vs EMA 50',
      value: parseFloat(e50.toFixed(2)),
      signal: price > e50 ? 'Bullish' : price < e50 ? 'Bearish' : 'Neutral',
      reason: price > e50 ? 'Price trading above 50 EMA' : price < e50 ? 'Price trading below 50 EMA' : 'Price at 50 EMA',
    });
  }

  // Price vs EMA200
  if (!isNaN(e200)) {
    results.push({
      name: 'Price vs EMA 200',
      value: parseFloat(e200.toFixed(2)),
      signal: price > e200 ? 'Bullish' : price < e200 ? 'Bearish' : 'Neutral',
      reason: price > e200 ? 'Price above long-term 200 EMA' : price < e200 ? 'Price below long-term 200 EMA' : 'Price at 200 EMA',
    });
  }

  // EMA alignment (20 > 50 > 200 = bullish stack)
  if (!isNaN(e20) && !isNaN(e50) && !isNaN(e200)) {
    if (e20 > e50 && e50 > e200) {
      results.push({ name: 'EMA Alignment', signal: 'Bullish', reason: 'EMA 20 > 50 > 200 — bullish alignment' });
    } else if (e20 < e50 && e50 < e200) {
      results.push({ name: 'EMA Alignment', signal: 'Bearish', reason: 'EMA 20 < 50 < 200 — bearish alignment' });
    } else {
      results.push({ name: 'EMA Alignment', signal: 'Neutral', reason: 'EMAs in mixed order — no clear trend' });
    }
  }

  return results;
}

function classifyBollingerBands(candles: OHLCV[]): IndicatorClassification {
  const closes = candles.map(c => c.close);
  const bb = calcBollingerBands(closes);
  const last = bb[bb.length - 1];
  const price = closes[closes.length - 1];

  if (!last || isNaN(last.upper)) return { name: 'Bollinger Bands', signal: 'Neutral', reason: 'Insufficient data' };

  const bandWidth = last.upper - last.lower;
  const position = bandWidth === 0 ? 0.5 : (price - last.lower) / bandWidth;

  if (price >= last.upper) return { name: 'Bollinger Bands', value: parseFloat(position.toFixed(2)), signal: 'Bearish', reason: 'Price at upper band — may indicate overextension' };
  if (price <= last.lower) return { name: 'Bollinger Bands', value: parseFloat(position.toFixed(2)), signal: 'Bullish', reason: 'Price at lower band — may indicate oversold conditions' };
  if (position > 0.7) return { name: 'Bollinger Bands', value: parseFloat(position.toFixed(2)), signal: 'Bearish', reason: 'Price near upper band' };
  if (position < 0.3) return { name: 'Bollinger Bands', value: parseFloat(position.toFixed(2)), signal: 'Bullish', reason: 'Price near lower band' };
  return { name: 'Bollinger Bands', value: parseFloat(position.toFixed(2)), signal: 'Neutral', reason: 'Price within middle range of bands' };
}

function classifyStochastic(candles: OHLCV[]): IndicatorClassification {
  const { k, d } = calcStochastic(candles);

  if (k > 80 && d > 80) return { name: 'Stochastic (14,3)', value: parseFloat(k.toFixed(1)), signal: 'Bearish', reason: 'Stochastic in overbought territory (>80)' };
  if (k < 20 && d < 20) return { name: 'Stochastic (14,3)', value: parseFloat(k.toFixed(1)), signal: 'Bullish', reason: 'Stochastic in oversold territory (<20)' };
  if (k > d) return { name: 'Stochastic (14,3)', value: parseFloat(k.toFixed(1)), signal: 'Bullish', reason: '%K crossed above %D — upward momentum' };
  if (k < d) return { name: 'Stochastic (14,3)', value: parseFloat(k.toFixed(1)), signal: 'Bearish', reason: '%K crossed below %D — downward momentum' };
  return { name: 'Stochastic (14,3)', value: parseFloat(k.toFixed(1)), signal: 'Neutral', reason: 'Stochastic showing no clear direction' };
}

function classifyVolume(candles: OHLCV[]): IndicatorClassification {
  const { trend, ratio } = classifyVolumeTrend(candles);
  const closes = candles.map(c => c.close);
  const priceUp = closes[closes.length - 1] > closes[Math.max(0, closes.length - 21)];

  if (trend === 'increasing' && priceUp) return { name: 'Volume Trend', value: parseFloat(ratio.toFixed(2)), signal: 'Bullish', reason: 'Increasing volume with upward price action' };
  if (trend === 'increasing' && !priceUp) return { name: 'Volume Trend', value: parseFloat(ratio.toFixed(2)), signal: 'Bearish', reason: 'Increasing volume with downward price action' };
  if (trend === 'decreasing') return { name: 'Volume Trend', value: parseFloat(ratio.toFixed(2)), signal: 'Neutral', reason: 'Declining volume — weakening conviction' };
  return { name: 'Volume Trend', value: parseFloat(ratio.toFixed(2)), signal: 'Neutral', reason: 'Volume stable — no significant change' };
}

// ============ Main Engine ============

export function generateTechnicalSummary(candles: OHLCV[]): TechnicalSummaryResult | null {
  if (candles.length < 50) return null;

  const indicators: IndicatorClassification[] = [
    classifyRSI(candles),
    ...classifyMACD(candles),
    ...classifyEMAs(candles),
    classifyBollingerBands(candles),
    classifyStochastic(candles),
    classifyVolume(candles),
  ];

  const counts = { bullish: 0, bearish: 0, neutral: 0 };
  for (const ind of indicators) {
    if (ind.signal === 'Bullish') counts.bullish++;
    else if (ind.signal === 'Bearish') counts.bearish++;
    else counts.neutral++;
  }

  const total = indicators.length;
  const bullishRatio = total > 0 ? counts.bullish / total : 0;
  const bearishRatio = total > 0 ? counts.bearish / total : 0;

  let summary: TechnicalSummaryResult['summary'];
  if (bullishRatio >= 0.75) summary = 'Strongly Bullish';
  else if (bullishRatio >= 0.6) summary = 'Bullish';
  else if (bearishRatio >= 0.75) summary = 'Strongly Bearish';
  else if (bearishRatio >= 0.6) summary = 'Bearish';
  else summary = 'Neutral';

  return { summary, counts, indicators };
}
