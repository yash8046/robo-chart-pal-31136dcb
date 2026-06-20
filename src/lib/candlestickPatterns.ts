// ============================================================================
// Candlestick Pattern Engine — Production redesign
// Spec: .lovable/plan.md ("Candlestick Pattern Engine — Production Redesign")
//
// Pipeline:
//   context  → raw detect → trend gate → score → hierarchy suppress
//          → conflict resolve → FP filters → preset cap → markers
//
// Public API preserved: detectCandlestickPatterns(candles) → SeriesMarker[]
// New API exposed:      detectPatternHits(candles, opts?)  → PatternHit[]
//
// Compliance: observational only. No buy/sell/target/SL language.
// ============================================================================

import type { SeriesMarker, Time } from 'lightweight-charts';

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
export type Tier = 'A' | 'B' | 'C' | 'D';
export type Preset = 'balanced' | 'advanced' | 'expert';

export interface PatternHit {
  id: string;             // stable id: code@barIndex
  name: string;           // "Morning Star"
  code: string;           // "MStar"
  priority: number;       // hierarchy priority
  bars: number[];         // bar indexes occupied (ascending)
  anchor: number;         // confirming bar index
  direction: Direction;
  confidence: number;     // 0..100
  tier: Tier;
  reasons: string[];      // human-readable rule trace
  provisional: boolean;   // true if anchor is the live (last) bar
}

export interface DetectOptions {
  preset?: Preset;
  maxVisible?: number;
  isLiveLastBar?: boolean; // mark anchor==last as provisional
}

// ---------- Context ----------------------------------------------------------

interface Ctx {
  n: number;
  o: number[]; h: number[]; l: number[]; c: number[]; v: number[];
  body: number[]; range: number[]; upWick: number[]; loWick: number[];
  bodyPct: number[]; bodyAtr: number[]; rangeAtr: number[];
  atr: number[]; ema20: number[]; ema50: number[];
  volMA: number[]; volRatio: number[];
  // trend[i] looks back over bars [i-10, i-1] (excludes i)
  trend: ('uptrend' | 'downtrend' | 'range')[];
  trendStrength: number[]; // 0..1
  vol: ('low' | 'normal' | 'high')[];
}

