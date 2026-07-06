// ============================================================================
// Candlestick Intelligence Engine v3
// Spec: .lovable/plan.md ("Candlestick Intelligence Engine — Redesign")
//
// The detector is a "dumb" shape recognizer. All intelligence lives in the
// Context Engine and dual-scoring layer (Confidence + Trading Relevance).
//
// Pipeline:
//   buildContext (trend, S/R w/ swing pivots, vol, vola, MTF, SMC-lite)
//     → rawDetect (shape only)
//     → passesTrend / passesFP (gates)
//     → scorePattern → { confidence, relevance, reliability }
//     → hierarchy + conflict resolution
//     → applyPreset (Balanced default: rel≥75 & conf≥70, max 8)
//     → markers / hits
//
// Public API (back-compat):
//   detectCandlestickPatterns(candles) → SeriesMarker[]
//   detectPatternHits(candles, opts?)  → PatternHit[]
//
// Compliance: observational only. No buy/sell/target/SL language.
// ============================================================================

import type { SeriesMarker, Time } from 'lightweight-charts';
import { getHistoricalEdge } from './candlePatternFollowThrough';

// ---------- Types ------------------------------------------------------------

export interface Candle {
  time: any;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

export type Direction = 'bullish' | 'bearish' | 'neutral';
export type Reliability = 'Very Strong' | 'Strong' | 'Moderate' | 'Weak';
export type Preset = 'balanced' | 'standard' | 'advanced';

export interface PatternHit {
  id: string;
  name: string;
  code: string;
  priority: number;
  tier: 'P1' | 'P2' | 'P3';
  bars: number[];
  anchor: number;
  direction: Direction;
  confidence: number;     // 0..100  — how well the pattern formed
  relevance: number;      // 0..100  — should a trader care right now
  reliability: Reliability;
  reasons: string[];      // detector trace
  insight: string;        // human-readable "why it matters"
  factors: {              // raw 0..1 inputs for debugging / panel
    quality: number;
    trend: number;
    structure: number;
    sr: number;
    volume: number;
    mtf: number;
  };
  ctxBucket: string;      // for follow-through bucketing
  invalidation: number;   // price level beyond which pattern is invalidated
  provisional: boolean;
}

export interface DetectOptions {
  preset?: Preset;
  maxVisible?: number;
  isLiveLastBar?: boolean;
}

// ---------- Context ----------------------------------------------------------

interface SRLevel { price: number; touches: number; lastIdx: number; }

interface Ctx {
  n: number;
  o: number[]; h: number[]; l: number[]; c: number[]; v: number[];
  body: number[]; range: number[]; upWick: number[]; loWick: number[];
  bodyPct: number[]; bodyAtr: number[]; rangeAtr: number[];
  atr: number[]; atrSMA: number[];
  ema20: number[]; ema50: number[]; ema200: number[];
  volMA: number[]; volRatio: number[]; hasVolume: boolean;
  trend: ('uptrend' | 'downtrend' | 'range')[];
  trendStrength: number[];
  trendMaturity: number[];
  vol: ('low' | 'normal' | 'high')[];
  // Pre-computed SR levels (swing pivots within last 250 bars, merged by ATR)
  srLevels: SRLevel[];
  // SMC-lite annotations per bar (anchored)
  smcSweep: (-1 | 0 | 1)[];          // 1 bull sweep within last 3 bars, -1 bear, 0 none
  smcOB: (-1 | 0 | 1)[];             // bar sits inside bullish/bearish OB proxy
  // MTF proxy direction per bar
  mtfDir: (-1 | 0 | 1)[];
}

function ema(src: number[], p: number) {
  const n = src.length;
  const out = new Array(n).fill(0);
  const k = 2 / (p + 1);
  out[0] = src[0];
  for (let i = 1; i < n; i++) out[i] = src[i] * k + out[i - 1] * (1 - k);
  return out;
}

function buildSRLevels(ctx: Pick<Ctx, 'h' | 'l' | 'atr' | 'n'>, lookback = 250, minDistATR = 0.4): SRLevel[] {
  const { h, l, atr, n } = ctx;
  const start = Math.max(0, n - lookback);
  const piv = 3;
  const raw: { price: number; idx: number }[] = [];
  for (let i = start + piv; i < n - piv; i++) {
    let isH = true, isL = true;
    for (let k = 1; k <= piv; k++) {
      if (h[i - k] >= h[i] || h[i + k] >= h[i]) isH = false;
      if (l[i - k] <= l[i] || l[i + k] <= l[i]) isL = false;
      if (!isH && !isL) break;
    }
    if (isH) raw.push({ price: h[i], idx: i });
    if (isL) raw.push({ price: l[i], idx: i });
  }
  if (!raw.length) return [];
  raw.sort((a, b) => a.price - b.price);
  const a = atr[n - 1] || 1;
  const tol = minDistATR * a;
  const out: SRLevel[] = [];
  let curPrices: number[] = [];
  let curLast = -1;
  for (const r of raw) {
    if (!curPrices.length || r.price - curPrices[curPrices.length - 1] <= tol) {
      curPrices.push(r.price);
      curLast = Math.max(curLast, r.idx);
    } else {
      const avg = curPrices.reduce((s, x) => s + x, 0) / curPrices.length;
      out.push({ price: avg, touches: curPrices.length, lastIdx: curLast });
      curPrices = [r.price];
      curLast = r.idx;
    }
  }
  if (curPrices.length) {
    const avg = curPrices.reduce((s, x) => s + x, 0) / curPrices.length;
    out.push({ price: avg, touches: curPrices.length, lastIdx: curLast });
  }
  return out;
}

function buildContext(candles: Candle[]): Ctx {
  const n = candles.length;
  const o = new Array(n), h = new Array(n), l = new Array(n), c = new Array(n), v = new Array(n);
  let totalVol = 0;
  for (let i = 0; i < n; i++) {
    o[i] = candles[i].open; h[i] = candles[i].high;
    l[i] = candles[i].low;  c[i] = candles[i].close;
    v[i] = candles[i].volume ?? 0;
    totalVol += v[i];
  }
  const hasVolume = totalVol > 0;

  const body = new Array(n), range = new Array(n), upWick = new Array(n), loWick = new Array(n);
  const bodyPct = new Array(n), bodyAtr = new Array(n), rangeAtr = new Array(n);
  for (let i = 0; i < n; i++) {
    body[i] = Math.abs(c[i] - o[i]);
    range[i] = Math.max(1e-12, h[i] - l[i]);
    upWick[i] = h[i] - Math.max(o[i], c[i]);
    loWick[i] = Math.min(o[i], c[i]) - l[i];
    bodyPct[i] = body[i] / range[i];
  }

  // Wilder ATR(14)
  const atr = new Array(n).fill(0);
  const period = 14;
  let trSum = 0;
  for (let i = 0; i < n; i++) {
    const tr = i === 0
      ? range[i]
      : Math.max(h[i] - l[i], Math.abs(h[i] - c[i - 1]), Math.abs(l[i] - c[i - 1]));
    if (i < period) { trSum += tr; atr[i] = trSum / (i + 1); }
    else if (i === period) atr[i] = trSum / period;
    else atr[i] = (atr[i - 1] * (period - 1) + tr) / period;
  }
  for (let i = 0; i < n; i++) {
    const a = atr[i] || 1e-9;
    bodyAtr[i] = body[i] / a;
    rangeAtr[i] = range[i] / a;
  }

  const ema20 = ema(c, 20);
  const ema50 = ema(c, 50);
  const ema200 = ema(c, 200);

  // Volume SMA(20)
  const volMA = new Array(n).fill(0);
  const volRatio = new Array(n).fill(1);
  let vSum = 0;
  for (let i = 0; i < n; i++) {
    vSum += v[i];
    if (i >= 20) vSum -= v[i - 20];
    const denom = Math.min(i + 1, 20);
    volMA[i] = vSum / denom;
    volRatio[i] = volMA[i] > 0 ? v[i] / volMA[i] : 1;
  }

  // Vol regime
  const vol: Ctx['vol'] = new Array(n).fill('normal');
  const atrSMA = new Array(n).fill(0);
  let aSum = 0;
  for (let i = 0; i < n; i++) {
    aSum += atr[i];
    if (i >= 50) aSum -= atr[i - 50];
    atrSMA[i] = aSum / Math.min(i + 1, 50);
    const ratio = atrSMA[i] > 0 ? atr[i] / atrSMA[i] : 1;
    vol[i] = ratio < 0.7 ? 'low' : ratio > 1.4 ? 'high' : 'normal';
  }

  // Trend regime with maturity
  const trend: Ctx['trend'] = new Array(n).fill('range');
  const trendStrength = new Array(n).fill(0);
  const trendMaturity = new Array(n).fill(0);
  for (let i = 0; i < n; i++) {
    if (i < 12) continue;
    const start = i - 10, end = i - 1;
    let sumX = 0, sumY = 0, sumXY = 0, sumXX = 0, k = 0;
    for (let j = start; j <= end; j++) {
      const x = k++, y = c[j];
      sumX += x; sumY += y; sumXY += x * y; sumXX += x * x;
    }
    const m = (k * sumXY - sumX * sumY) / Math.max(1e-9, k * sumXX - sumX * sumX);
    const slopeNorm = m / Math.max(atr[end] || 1e-9, 1e-9);
    const slopeVote = slopeNorm > 0.10 ? 1 : slopeNorm < -0.10 ? -1 : 0;
    const emaVote = (c[end] > ema20[end] && ema20[end] > ema50[end]) ? 1
                  : (c[end] < ema20[end] && ema20[end] < ema50[end]) ? -1 : 0;
    let hh1 = -Infinity, hh2 = -Infinity, ll1 = Infinity, ll2 = Infinity;
    let hh1Idx = -1, ll1Idx = -1;
    for (let j = start; j <= end; j++) {
      if (h[j] >= hh1) { hh2 = hh1; hh1 = h[j]; hh1Idx = j; }
      else if (h[j] > hh2) hh2 = h[j];
      if (l[j] <= ll1) { ll2 = ll1; ll1 = l[j]; ll1Idx = j; }
      else if (l[j] < ll2) ll2 = l[j];
    }
    const swingVote = (hh1 > hh2 && ll1 > ll2 && hh1Idx > ll1Idx) ? 1
                    : (hh1 < hh2 && ll1 < ll2 && ll1Idx > hh1Idx) ? -1 : 0;
    const votes = [slopeVote, emaVote, swingVote];
    const up = votes.filter(x => x === 1).length;
    const dn = votes.filter(x => x === -1).length;
    if (up >= 2) trend[i] = 'uptrend';
    else if (dn >= 2) trend[i] = 'downtrend';
    else trend[i] = 'range';
    const agree = Math.max(up, dn) / 3;
    const mag = Math.min(1, Math.abs(slopeNorm) / 0.5);
    trendStrength[i] = Math.max(0, Math.min(1, agree * 0.7 + mag * 0.3));
    trendMaturity[i] = (trend[i] !== 'range' && trend[i] === trend[i - 1]) ? trendMaturity[i - 1] + 1 : 0;
  }

  // SR levels (computed once on full series, used at scoring time)
  const srLevels = buildSRLevels({ h, l, atr, n });

  // SMC-lite: liquidity sweep — bar that pierces a prior swing high/low by wick
  //           but closes back inside. Annotates a small window forward.
  const smcSweep: Ctx['smcSweep'] = new Array(n).fill(0);
  const piv = 3;
  for (let i = piv + 5; i < n - piv; i++) {
    // sweep high? find a swing high in (i-50, i-piv)
    for (let j = i - piv; j > Math.max(piv, i - 50); j--) {
      let isSwHi = true;
      for (let k = 1; k <= piv; k++) {
        if (h[j - k] >= h[j] || h[j + k] >= h[j]) { isSwHi = false; break; }
      }
      if (isSwHi && h[i] > h[j] && c[i] < h[j]) {
        for (let f = i; f < Math.min(n, i + 4); f++) if (smcSweep[f] === 0) smcSweep[f] = -1;
        break;
      }
    }
    for (let j = i - piv; j > Math.max(piv, i - 50); j--) {
      let isSwLo = true;
      for (let k = 1; k <= piv; k++) {
        if (l[j - k] <= l[j] || l[j + k] <= l[j]) { isSwLo = false; break; }
      }
      if (isSwLo && l[i] < l[j] && c[i] > l[j]) {
        for (let f = i; f < Math.min(n, i + 4); f++) if (smcSweep[f] === 0) smcSweep[f] = 1;
        break;
      }
    }
  }

  // Order Block proxy: last opposite-color candle before an impulse move
  // (≥1.5 ATR over next 3 bars). Unmitigated within next 30 bars.
  const smcOB: Ctx['smcOB'] = new Array(n).fill(0);
  for (let i = 2; i < n - 4; i++) {
    const impulseUp = c[i + 3] - c[i] > 1.5 * (atr[i] || 1e-9);
    const impulseDn = c[i] - c[i + 3] > 1.5 * (atr[i] || 1e-9);
    if (impulseUp && c[i] < o[i]) {
      // bullish OB candidate = this bearish candle at i; check unmitigated
      const obHigh = Math.max(o[i], c[i]);
      let mitigated = false;
      for (let k = i + 4; k < Math.min(n, i + 34); k++) {
        if (l[k] < o[i]) { mitigated = true; break; }
        if (l[k] <= obHigh) {
          // price tagged the OB — annotate forward 3 bars
          for (let f = k; f < Math.min(n, k + 3); f++) if (smcOB[f] === 0) smcOB[f] = 1;
          break;
        }
      }
      void mitigated;
    }
    if (impulseDn && c[i] > o[i]) {
      const obLow = Math.min(o[i], c[i]);
      for (let k = i + 4; k < Math.min(n, i + 34); k++) {
        if (h[k] > o[i]) break;
        if (h[k] >= obLow) {
          for (let f = k; f < Math.min(n, k + 3); f++) if (smcOB[f] === 0) smcOB[f] = -1;
          break;
        }
      }
    }
  }

  // MTF proxy: agreement of EMA50 vs EMA200 + slope of EMA200 over 10 bars
  const mtfDir: Ctx['mtfDir'] = new Array(n).fill(0);
  for (let i = 10; i < n; i++) {
    const slope = ema200[i] - ema200[i - 10];
    const stackUp = ema50[i] > ema200[i] && slope > 0;
    const stackDn = ema50[i] < ema200[i] && slope < 0;
    mtfDir[i] = stackUp ? 1 : stackDn ? -1 : 0;
  }

  return {
    n, o, h, l, c, v,
    body, range, upWick, loWick, bodyPct, bodyAtr, rangeAtr,
    atr, atrSMA, ema20, ema50, ema200,
    volMA, volRatio, hasVolume,
    trend, trendStrength, trendMaturity, vol,
    srLevels, smcSweep, smcOB, mtfDir,
  };
}

// ---------- Pattern catalog --------------------------------------------------

const PRIORITY: Record<string, number> = {
  AbBabyBull: 100, AbBabyBear: 100,
  MStar: 95, EStar: 95,
  '3WS': 92, '3BC': 92,
  KickBull: 88, KickBear: 88,
  '3OU': 80, '3OD': 80,
  '3IU': 78, '3ID': 78,
  BEng: 72, SEng: 72,
  Pierce: 68, DCC: 68,
  Hammer: 60, ShootStar: 60, InvHammer: 60, HangMan: 60,
  TweezBot: 55, TweezTop: 55,
  Harami: 50, HaramiX: 50,
  Spin: 30,
  Doji: 20, DragDoji: 20, GravDoji: 20,
};

const TIER_OF_CODE: Record<string, 'P1' | 'P2' | 'P3'> = {
  MStar: 'P1', EStar: 'P1', '3WS': 'P1', '3BC': 'P1',
  BEng: 'P1', SEng: 'P1', Hammer: 'P1', ShootStar: 'P1',
  AbBabyBull: 'P1', AbBabyBear: 'P1', KickBull: 'P1', KickBear: 'P1',
  Harami: 'P2', HaramiX: 'P2', TweezBot: 'P2', TweezTop: 'P2',
  Pierce: 'P2', DCC: 'P2', InvHammer: 'P2', HangMan: 'P2',
  '3OU': 'P2', '3OD': 'P2', '3IU': 'P2', '3ID': 'P2',
  Doji: 'P3', DragDoji: 'P3', GravDoji: 'P3', Spin: 'P3',
};

const FULL_NAME: Record<string, string> = {
  AbBabyBull: 'Bullish Abandoned Baby', AbBabyBear: 'Bearish Abandoned Baby',
  MStar: 'Morning Star', EStar: 'Evening Star',
  '3WS': 'Three White Soldiers', '3BC': 'Three Black Crows',
  KickBull: 'Bullish Kicker', KickBear: 'Bearish Kicker',
  '3OU': 'Three Outside Up', '3OD': 'Three Outside Down',
  '3IU': 'Three Inside Up', '3ID': 'Three Inside Down',
  BEng: 'Bullish Engulfing', SEng: 'Bearish Engulfing',
  Pierce: 'Piercing Line', DCC: 'Dark Cloud Cover',
  Hammer: 'Hammer', ShootStar: 'Shooting Star',
  InvHammer: 'Inverted Hammer', HangMan: 'Hanging Man',
  TweezBot: 'Tweezer Bottom', TweezTop: 'Tweezer Top',
  Harami: 'Harami', HaramiX: 'Harami Cross', Spin: 'Spinning Top',
  Doji: 'Doji', DragDoji: 'Dragonfly Doji', GravDoji: 'Gravestone Doji',
};

const NEEDS_UP: ReadonlySet<string> = new Set([
  'EStar','3BC','KickBear','3OD','3ID','SEng','DCC','ShootStar','HangMan','TweezTop','AbBabyBear',
]);
const NEEDS_DOWN: ReadonlySet<string> = new Set([
  'MStar','3WS','KickBull','3OU','3IU','BEng','Pierce','Hammer','InvHammer','TweezBot','AbBabyBull',
]);
const FLEXIBLE_CONTEXT: ReadonlySet<string> = new Set([
  'MStar','EStar','3WS','3BC','KickBull','KickBear','3OU','3OD','3IU','3ID',
  'BEng','SEng','Pierce','DCC','TweezBot','TweezTop','AbBabyBull','AbBabyBear',
]);
const CONTINUATION_OK: ReadonlySet<string> = new Set([
  '3WS','3BC','KickBull','KickBear','3OU','3OD',
]);
const MIN_TREND_STRENGTH: Record<string, number> = { Harami: 0.30, HaramiX: 0.30 };
const DEFAULT_TREND_STRENGTH = 0.35;

const DIRECTION: Record<string, Direction> = {};
['MStar','3WS','KickBull','3OU','3IU','BEng','Pierce','Hammer','InvHammer','TweezBot','AbBabyBull']
  .forEach(k => DIRECTION[k] = 'bullish');
['EStar','3BC','KickBear','3OD','3ID','SEng','DCC','ShootStar','HangMan','TweezTop','AbBabyBear']
  .forEach(k => DIRECTION[k] = 'bearish');
['Harami','HaramiX','Spin','Doji','DragDoji','GravDoji'].forEach(k => DIRECTION[k] = 'neutral');

// ---------- Raw detectors (unchanged shape logic) ----------------------------

interface Raw {
  code: string;
  bars: number[];
  anchor: number;
  reasons: string[];
  patternQuality?: number;
  patternCompletion?: number;
}

function midOC(o: number, c: number) { return (o + c) / 2; }

function rawDetect(ctx: Ctx): Raw[] {
  const out: Raw[] = [];
  const { o, h, l, c, body, range, upWick, loWick, bodyPct, bodyAtr, rangeAtr } = ctx;
  const isUp = (i: number) => c[i] > o[i];
  const isDn = (i: number) => c[i] < o[i];

  for (let i = 0; i < ctx.n; i++) {
    if (bodyPct[i] <= 0.05 && rangeAtr[i] >= 0.6) {
      const isDragon = upWick[i] / range[i] <= 0.05;
      const isGrave  = loWick[i] / range[i] <= 0.05;
      const code = isDragon ? 'DragDoji' : isGrave ? 'GravDoji' : 'Doji';
      out.push({ code, bars: [i], anchor: i,
        reasons: [`Body ${(bodyPct[i]*100).toFixed(1)}% of range`, `Range ${rangeAtr[i].toFixed(2)}× ATR`],
        patternQuality: 1 - bodyPct[i] / 0.05 * 0.3 });
    }
    if (bodyPct[i] <= 0.30 && upWick[i] >= body[i] && loWick[i] >= body[i] && rangeAtr[i] >= 0.6) {
      out.push({ code: 'Spin', bars: [i], anchor: i,
        reasons: [`Small body (${(bodyPct[i]*100).toFixed(0)}%)`, 'Wicks on both sides'],
        patternQuality: 0.5 });
    }

    const upperThird = c[i] >= l[i] + range[i] * 2 / 3;
    const lowerThird = c[i] <= l[i] + range[i] / 3;
    if (loWick[i] >= 2 * body[i] && upWick[i] <= 0.25 * body[i] && bodyPct[i] <= 0.35 && rangeAtr[i] >= 0.8 && upperThird) {
      const q = Math.min(1, loWick[i] / (3 * Math.max(body[i], 1e-9)));
      out.push({ code: 'Hammer',  bars: [i], anchor: i, reasons: ['Long lower wick ≥ 2× body', 'Closed in upper third'], patternQuality: q });
      out.push({ code: 'HangMan', bars: [i], anchor: i, reasons: ['Long lower wick ≥ 2× body', 'Closed in upper third'], patternQuality: q });
    }
    if (upWick[i] >= 2 * body[i] && loWick[i] <= 0.25 * body[i] && bodyPct[i] <= 0.35 && rangeAtr[i] >= 0.8 && lowerThird) {
      const q = Math.min(1, upWick[i] / (3 * Math.max(body[i], 1e-9)));
      out.push({ code: 'InvHammer', bars: [i], anchor: i, reasons: ['Long upper wick ≥ 2× body', 'Closed in lower third'], patternQuality: q });
      out.push({ code: 'ShootStar', bars: [i], anchor: i, reasons: ['Long upper wick ≥ 2× body', 'Closed in lower third'], patternQuality: q });
    }

    if (i >= 1) {
      const p = i - 1;
      if (isDn(p) && isUp(i) && bodyAtr[p] >= 0.25 && body[i] >= 1.3 * body[p] && o[i] <= c[p] && c[i] >= o[p]) {
        const ratio = body[i] / Math.max(body[p], 1e-9);
        out.push({ code: 'BEng', bars: [p, i], anchor: i,
          reasons: [`Engulfs prior body ${ratio.toFixed(2)}×`, 'After bearish candle'],
          patternQuality: Math.min(1, (ratio - 1.3) / 0.7 + 0.5) });
      }
      if (isUp(p) && isDn(i) && bodyAtr[p] >= 0.25 && body[i] >= 1.3 * body[p] && o[i] >= c[p] && c[i] <= o[p]) {
        const ratio = body[i] / Math.max(body[p], 1e-9);
        out.push({ code: 'SEng', bars: [p, i], anchor: i,
          reasons: [`Engulfs prior body ${ratio.toFixed(2)}×`, 'After bullish candle'],
          patternQuality: Math.min(1, (ratio - 1.3) / 0.7 + 0.5) });
      }
      if (isDn(p) && isUp(i) && bodyAtr[p] >= 0.6 && o[i] < c[p] && c[i] > midOC(o[p], c[p]) && c[i] < o[p]) {
        const depth = (c[i] - midOC(o[p], c[p])) / Math.max(body[p], 1e-9);
        out.push({ code: 'Pierce', bars: [p, i], anchor: i,
          reasons: ['Opened below prior close', `Closed ${(50 + depth*50).toFixed(0)}% into prior body`],
          patternQuality: Math.min(1, 0.5 + depth), patternCompletion: Math.min(1, 0.5 + depth) });
      }
      if (isUp(p) && isDn(i) && bodyAtr[p] >= 0.6 && o[i] > c[p] && c[i] < midOC(o[p], c[p]) && c[i] > o[p]) {
        const depth = (midOC(o[p], c[p]) - c[i]) / Math.max(body[p], 1e-9);
        out.push({ code: 'DCC', bars: [p, i], anchor: i,
          reasons: ['Opened above prior close', `Closed ${(50 + depth*50).toFixed(0)}% into prior body`],
          patternQuality: Math.min(1, 0.5 + depth), patternCompletion: Math.min(1, 0.5 + depth) });
      }
      if (isDn(p) && isUp(i) && bodyAtr[p] >= 0.5 && bodyAtr[i] >= 0.6 && o[i] > o[p]) {
        out.push({ code: 'KickBull', bars: [p, i], anchor: i,
          reasons: ['Gapped above prior open', 'Strong bullish body'],
          patternQuality: Math.min(1, (o[i] - o[p]) / Math.max(ctx.atr[i], 1e-9)) });
      }
      if (isUp(p) && isDn(i) && bodyAtr[p] >= 0.5 && bodyAtr[i] >= 0.6 && o[i] < o[p]) {
        out.push({ code: 'KickBear', bars: [p, i], anchor: i,
          reasons: ['Gapped below prior open', 'Strong bearish body'],
          patternQuality: Math.min(1, (o[p] - o[i]) / Math.max(ctx.atr[i], 1e-9)) });
      }
      if (Math.abs(l[p] - l[i]) <= 0.1 * ctx.atr[i] && isDn(p) && isUp(i)) {
        out.push({ code: 'TweezBot', bars: [p, i], anchor: i, reasons: ['Matching lows', 'Reversal color'], patternQuality: 0.6 });
      }
      if (Math.abs(h[p] - h[i]) <= 0.1 * ctx.atr[i] && isUp(p) && isDn(i)) {
        out.push({ code: 'TweezTop', bars: [p, i], anchor: i, reasons: ['Matching highs', 'Reversal color'], patternQuality: 0.6 });
      }
      const c1Hi = Math.max(o[p], c[p]), c1Lo = Math.min(o[p], c[p]);
      const c2Hi = Math.max(o[i], c[i]), c2Lo = Math.min(o[i], c[i]);
      if (c2Hi < c1Hi && c2Lo > c1Lo && body[i] <= 0.5 * body[p] && body[p] > 0) {
        const oppositeColor = (isUp(p) && isDn(i)) || (isDn(p) && isUp(i));
        if (oppositeColor) {
          const isCross = bodyPct[i] <= 0.05;
          out.push({ code: isCross ? 'HaramiX' : 'Harami', bars: [p, i], anchor: i,
            reasons: ['Body inside prior body', isCross ? 'C2 is doji' : `C2 body ${(body[i]/body[p]*100).toFixed(0)}% of C1`],
            patternQuality: 1 - body[i] / Math.max(body[p], 1e-9) });
        }
      }
    }

    if (i >= 2) {
      const p2 = i - 2, p1 = i - 1;
      if (isDn(p2) && bodyAtr[p2] >= 0.6 && bodyAtr[p1] <= 0.25 && isUp(i) && bodyAtr[i] >= 0.6) {
        const midOfC1 = midOC(o[p2], c[p2]);
        if (c[i] >= midOfC1) {
          const overlap = Math.max(o[p1], c[p1]) < c[p2] ? 1 : 0.5;
          const depth = (c[i] - midOfC1) / Math.max(body[p2], 1e-9);
          out.push({ code: 'MStar', bars: [p2, p1, i], anchor: i,
            reasons: ['Bearish C1 strong', 'Indecision C2', `C3 closed ${(50 + Math.min(depth,1)*50).toFixed(0)}% into C1`],
            patternQuality: Math.min(1, 0.5 + 0.5 * overlap),
            patternCompletion: Math.max(0, Math.min(1, depth)) });
          if (h[p1] < Math.min(l[p2], l[i]) && bodyPct[p1] <= 0.1) {
            out.push({ code: 'AbBabyBull', bars: [p2, p1, i], anchor: i,
              reasons: ['True gap on both sides of doji', 'Doji middle bar'],
              patternQuality: 1, patternCompletion: 1 });
          }
        }
      }
      if (isUp(p2) && bodyAtr[p2] >= 0.6 && bodyAtr[p1] <= 0.25 && isDn(i) && bodyAtr[i] >= 0.6) {
        const midOfC1 = midOC(o[p2], c[p2]);
        if (c[i] <= midOfC1) {
          const overlap = Math.min(o[p1], c[p1]) > c[p2] ? 1 : 0.5;
          const depth = (midOfC1 - c[i]) / Math.max(body[p2], 1e-9);
          out.push({ code: 'EStar', bars: [p2, p1, i], anchor: i,
            reasons: ['Bullish C1 strong', 'Indecision C2', `C3 closed ${(50 + Math.min(depth,1)*50).toFixed(0)}% into C1`],
            patternQuality: Math.min(1, 0.5 + 0.5 * overlap),
            patternCompletion: Math.max(0, Math.min(1, depth)) });
          if (l[p1] > Math.max(h[p2], h[i]) && bodyPct[p1] <= 0.1) {
            out.push({ code: 'AbBabyBear', bars: [p2, p1, i], anchor: i,
              reasons: ['True gap on both sides of doji', 'Doji middle bar'],
              patternQuality: 1, patternCompletion: 1 });
          }
        }
      }
      if (isUp(p2) && isUp(p1) && isUp(i) &&
          bodyAtr[p2] >= 0.6 && bodyAtr[p1] >= 0.6 && bodyAtr[i] >= 0.6 &&
          bodyPct[p2] >= 0.6 && bodyPct[p1] >= 0.6 && bodyPct[i] >= 0.6 &&
          c[p2] < c[p1] && c[p1] < c[i] &&
          o[p1] >= Math.min(o[p2], c[p2]) && o[p1] <= Math.max(o[p2], c[p2]) &&
          o[i]  >= Math.min(o[p1], c[p1]) && o[i]  <= Math.max(o[p1], c[p1]) &&
          (upWick[p2]/range[p2]) <= 0.3 && (upWick[p1]/range[p1]) <= 0.3 && (upWick[i]/range[i]) <= 0.3) {
        const q = (bodyPct[p2] + bodyPct[p1] + bodyPct[i]) / 3;
        out.push({ code: '3WS', bars: [p2, p1, i], anchor: i,
          reasons: ['Three rising bullish closes', 'Healthy bodies'], patternQuality: q, patternCompletion: 1 });
      }
      if (isDn(p2) && isDn(p1) && isDn(i) &&
          bodyAtr[p2] >= 0.6 && bodyAtr[p1] >= 0.6 && bodyAtr[i] >= 0.6 &&
          bodyPct[p2] >= 0.6 && bodyPct[p1] >= 0.6 && bodyPct[i] >= 0.6 &&
          c[p2] > c[p1] && c[p1] > c[i] &&
          o[p1] >= Math.min(o[p2], c[p2]) && o[p1] <= Math.max(o[p2], c[p2]) &&
          o[i]  >= Math.min(o[p1], c[p1]) && o[i]  <= Math.max(o[p1], c[p1]) &&
          (loWick[p2]/range[p2]) <= 0.3 && (loWick[p1]/range[p1]) <= 0.3 && (loWick[i]/range[i]) <= 0.3) {
        const q = (bodyPct[p2] + bodyPct[p1] + bodyPct[i]) / 3;
        out.push({ code: '3BC', bars: [p2, p1, i], anchor: i,
          reasons: ['Three falling bearish closes', 'Healthy bodies'], patternQuality: q, patternCompletion: 1 });
      }
      {
        const c1Hi = Math.max(o[p2], c[p2]), c1Lo = Math.min(o[p2], c[p2]);
        const c2Hi = Math.max(o[p1], c[p1]), c2Lo = Math.min(o[p1], c[p1]);
        if (isDn(p2) && bodyAtr[p2] >= 0.6 && isUp(p1) && c2Hi < c1Hi && c2Lo > c1Lo && isUp(i) && c[i] > o[p2]) {
          out.push({ code: '3IU', bars: [p2, p1, i], anchor: i,
            reasons: ['Bullish harami inside C1', 'C3 closed above C1 open'],
            patternQuality: 0.75, patternCompletion: Math.min(1, (c[i] - o[p2]) / Math.max(body[p2], 1e-9)) });
        }
        if (isUp(p2) && bodyAtr[p2] >= 0.6 && isDn(p1) && c2Hi < c1Hi && c2Lo > c1Lo && isDn(i) && c[i] < o[p2]) {
          out.push({ code: '3ID', bars: [p2, p1, i], anchor: i,
            reasons: ['Bearish harami inside C1', 'C3 closed below C1 open'],
            patternQuality: 0.75, patternCompletion: Math.min(1, (o[p2] - c[i]) / Math.max(body[p2], 1e-9)) });
        }
      }
      if (isDn(p2) && isUp(p1) && body[p1] >= 1.3 * body[p2] && o[p1] <= c[p2] && c[p1] >= o[p2] && isUp(i) && c[i] > c[p1]) {
        out.push({ code: '3OU', bars: [p2, p1, i], anchor: i,
          reasons: ['Bullish engulfing on C1-C2', 'C3 closed higher'], patternQuality: 0.8, patternCompletion: 1 });
      }
      if (isUp(p2) && isDn(p1) && body[p1] >= 1.3 * body[p2] && o[p1] >= c[p2] && c[p1] <= o[p2] && isDn(i) && c[i] < c[p1]) {
        out.push({ code: '3OD', bars: [p2, p1, i], anchor: i,
          reasons: ['Bearish engulfing on C1-C2', 'C3 closed lower'], patternQuality: 0.8, patternCompletion: 1 });
      }
    }
  }
  return out;
}

// ---------- Gates ------------------------------------------------------------

function passesTrend(ctx: Ctx, r: Raw): boolean {
  const anchor = r.anchor;
  const t = ctx.trend[anchor];
  const ts = ctx.trendStrength[anchor];
  const min = MIN_TREND_STRENGTH[r.code] ?? DEFAULT_TREND_STRENGTH;
  const needsDown = NEEDS_DOWN.has(r.code);
  const needsUp = NEEDS_UP.has(r.code);
  if (needsDown || needsUp) {
    const expected = needsDown ? 'downtrend' : 'uptrend';
    const opposite = needsDown ? 'uptrend' : 'downtrend';
    if (t === expected && ts >= min) return true;
    const q = r.patternQuality ?? 0.6;
    const completion = r.patternCompletion ?? (r.bars.length >= 3 ? 0.6 : 0.7);
    const strongPattern = q >= 0.62 && completion >= 0.50;
    const continuationContext = CONTINUATION_OK.has(r.code) && t === opposite && ts >= 0.25;
    const uncertainContext = t === 'range' || ts < 0.45;
    if (FLEXIBLE_CONTEXT.has(r.code) && strongPattern && (uncertainContext || continuationContext)) return true;
    return false;
  }
  if (r.code === 'Harami' || r.code === 'HaramiX') return t !== 'range' && ts >= min;
  return true;
}

function passesFP(ctx: Ctx, r: Raw): boolean {
  const a = r.anchor;
  if (ctx.rangeAtr[a] < 0.4) return false;
  if (ctx.c[a] > 0 && ctx.atr[a] / ctx.c[a] < 0.0005) return false;
  if (r.bars.length >= 2) {
    const lo = Math.min(...r.bars.map(i => ctx.l[i]));
    const hi = Math.max(...r.bars.map(i => ctx.h[i]));
    if ((hi - lo) < 0.8 * ctx.atr[a]) return false;
  }
  if (r.bars.length === 3) {
    if (ctx.bodyAtr[a] < 0.5 &&
        ['MStar','EStar','3IU','3ID','3OU','3OD','3WS','3BC','AbBabyBull','AbBabyBear'].includes(r.code))
      return false;
  }
  return true;
}

// ---------- Dual scoring -----------------------------------------------------

function clamp01(x: number) { return Math.max(0, Math.min(1, x)); }
function clamp(x: number, lo: number, hi: number) { return Math.max(lo, Math.min(hi, x)); }

interface ScoreOut {
  confidence: number;
  relevance: number;
  factors: PatternHit['factors'];
  ctxBucket: string;
  insight: string;
  invalidation: number;
}

function nearestSRSide(ctx: Ctx, a: number, dir: Direction): { dist: number; touches: number; price: number } | null {
  if (!ctx.srLevels.length) return null;
  const refLo = ctx.l[a], refHi = ctx.h[a];
  let best: SRLevel | null = null;
  let bestDist = Infinity;
  for (const lv of ctx.srLevels) {
    // For bullish, want support BELOW or AT current bar (price level near low)
    // For bearish, want resistance ABOVE or AT (level near high)
    if (dir === 'bullish' && lv.price > refHi) continue;
    if (dir === 'bearish' && lv.price < refLo) continue;
    const d = dir === 'bullish' ? Math.abs(refLo - lv.price) : Math.abs(refHi - lv.price);
    if (d < bestDist) { bestDist = d; best = lv; }
  }
  if (!best) return null;
  return { dist: bestDist / Math.max(ctx.atr[a], 1e-9), touches: best.touches, price: best.price };
}

function scorePattern(ctx: Ctx, r: Raw): ScoreOut {
  const a = r.anchor;
  const dir = DIRECTION[r.code];

  // 1) Quality (geometry / completion blended)
  const quality = clamp01((r.patternQuality ?? 0.6) * 0.6 + (r.patternCompletion ?? 0.6) * 0.4);

  // 2) Trend context
  const t = ctx.trend[a];
  const ts = ctx.trendStrength[a];
  const maturity = ctx.trendMaturity[a];
  let trendF = 0.5;
  if (dir === 'bullish' && t === 'downtrend') trendF = clamp01(0.5 + 0.5 * ts + Math.min(0.2, maturity / 100));
  else if (dir === 'bearish' && t === 'uptrend') trendF = clamp01(0.5 + 0.5 * ts + Math.min(0.2, maturity / 100));
  else if (CONTINUATION_OK.has(r.code) && dir === 'bullish' && t === 'uptrend') trendF = clamp01(0.5 + 0.4 * ts);
  else if (CONTINUATION_OK.has(r.code) && dir === 'bearish' && t === 'downtrend') trendF = clamp01(0.5 + 0.4 * ts);
  else if (t === 'range') trendF = 0.4;
  else if (dir !== 'neutral') trendF = 0.25;

  // 3) Structure context — SMC-lite (OB + sweep)
  const sweep = ctx.smcSweep[a];
  const ob = ctx.smcOB[a];
  let structureF = 0.35;
  if ((dir === 'bullish' && sweep === 1) || (dir === 'bearish' && sweep === -1)) structureF += 0.35;
  if ((dir === 'bullish' && ob === 1)    || (dir === 'bearish' && ob === -1))    structureF += 0.40;
  structureF = clamp01(structureF);

  // 4) S/R context — nearness (ATR units) × touch strength
  const srHit = nearestSRSide(ctx, a, dir);
  let srF = 0.3, srPhrase = 'no significant S/R nearby';
  if (srHit) {
    const proximity = clamp01(1 - srHit.dist / 1.5);                  // ≤1.5 ATR
    const strength = clamp01((srHit.touches - 1) / 4);                // 2 touches = 0.25, 5+ = 1
    srF = clamp01(0.35 + 0.5 * proximity + 0.3 * strength) ;
    if (proximity > 0.3) {
      srPhrase = `${dir === 'bullish' ? 'support' : 'resistance'} at ${srHit.price.toFixed(2)} (${srHit.touches} touches)`;
    }
  }

  // 5) Volume context
  let volF = 0.5;
  let volPhrase = 'volume unknown';
  if (ctx.hasVolume) {
    const ratio = ctx.volRatio[a];
    volF = clamp01((ratio - 0.7) / 1.5);
    volPhrase = ratio >= 2 ? `volume spike (${ratio.toFixed(1)}× avg)`
              : ratio >= 1.3 ? `above-average volume (${ratio.toFixed(1)}×)`
              : ratio >= 0.7 ? 'normal volume'
              : 'low volume';
  }

  // 6) MTF
  const mtf = ctx.mtfDir[a];
  let mtfF = 0.5;
  if (dir === 'bullish') mtfF = mtf === 1 ? 1 : mtf === -1 ? 0.15 : 0.5;
  else if (dir === 'bearish') mtfF = mtf === -1 ? 1 : mtf === 1 ? 0.15 : 0.5;
  const mtfPhrase = mtf === 0 ? 'HTF trend neutral' : (mtf === (dir === 'bullish' ? 1 : -1) ? 'HTF trend aligned' : 'opposes HTF trend');

  // === Confidence (spec §4.1): quality 30, trend 20, sr 15, structure 15, vol 10, mtf 10
  let confidence = 0.30 * quality + 0.20 * trendF + 0.15 * srF + 0.15 * structureF + 0.10 * volF + 0.10 * mtfF;

  // === Trading Relevance (spec §4.2): structure 25, sr 25, trend 15, mtf 15, vol 10, tier 10
  const tierWeight = TIER_OF_CODE[r.code] === 'P1' ? 1 : TIER_OF_CODE[r.code] === 'P2' ? 0.65 : 0.3;
  let relevance = 0.25 * structureF + 0.25 * srF + 0.15 * trendF + 0.15 * mtfF + 0.10 * volF + 0.10 * tierWeight;

  // SMC stacking boosts (§5) before clamping
  let cBoost = 0, rBoost = 0;
  if (dir !== 'neutral') {
    if (ob === (dir === 'bullish' ? 1 : -1)) { cBoost += 0.12; rBoost += 0.18; }
    if (sweep === (dir === 'bullish' ? 1 : -1)) { cBoost += 0.10; rBoost += 0.15; }
    if (srHit && srHit.dist <= 0.5 && srHit.touches >= 3) { cBoost += 0.05; rBoost += 0.08; }
    const opposesHTF = mtf !== 0 && mtf !== (dir === 'bullish' ? 1 : -1);
    if (opposesHTF && ob === 0 && sweep === 0) { cBoost -= 0.15; rBoost -= 0.25; }
    if (!srHit && ob === 0 && sweep === 0 && t === 'range') { cBoost -= 0.10; rBoost -= 0.20; }
  }
  cBoost = clamp(cBoost, -0.25, 0.25);
  rBoost = clamp(rBoost, -0.35, 0.35);
  confidence += cBoost;
  relevance += rBoost;

  // Relevance multipliers
  if (dir === 'neutral') relevance *= (t === 'range' ? 0.3 : 0.5);

  // Historical edge (rolling localStorage)
  const ctxBucket = `${t}|${ob !== 0 ? 'ob' : sweep !== 0 ? 'sw' : (srHit && srHit.dist <= 1 ? 'sr' : 'open')}`;
  const edge = getHistoricalEdge(r.code, ctxBucket);
  relevance *= edge;

  confidence = Math.round(clamp01(confidence) * 100);
  relevance = Math.round(clamp01(relevance) * 100);

  // Invalidation level
  let invalidation = 0;
  if (dir === 'bullish') invalidation = Math.min(...r.bars.map(i => ctx.l[i]));
  else if (dir === 'bearish') invalidation = Math.max(...r.bars.map(i => ctx.h[i]));
  else invalidation = ctx.c[a];

  // Insight phrase
  const phrases: string[] = [];
  if (sweep === (dir === 'bullish' ? 1 : -1)) phrases.push(`${dir === 'bullish' ? 'sellside' : 'buyside'} liquidity sweep`);
  if (ob === (dir === 'bullish' ? 1 : -1)) phrases.push(`inside ${dir === 'bullish' ? 'bullish' : 'bearish'} order block`);
  if (srHit && srHit.dist <= 1) phrases.push(`at ${srPhrase}`);
  phrases.push(mtfPhrase);
  if (ctx.hasVolume) phrases.push(volPhrase);
  const insight = phrases.length
    ? `${FULL_NAME[r.code]} — ${phrases.join('; ')}. Observational ${dir} bias.`
    : `${FULL_NAME[r.code]} — ${t} context, ${dir} bias. Observational only.`;

  return {
    confidence, relevance,
    factors: { quality, trend: trendF, structure: structureF, sr: srF, volume: volF, mtf: mtfF },
    ctxBucket, insight, invalidation,
  };
}

function reliabilityOf(confidence: number, relevance: number): Reliability {
  const m = Math.min(confidence, relevance);
  return m >= 85 ? 'Very Strong' : m >= 70 ? 'Strong' : m >= 55 ? 'Moderate' : 'Weak';
}

// ---------- Hierarchy + conflict --------------------------------------------

function suppressHierarchy(hits: PatternHit[]): PatternHit[] {
  const sorted = [...hits].sort((a, b) => b.priority - a.priority || b.confidence - a.confidence);
  const claimed = new Map<number, number>();
  const kept: PatternHit[] = [];
  for (const h of sorted) {
    let blocked = false;
    for (const b of h.bars) {
      const cp = claimed.get(b);
      if (cp !== undefined && cp > h.priority) { blocked = true; break; }
    }
    if (blocked) continue;
    kept.push(h);
    for (const b of h.bars) {
      const ex = claimed.get(b);
      if (ex === undefined || h.priority > ex) claimed.set(b, h.priority);
    }
  }
  return kept;
}

function resolveConflicts(hits: PatternHit[]): PatternHit[] {
  const byPri = new Map<number, PatternHit[]>();
  for (const h of hits) {
    const arr = byPri.get(h.priority) ?? [];
    arr.push(h); byPri.set(h.priority, arr);
  }
  const survivors: PatternHit[] = [];
  for (const [, group] of byPri) {
    const sorted = [...group].sort((a, b) => {
      if (b.relevance !== a.relevance) return b.relevance - a.relevance;
      if (b.confidence !== a.confidence) return b.confidence - a.confidence;
      if (b.bars.length !== a.bars.length) return b.bars.length - a.bars.length;
      return b.anchor - a.anchor;
    });
    const used = new Set<number>();
    for (const h of sorted) {
      if (h.bars.some(b => used.has(b))) continue;
      survivors.push(h);
      h.bars.forEach(b => used.add(b));
    }
  }
  const seen = new Set<number>();
  const ordered = survivors.sort((a, b) => b.priority - a.priority || b.relevance - a.relevance);
  const final: PatternHit[] = [];
  for (const h of ordered) {
    if (h.bars.some(b => seen.has(b))) continue;
    final.push(h);
    h.bars.forEach(b => seen.add(b));
  }
  return final;
}

// ---------- Preset filter ---------------------------------------------------

interface PresetCfg {
  minConfidence: number;
  minRelevance: number;
  maxVisible: number;
  hideTiers: Set<'P1' | 'P2' | 'P3'>;
}

const PRESETS: Record<Preset, PresetCfg> = {
  balanced: { minConfidence: 70, minRelevance: 75, maxVisible: 8,  hideTiers: new Set(['P3']) },
  standard: { minConfidence: 55, minRelevance: 60, maxVisible: 14, hideTiers: new Set(['P3']) },
  advanced: { minConfidence: 40, minRelevance: 40, maxVisible: 24, hideTiers: new Set() },
};

function applyPreset(hits: PatternHit[], preset: Preset, maxVisibleOverride?: number): PatternHit[] {
  const cfg = PRESETS[preset];
  let filtered = hits.filter(h =>
    h.confidence >= cfg.minConfidence &&
    h.relevance >= cfg.minRelevance &&
    !cfg.hideTiers.has(h.tier),
  );
  // Balanced: never show isolated Dojis/Spinning Tops on chart
  if (preset === 'balanced') {
    filtered = filtered.filter(h => !['Doji','DragDoji','GravDoji','Spin'].includes(h.code));
  }
  const cap = maxVisibleOverride ?? cfg.maxVisible;
  if (filtered.length <= cap) return filtered;
  // Recency-weighted within viewport-relevant window
  const latest = Math.max(...filtered.map(h => h.anchor));
  const recentWin = preset === 'balanced' ? 200 : 320;
  const recent = filtered.filter(h => latest - h.anchor <= recentWin);
  const pool = recent.length >= Math.ceil(cap * 0.6) ? recent : filtered;
  return [...pool]
    .sort((a, b) => b.relevance - a.relevance || b.confidence - a.confidence || b.anchor - a.anchor)
    .slice(0, cap);
}

// ---------- Public API ------------------------------------------------------

export function detectPatternHits(candles: Candle[], opts: DetectOptions = {}): PatternHit[] {
  if (!candles || candles.length < 3) return [];
  const ctx = buildContext(candles);
  const raws = rawDetect(ctx);

  const hits: PatternHit[] = [];
  for (const r of raws) {
    if (!passesTrend(ctx, r)) continue;
    if (!passesFP(ctx, r)) continue;
    const s = scorePattern(ctx, r);
    const provisional = !!opts.isLiveLastBar && r.anchor === ctx.n - 1;
    hits.push({
      id: `${r.code}@${r.anchor}`,
      name: FULL_NAME[r.code] ?? r.code,
      code: r.code,
      priority: PRIORITY[r.code] ?? 10,
      tier: TIER_OF_CODE[r.code] ?? 'P3',
      bars: r.bars.slice().sort((a, b) => a - b),
      anchor: r.anchor,
      direction: DIRECTION[r.code] ?? 'neutral',
      confidence: s.confidence,
      relevance: s.relevance,
      reliability: reliabilityOf(s.confidence, s.relevance),
      reasons: r.reasons,
      insight: s.insight,
      factors: s.factors,
      ctxBucket: s.ctxBucket,
      invalidation: s.invalidation,
      provisional,
    });
  }

  const suppressed = suppressHierarchy(hits);
  const resolved = resolveConflicts(suppressed);
  return applyPreset(resolved, opts.preset ?? 'balanced', opts.maxVisible);
}

// Backward-compatible marker output. Labels use full human-readable names
// (e.g. "Bullish Engulfing", never internal codes like "BEng").
export function detectCandlestickPatterns(candles: Candle[]): SeriesMarker<Time>[] {
  const hits = detectPatternHits(candles, { preset: 'balanced' });
  return hits.map(h => {
    const bullish = h.direction === 'bullish';
    const bearish = h.direction === 'bearish';
    const glyph = h.reliability === 'Very Strong' ? '★ '
                : h.reliability === 'Strong' ? '● '
                : '○ ';
    const text = `${glyph}${h.name}`;
    return {
      time: (candles[h.anchor].time) as Time,
      position: bullish ? 'belowBar' : bearish ? 'aboveBar' : 'aboveBar',
      color: bullish ? '#22c55e' : bearish ? '#ef4444' : '#f59e0b',
      shape: bullish ? 'arrowUp' : bearish ? 'arrowDown' : 'circle',
      text,
    };
  });
}