function buildContext(candles: Candle[]): Ctx {
  const n = candles.length;
  const o = new Array(n), h = new Array(n), l = new Array(n), c = new Array(n), v = new Array(n);
  for (let i = 0; i < n; i++) {
    o[i] = candles[i].open; h[i] = candles[i].high;
    l[i] = candles[i].low;  c[i] = candles[i].close;
    v[i] = candles[i].volume ?? 0;
  }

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
    if (i < period) {
      trSum += tr;
      atr[i] = trSum / (i + 1);
    } else if (i === period) {
      atr[i] = trSum / period;
    } else {
      atr[i] = (atr[i - 1] * (period - 1) + tr) / period;
    }
  }
  for (let i = 0; i < n; i++) {
    const a = atr[i] || 1e-9;
    bodyAtr[i] = body[i] / a;
    rangeAtr[i] = range[i] / a;
  }

  // EMA helper
  const ema = (src: number[], p: number) => {
    const out = new Array(n).fill(0);
    const k = 2 / (p + 1);
    out[0] = src[0];
    for (let i = 1; i < n; i++) out[i] = src[i] * k + out[i - 1] * (1 - k);
    return out;
  };
  const ema20 = ema(c, 20);
  const ema50 = ema(c, 50);

  // Volume SMA(20) + ratio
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

  // Volatility regime: atr / SMA(atr,50)
  const vol: Ctx['vol'] = new Array(n).fill('normal');
  let aSum = 0;
  const atrSMA = new Array(n).fill(0);
  for (let i = 0; i < n; i++) {
    aSum += atr[i];
    if (i >= 50) aSum -= atr[i - 50];
    atrSMA[i] = aSum / Math.min(i + 1, 50);
    const ratio = atrSMA[i] > 0 ? atr[i] / atrSMA[i] : 1;
    vol[i] = ratio < 0.7 ? 'low' : ratio > 1.4 ? 'high' : 'normal';
  }

  // Trend regime: majority vote of slope / EMA stack / swing structure over [i-10, i-1]
  const trend: Ctx['trend'] = new Array(n).fill('range');
  const trendStrength = new Array(n).fill(0);
  for (let i = 0; i < n; i++) {
    if (i < 12) { trend[i] = 'range'; trendStrength[i] = 0; continue; }
    const start = i - 10, end = i - 1; // inclusive
    // 1) slope per bar normalized by ATR
    let sumX = 0, sumY = 0, sumXY = 0, sumXX = 0, k = 0;
    for (let j = start; j <= end; j++) {
      const x = k++, y = c[j];
      sumX += x; sumY += y; sumXY += x * y; sumXX += x * x;
    }
    const m = (k * sumXY - sumX * sumY) / Math.max(1e-9, k * sumXX - sumX * sumX);
    const slopeNorm = m / Math.max(atr[end] || 1e-9, 1e-9);
    const slopeVote = slopeNorm > 0.10 ? 1 : slopeNorm < -0.10 ? -1 : 0;
    // 2) EMA stack at end
    const emaVote = (c[end] > ema20[end] && ema20[end] > ema50[end]) ? 1
                  : (c[end] < ema20[end] && ema20[end] < ema50[end]) ? -1 : 0;
    // 3) Swing structure: compare last two highs and lows in window
    let hh1 = -Infinity, hh2 = -Infinity, ll1 = Infinity, ll2 = Infinity;
    let hh1Idx = -1, ll1Idx = -1;
    for (let j = start; j <= end; j++) {
      if (h[j] >= hh1) { hh2 = hh1; hh1 = h[j]; hh1Idx = j; }
      else if (h[j] > hh2) { hh2 = h[j]; }
      if (l[j] <= ll1) { ll2 = ll1; ll1 = l[j]; ll1Idx = j; }
      else if (l[j] < ll2) { ll2 = l[j]; }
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
  }

  return {
    n, o, h, l, c, v,
    body, range, upWick, loWick, bodyPct, bodyAtr, rangeAtr,
    atr, ema20, ema50, volMA, volRatio,
    trend, trendStrength, vol,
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

const FULL_NAME: Record<string, string> = {
  AbBabyBull: 'Bullish Abandoned Baby',
  AbBabyBear: 'Bearish Abandoned Baby',
  MStar: 'Morning Star',
  EStar: 'Evening Star',
  '3WS': 'Three White Soldiers',
  '3BC': 'Three Black Crows',
  KickBull: 'Bullish Kicker',
  KickBear: 'Bearish Kicker',
  '3OU': 'Three Outside Up',
  '3OD': 'Three Outside Down',
  '3IU': 'Three Inside Up',
  '3ID': 'Three Inside Down',
  BEng: 'Bullish Engulfing',
  SEng: 'Bearish Engulfing',
  Pierce: 'Piercing Line',
  DCC: 'Dark Cloud Cover',
  Hammer: 'Hammer',
  ShootStar: 'Shooting Star',
  InvHammer: 'Inverted Hammer',
  HangMan: 'Hanging Man',
  TweezBot: 'Tweezer Bottom',
  TweezTop: 'Tweezer Top',
  Harami: 'Harami',
  HaramiX: 'Harami Cross',
  Spin: 'Spinning Top',
  Doji: 'Doji',
  DragDoji: 'Dragonfly Doji',
  GravDoji: 'Gravestone Doji',
};

// Patterns requiring an uptrend prior to anchor
const NEEDS_UP: ReadonlySet<string> = new Set([
  'EStar','3BC','KickBear','3OD','3ID','SEng','DCC','ShootStar','HangMan','TweezTop','AbBabyBear',
]);
// Patterns requiring a downtrend prior to anchor
const NEEDS_DOWN: ReadonlySet<string> = new Set([
  'MStar','3WS','KickBull','3OU','3IU','BEng','Pierce','Hammer','InvHammer','TweezBot','AbBabyBull',
]);
const MIN_TREND_STRENGTH: Record<string, number> = {
  Harami: 0.30, HaramiX: 0.30,
};
const DEFAULT_TREND_STRENGTH = 0.35;

const FLEXIBLE_CONTEXT: ReadonlySet<string> = new Set([
  'MStar','EStar','3WS','3BC','KickBull','KickBear','3OU','3OD','3IU','3ID',
  'BEng','SEng','Pierce','DCC','TweezBot','TweezTop','AbBabyBull','AbBabyBear',
]);
const CONTINUATION_OK: ReadonlySet<string> = new Set([
  '3WS','3BC','KickBull','KickBear','3OU','3OD',
]);

// Direction map
const DIRECTION: Record<string, Direction> = {};
['MStar','3WS','KickBull','3OU','3IU','BEng','Pierce','Hammer','InvHammer','TweezBot','AbBabyBull']
  .forEach(k => DIRECTION[k] = 'bullish');
['EStar','3BC','KickBear','3OD','3ID','SEng','DCC','ShootStar','HangMan','TweezTop','AbBabyBear']
  .forEach(k => DIRECTION[k] = 'bearish');
['Harami','HaramiX','Spin','Doji','DragDoji','GravDoji'].forEach(k => DIRECTION[k] = 'neutral');

// ---------- Raw detectors ----------------------------------------------------

interface Raw {
  code: string;
  bars: number[];
  anchor: number;
  reasons: string[];
  // factor inputs collected by detector (0..1 each, optional)
  patternQuality?: number;     // geometric fit
  patternCompletion?: number;  // depth of confirmation
  // detector-required gap? if true and missing, detector rejects internally
}

function midOC(o: number, c: number) { return (o + c) / 2; }

function rawDetect(ctx: Ctx): Raw[] {
  const out: Raw[] = [];
  const { o, h, l, c, body, range, upWick, loWick, bodyPct, bodyAtr, rangeAtr } = ctx;
  const isUp = (i: number) => c[i] > o[i];
  const isDn = (i: number) => c[i] < o[i];

  for (let i = 0; i < ctx.n; i++) {

    // ---- Informational singles --------------------------------------------
    // Doji (require meaningful range)
    if (bodyPct[i] <= 0.05 && rangeAtr[i] >= 0.6) {
      const isDragon = upWick[i] / range[i] <= 0.05;
      const isGrave  = loWick[i] / range[i] <= 0.05;
      const code = isDragon ? 'DragDoji' : isGrave ? 'GravDoji' : 'Doji';
      out.push({ code, bars: [i], anchor: i,
        reasons: [`Body ${(bodyPct[i]*100).toFixed(1)}% of range`, `Range ${rangeAtr[i].toFixed(2)}× ATR`],
        patternQuality: 1 - bodyPct[i] / 0.05 * 0.3 });
    }
    // Spinning Top
    if (bodyPct[i] <= 0.30 && upWick[i] >= body[i] && loWick[i] >= body[i] && rangeAtr[i] >= 0.6) {
      out.push({ code: 'Spin', bars: [i], anchor: i,
        reasons: [`Small body (${(bodyPct[i]*100).toFixed(0)}%)`, 'Wicks on both sides'],
        patternQuality: 0.5 });
    }

    // ---- Hammer / Shooting Star / Inv Hammer / Hanging Man ----------------
    const upperThird = c[i] >= l[i] + range[i] * 2 / 3;
    const lowerThird = c[i] <= l[i] + range[i] / 3;
    // Hammer-like geometry
    if (loWick[i] >= 2 * body[i] && upWick[i] <= 0.25 * body[i] && bodyPct[i] <= 0.35 && rangeAtr[i] >= 0.8 && upperThird) {
      const q = Math.min(1, loWick[i] / (3 * Math.max(body[i], 1e-9)));
      out.push({ code: 'Hammer',  bars: [i], anchor: i,
        reasons: ['Long lower wick ≥ 2× body', 'Closed in upper third'], patternQuality: q });
      out.push({ code: 'HangMan', bars: [i], anchor: i,
        reasons: ['Long lower wick ≥ 2× body', 'Closed in upper third'], patternQuality: q });
    }
    // Inv Hammer / Shooting Star geometry
    if (upWick[i] >= 2 * body[i] && loWick[i] <= 0.25 * body[i] && bodyPct[i] <= 0.35 && rangeAtr[i] >= 0.8 && lowerThird) {
      const q = Math.min(1, upWick[i] / (3 * Math.max(body[i], 1e-9)));
      out.push({ code: 'InvHammer', bars: [i], anchor: i,
        reasons: ['Long upper wick ≥ 2× body', 'Closed in lower third'], patternQuality: q });
      out.push({ code: 'ShootStar', bars: [i], anchor: i,
        reasons: ['Long upper wick ≥ 2× body', 'Closed in lower third'], patternQuality: q });
    }

    // ---- 2-bar patterns ----------------------------------------------------
    if (i >= 1) {
      const p = i - 1;

      // Bullish Engulfing
      if (isDn(p) && isUp(i) && bodyAtr[p] >= 0.25 &&
          body[i] >= 1.3 * body[p] && o[i] <= c[p] && c[i] >= o[p]) {
        const ratio = body[i] / Math.max(body[p], 1e-9);
        out.push({ code: 'BEng', bars: [p, i], anchor: i,
          reasons: [`Engulfs prior body ${ratio.toFixed(2)}×`, 'After bearish candle'],
          patternQuality: Math.min(1, (ratio - 1.3) / 0.7 + 0.5) });
      }
      // Bearish Engulfing
      if (isUp(p) && isDn(i) && bodyAtr[p] >= 0.25 &&
          body[i] >= 1.3 * body[p] && o[i] >= c[p] && c[i] <= o[p]) {
        const ratio = body[i] / Math.max(body[p], 1e-9);
        out.push({ code: 'SEng', bars: [p, i], anchor: i,
          reasons: [`Engulfs prior body ${ratio.toFixed(2)}×`, 'After bullish candle'],
          patternQuality: Math.min(1, (ratio - 1.3) / 0.7 + 0.5) });
      }
      // Piercing Line
      if (isDn(p) && isUp(i) && bodyAtr[p] >= 0.6 &&
          o[i] < c[p] && c[i] > midOC(o[p], c[p]) && c[i] < o[p]) {
        const depth = (c[i] - midOC(o[p], c[p])) / Math.max(body[p], 1e-9);
        out.push({ code: 'Pierce', bars: [p, i], anchor: i,
          reasons: ['Opened below prior close', `Closed ${(50 + depth*50).toFixed(0)}% into prior body`],
          patternQuality: Math.min(1, 0.5 + depth) , patternCompletion: Math.min(1, 0.5 + depth) });
      }
      // Dark Cloud Cover
      if (isUp(p) && isDn(i) && bodyAtr[p] >= 0.6 &&
          o[i] > c[p] && c[i] < midOC(o[p], c[p]) && c[i] > o[p]) {
        const depth = (midOC(o[p], c[p]) - c[i]) / Math.max(body[p], 1e-9);
        out.push({ code: 'DCC', bars: [p, i], anchor: i,
          reasons: ['Opened above prior close', `Closed ${(50 + depth*50).toFixed(0)}% into prior body`],
          patternQuality: Math.min(1, 0.5 + depth), patternCompletion: Math.min(1, 0.5 + depth) });
      }
      // Bullish Kicker (gap up)
      if (isDn(p) && isUp(i) && bodyAtr[p] >= 0.5 && bodyAtr[i] >= 0.6 && o[i] > o[p]) {
        out.push({ code: 'KickBull', bars: [p, i], anchor: i,
          reasons: ['Gapped above prior open', 'Strong bullish body'],
          patternQuality: Math.min(1, (o[i] - o[p]) / Math.max(ctx.atr[i], 1e-9)) });
      }
      // Bearish Kicker (gap down)
      if (isUp(p) && isDn(i) && bodyAtr[p] >= 0.5 && bodyAtr[i] >= 0.6 && o[i] < o[p]) {
        out.push({ code: 'KickBear', bars: [p, i], anchor: i,
          reasons: ['Gapped below prior open', 'Strong bearish body'],
          patternQuality: Math.min(1, (o[p] - o[i]) / Math.max(ctx.atr[i], 1e-9)) });
      }
      // Tweezer Bottom
      if (Math.abs(l[p] - l[i]) <= 0.1 * ctx.atr[i] && isDn(p) && isUp(i)) {
        out.push({ code: 'TweezBot', bars: [p, i], anchor: i,
          reasons: ['Matching lows', 'Reversal color'], patternQuality: 0.6 });
      }
      // Tweezer Top
      if (Math.abs(h[p] - h[i]) <= 0.1 * ctx.atr[i] && isUp(p) && isDn(i)) {
        out.push({ code: 'TweezTop', bars: [p, i], anchor: i,
          reasons: ['Matching highs', 'Reversal color'], patternQuality: 0.6 });
      }
      // Harami / Harami Cross (need C2 body inside C1 body, smaller)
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

    // ---- 3-bar patterns ----------------------------------------------------
    if (i >= 2) {
      const p2 = i - 2, p1 = i - 1;

      // Morning Star
      if (isDn(p2) && bodyAtr[p2] >= 0.6 && bodyAtr[p1] <= 0.25 && isUp(i) && bodyAtr[i] >= 0.6) {
        const midOfC1 = midOC(o[p2], c[p2]);
        if (c[i] >= midOfC1) {
          const overlap = Math.max(o[p1], c[p1]) < c[p2] ? 1 : 0.5;
          const depth = (c[i] - midOfC1) / Math.max(body[p2], 1e-9); // 0..1+
          out.push({ code: 'MStar', bars: [p2, p1, i], anchor: i,
            reasons: ['Bearish C1 strong', 'Indecision C2', `C3 closed ${(50 + Math.min(depth,1)*50).toFixed(0)}% into C1`],
            patternQuality: Math.min(1, 0.5 + 0.5 * overlap),
            patternCompletion: Math.max(0, Math.min(1, depth)) });
          // Abandoned Baby Bull
          if (h[p1] < Math.min(l[p2], l[i]) && bodyPct[p1] <= 0.1) {
            out.push({ code: 'AbBabyBull', bars: [p2, p1, i], anchor: i,
              reasons: ['True gap on both sides of doji', 'Doji middle bar'],
              patternQuality: 1, patternCompletion: 1 });
          }
        }
      }
      // Evening Star
      if (isUp(p2) && bodyAtr[p2] >= 0.6 && bodyAtr[p1] <= 0.25 && isDn(i) && bodyAtr[i] >= 0.6) {
        const midOfC1 = midOC(o[p2], c[p2]);
        if (c[i] <= midOfC1) {
          const overlap = Math.min(o[p1], c[p1]) > c[p2] ? 1 : 0.5;
          const depth = (midOfC1 - c[i]) / Math.max(body[p2], 1e-9);
          out.push({ code: 'EStar', bars: [p2, p1, i], anchor: i,
            reasons: ['Bullish C1 strong', 'Indecision C2', `C3 closed ${(50 + Math.min(depth,1)*50).toFixed(0)}% into C1`],
            patternQuality: Math.min(1, 0.5 + 0.5 * overlap),
            patternCompletion: Math.max(0, Math.min(1, depth)) });
          // Abandoned Baby Bear
          if (l[p1] > Math.max(h[p2], h[i]) && bodyPct[p1] <= 0.1) {
            out.push({ code: 'AbBabyBear', bars: [p2, p1, i], anchor: i,
              reasons: ['True gap on both sides of doji', 'Doji middle bar'],
              patternQuality: 1, patternCompletion: 1 });
          }
        }
      }

      // Three White Soldiers
      if (isUp(p2) && isUp(p1) && isUp(i) &&
          bodyAtr[p2] >= 0.6 && bodyAtr[p1] >= 0.6 && bodyAtr[i] >= 0.6 &&
          bodyPct[p2] >= 0.6 && bodyPct[p1] >= 0.6 && bodyPct[i] >= 0.6 &&
          c[p2] < c[p1] && c[p1] < c[i] &&
          o[p1] >= Math.min(o[p2], c[p2]) && o[p1] <= Math.max(o[p2], c[p2]) &&
          o[i]  >= Math.min(o[p1], c[p1]) && o[i]  <= Math.max(o[p1], c[p1]) &&
          (upWick[p2]/range[p2]) <= 0.3 && (upWick[p1]/range[p1]) <= 0.3 && (upWick[i]/range[i]) <= 0.3 &&
          rangeAtr[p2] <= 2 && rangeAtr[p1] <= 2 && rangeAtr[i] <= 2) {
        const q = (bodyPct[p2] + bodyPct[p1] + bodyPct[i]) / 3;
        out.push({ code: '3WS', bars: [p2, p1, i], anchor: i,
          reasons: ['Three rising bullish closes', 'Healthy bodies, small upper wicks'],
          patternQuality: q, patternCompletion: 1 });
      }
      // Three Black Crows
      if (isDn(p2) && isDn(p1) && isDn(i) &&
          bodyAtr[p2] >= 0.6 && bodyAtr[p1] >= 0.6 && bodyAtr[i] >= 0.6 &&
          bodyPct[p2] >= 0.6 && bodyPct[p1] >= 0.6 && bodyPct[i] >= 0.6 &&
          c[p2] > c[p1] && c[p1] > c[i] &&
          o[p1] >= Math.min(o[p2], c[p2]) && o[p1] <= Math.max(o[p2], c[p2]) &&
          o[i]  >= Math.min(o[p1], c[p1]) && o[i]  <= Math.max(o[p1], c[p1]) &&
          (loWick[p2]/range[p2]) <= 0.3 && (loWick[p1]/range[p1]) <= 0.3 && (loWick[i]/range[i]) <= 0.3 &&
          rangeAtr[p2] <= 2 && rangeAtr[p1] <= 2 && rangeAtr[i] <= 2) {
        const q = (bodyPct[p2] + bodyPct[p1] + bodyPct[i]) / 3;
        out.push({ code: '3BC', bars: [p2, p1, i], anchor: i,
          reasons: ['Three falling bearish closes', 'Healthy bodies, small lower wicks'],
          patternQuality: q, patternCompletion: 1 });
      }

      // Three Inside Up = Bullish Harami(p2,p1) + bullish C3 closing > open of p2
      {
        const c1Hi = Math.max(o[p2], c[p2]), c1Lo = Math.min(o[p2], c[p2]);
        const c2Hi = Math.max(o[p1], c[p1]), c2Lo = Math.min(o[p1], c[p1]);
        if (isDn(p2) && bodyAtr[p2] >= 0.6 &&
            isUp(p1) && c2Hi < c1Hi && c2Lo > c1Lo &&
            isUp(i) && c[i] > o[p2]) {
          out.push({ code: '3IU', bars: [p2, p1, i], anchor: i,
            reasons: ['Bullish harami inside C1', `C3 closed above C1 open`],
            patternQuality: 0.75, patternCompletion: Math.min(1, (c[i] - o[p2]) / Math.max(body[p2], 1e-9)) });
        }
        if (isUp(p2) && bodyAtr[p2] >= 0.6 &&
            isDn(p1) && c2Hi < c1Hi && c2Lo > c1Lo &&
            isDn(i) && c[i] < o[p2]) {
          out.push({ code: '3ID', bars: [p2, p1, i], anchor: i,
            reasons: ['Bearish harami inside C1', `C3 closed below C1 open`],
            patternQuality: 0.75, patternCompletion: Math.min(1, (o[p2] - c[i]) / Math.max(body[p2], 1e-9)) });
        }
      }

      // Three Outside Up = Bullish Engulfing(p2,p1) + C3 bullish higher close
      if (isDn(p2) && isUp(p1) && body[p1] >= 1.3 * body[p2] && o[p1] <= c[p2] && c[p1] >= o[p2] &&
          isUp(i) && c[i] > c[p1]) {
        out.push({ code: '3OU', bars: [p2, p1, i], anchor: i,
          reasons: ['Bullish engulfing on C1-C2', 'C3 closed higher'],
          patternQuality: 0.8, patternCompletion: 1 });
      }
      if (isUp(p2) && isDn(p1) && body[p1] >= 1.3 * body[p2] && o[p1] >= c[p2] && c[p1] <= o[p2] &&
          isDn(i) && c[i] < c[p1]) {
        out.push({ code: '3OD', bars: [p2, p1, i], anchor: i,
          reasons: ['Bearish engulfing on C1-C2', 'C3 closed lower'],
          patternQuality: 0.8, patternCompletion: 1 });
      }
    }
  }

  return out;
}

// ---------- Trend gate + scoring --------------------------------------------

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

    // Multi-candle formations should not disappear just because the compact
    // trend classifier is uncertain. Keep strong formations, but still reject
    // weak single-candle reversals outside their required context.
    if (FLEXIBLE_CONTEXT.has(r.code) && strongPattern && (uncertainContext || continuationContext)) return true;
    return false;
  }
  if (r.code === 'Harami' || r.code === 'HaramiX') return t !== 'range' && ts >= min;
  return true;
}

function passesFP(ctx: Ctx, r: Raw): boolean {
  const a = r.anchor;
  // Dead bar
  if (ctx.rangeAtr[a] < 0.4) return false;
  // Illiquid
  if (ctx.c[a] > 0 && ctx.atr[a] / ctx.c[a] < 0.0005) return false;
  // Multi-bar span check
  if (r.bars.length >= 2) {
    const lo = Math.min(...r.bars.map(i => ctx.l[i]));
    const hi = Math.max(...r.bars.map(i => ctx.h[i]));
    if ((hi - lo) < 0.8 * ctx.atr[a]) return false;
  }
  // 3-bar reversals need real C3
  if (r.bars.length === 3) {
    if (ctx.bodyAtr[a] < 0.5 &&
        ['MStar','EStar','3IU','3ID','3OU','3OD','3WS','3BC','AbBabyBull','AbBabyBear'].includes(r.code))
      return false;
  }
  return true;
}

function score(ctx: Ctx, r: Raw): number {
  const a = r.anchor;
  const dir = DIRECTION[r.code];
  const t = ctx.trend[a];
  let trendFit = 0;
  if (dir === 'bullish' && t === 'downtrend') trendFit = ctx.trendStrength[a];
  else if (dir === 'bearish' && t === 'uptrend') trendFit = ctx.trendStrength[a];
  else if (CONTINUATION_OK.has(r.code) && dir === 'bullish' && t === 'uptrend') trendFit = Math.max(0.45, ctx.trendStrength[a] * 0.85);
  else if (CONTINUATION_OK.has(r.code) && dir === 'bearish' && t === 'downtrend') trendFit = Math.max(0.45, ctx.trendStrength[a] * 0.85);
  else if (FLEXIBLE_CONTEXT.has(r.code) && t === 'range') trendFit = 0.38;
  else if (FLEXIBLE_CONTEXT.has(r.code) && ctx.trendStrength[a] < 0.45) trendFit = 0.35;
  else if (dir === 'neutral') trendFit = 0.5;
  else trendFit = 0; // would have been gated otherwise

  const quality = clamp01(r.patternQuality ?? 0.6);
  const completion = clamp01(r.patternCompletion ?? (r.bars.length >= 3 ? 0.6 : 0.7));

  // Volume: if no volume data, neutral 0.5
  const hasVol = ctx.v[a] > 0 || ctx.volMA[a] > 0;
  const volFactor = hasVol ? clamp01((ctx.volRatio[a] - 1) / 1.5) : 0.5;

  // Volatility context
  const vol = ctx.vol[a];
  const volCtx = vol === 'normal' ? 1 : vol === 'low' ? 0.5 : 0.7;

  // S/R context: nearness to recent 20-bar extreme
  const lookback = 20;
  let hi = -Infinity, lo = Infinity;
  for (let j = Math.max(0, a - lookback); j < a; j++) { if (ctx.h[j] > hi) hi = ctx.h[j]; if (ctx.l[j] < lo) lo = ctx.l[j]; }
  const nearLo = Math.abs(ctx.l[a] - lo) <= 0.5 * ctx.atr[a];
  const nearHi = Math.abs(ctx.h[a] - hi) <= 0.5 * ctx.atr[a];
  const srCtx = (dir === 'bullish' && nearLo) || (dir === 'bearish' && nearHi) ? 1 : 0.3;

  // MTF alignment: approximate by EMA50 slope (proxy)
  const mtf = (() => {
    if (a < 5) return 0.5;
    const slope = ctx.ema50[a] - ctx.ema50[a - 5];
    if (dir === 'bullish') return slope > 0 ? 1 : slope < 0 ? 0 : 0.5;
    if (dir === 'bearish') return slope < 0 ? 1 : slope > 0 ? 0 : 0.5;
    return 0.5;
  })();

  const raw =
    0.22 * trendFit +
    0.20 * quality +
    0.15 * completion +
    0.13 * volFactor +
    0.10 * volCtx +
    0.10 * srCtx +
    0.10 * mtf;
  return Math.round(clamp01(raw) * 100);
}

function tierOf(s: number): Tier { return s >= 85 ? 'A' : s >= 70 ? 'B' : s >= 55 ? 'C' : 'D'; }
function clamp01(x: number) { return Math.max(0, Math.min(1, x)); }

// ---------- Hierarchy + conflict --------------------------------------------

function suppressHierarchy(hits: PatternHit[]): PatternHit[] {
  // sort by priority desc, then confidence desc
  const sorted = [...hits].sort((a, b) =>
    b.priority - a.priority || b.confidence - a.confidence);
  const claimed = new Map<number, number>(); // barIndex -> priority of claimer
  const kept: PatternHit[] = [];
  for (const h of sorted) {
    let blocked = false;
    for (const b of h.bars) {
      const claimerPri = claimed.get(b);
      if (claimerPri !== undefined && claimerPri > h.priority) { blocked = true; break; }
    }
    if (blocked) continue;
    kept.push(h);
    for (const b of h.bars) {
      const existing = claimed.get(b);
      if (existing === undefined || h.priority > existing) claimed.set(b, h.priority);
    }
  }
  return kept;
}

function resolveConflicts(hits: PatternHit[]): PatternHit[] {
  // For same priority sharing any bar, pick the winner.
  // Group by overlapping bars within same priority bucket.
  const byPri = new Map<number, PatternHit[]>();
  for (const h of hits) {
    const arr = byPri.get(h.priority) ?? [];
    arr.push(h); byPri.set(h.priority, arr);
  }
  const survivors: PatternHit[] = [];
  for (const [, group] of byPri) {
    // greedy: sort by confidence desc, drop overlaps
    const sorted = [...group].sort((a, b) => {
      if (b.confidence !== a.confidence) return b.confidence - a.confidence;
      const dirA = a.direction === 'neutral' ? 0 : 1;
      const dirB = b.direction === 'neutral' ? 0 : 1;
      if (dirA !== dirB) return dirB - dirA;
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
  // Also enforce: at most one displayed pattern per bar globally
  const seen = new Set<number>();
  const final: PatternHit[] = [];
  const ordered = survivors.sort((a, b) => b.priority - a.priority || b.confidence - a.confidence);
  for (const h of ordered) {
    if (h.bars.some(b => seen.has(b))) continue;
    final.push(h);
    h.bars.forEach(b => seen.add(b));
  }
  return final;
}

// ---------- Preset filter ----------------------------------------------------

const BALANCED_ALLOWED: ReadonlySet<string> = new Set([
  'MStar','EStar','3WS','3BC','KickBull','KickBear','3OU','3OD','3IU','3ID',
  'BEng','SEng','Pierce','DCC','Hammer','ShootStar','InvHammer','HangMan','TweezBot','TweezTop',
  'AbBabyBull','AbBabyBear',
]);
const ADVANCED_HIDDEN: ReadonlySet<string> = new Set([
  'Doji','DragDoji','GravDoji','Spin',
]);

function applyPreset(hits: PatternHit[], preset: Preset, maxVisible?: number): PatternHit[] {
  let filtered = hits;
  if (preset === 'balanced') {
    filtered = hits.filter(h => BALANCED_ALLOWED.has(h.code) && h.confidence >= 45);
  } else if (preset === 'advanced') {
    filtered = hits.filter(h => !ADVANCED_HIDDEN.has(h.code) && h.confidence >= 35);
  } else {
    filtered = hits.filter(h => h.confidence >= 0);
  }
  const cap = maxVisible ?? (preset === 'balanced' ? 18 : preset === 'advanced' ? 28 : 40);
  if (filtered.length <= cap) return filtered;
  // Prefer patterns near the active/current end of the chart. A pure global
  // priority cap can spend every marker on older off-screen formations, making
  // the visible chart look empty even when recent valid patterns exist.
  const latestAnchor = Math.max(...filtered.map(h => h.anchor));
  const recentWindow = preset === 'balanced' ? 220 : 320;
  const recent = filtered.filter(h => latestAnchor - h.anchor <= recentWindow);
  const pool = recent.length >= Math.ceil(cap * 0.6) ? recent : filtered;
  return [...pool]
    .sort((a, b) => b.priority - a.priority || b.confidence - a.confidence || b.anchor - a.anchor)
    .slice(0, cap);
}

// ---------- Public API -------------------------------------------------------

export function detectPatternHits(candles: Candle[], opts: DetectOptions = {}): PatternHit[] {
  if (!candles || candles.length < 3) return [];
  const ctx = buildContext(candles);
  const raws = rawDetect(ctx);

  const hits: PatternHit[] = [];
  for (const r of raws) {
    if (!passesTrend(ctx, r)) continue;
    if (!passesFP(ctx, r)) continue;
    const conf = score(ctx, r);
    const provisional = !!opts.isLiveLastBar && r.anchor === ctx.n - 1;
    hits.push({
      id: `${r.code}@${r.anchor}`,
      name: FULL_NAME[r.code] ?? r.code,
      code: r.code,
      priority: PRIORITY[r.code] ?? 10,
      bars: r.bars.slice().sort((a, b) => a - b),
      anchor: r.anchor,
      direction: DIRECTION[r.code] ?? 'neutral',
      confidence: conf,
      tier: tierOf(conf),
      reasons: r.reasons,
      provisional,
    });
  }

  const suppressed = suppressHierarchy(hits);
  const resolved = resolveConflicts(suppressed);
  return applyPreset(resolved, opts.preset ?? 'balanced', opts.maxVisible);
}

// Backward-compatible marker output for existing chart code.
export function detectCandlestickPatterns(candles: Candle[]): SeriesMarker<Time>[] {
  const hits = detectPatternHits(candles, { preset: 'balanced' });
  return hits.map(h => {
    const bullish = h.direction === 'bullish';
    const bearish = h.direction === 'bearish';
    const star = h.tier === 'A' ? '★ ' : '';
    const text = `${star}${h.code} ${h.confidence}`;
    return {
      time: (candles[h.anchor].time) as Time,
      position: bullish ? 'belowBar' : bearish ? 'aboveBar' : 'aboveBar',
      color: bullish ? '#22c55e' : bearish ? '#ef4444' : '#f59e0b',
      shape: bullish ? 'arrowUp' : bearish ? 'arrowDown' : 'circle',
      text,
    };
  });
}
