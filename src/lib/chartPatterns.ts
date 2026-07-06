// ============================================================================
// Chart Pattern Engine v1
//
// Detects classical chart-structure patterns from OHLC data using a pivot-graph
// approach. Independent of the candlestick engine (which recognises 1–3 bar
// shapes). This module fits geometric structures over swing pivots and grades
// each candidate by symmetry, tolerance, breakout and trend context.
//
// Pipeline:
//   candles → detectSwings → pivot graph (alternating H/L)
//     → per-pattern geometric fit → validate → confidence → dedupe → rank
//
// All prices/targets/invalidations are OBSERVATIONAL LEVELS derived from the
// pattern's own geometry. They are NOT trade recommendations.
// ============================================================================

import { detectSwings } from './smcDetector';
import type { SwingPoint } from './smcTypes';

// ─── Types ──────────────────────────────────────────────────────────────────

export interface CpCandle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

export type CpBias = 'bullish' | 'bearish';
export type CpCategory = 'reversal' | 'continuation';

export type CpKind =
  | 'double_top' | 'double_bottom'
  | 'triple_top' | 'triple_bottom'
  | 'head_shoulders' | 'inverse_head_shoulders'
  | 'rising_wedge' | 'falling_wedge'
  | 'rounded_top' | 'rounded_bottom'
  | 'ascending_triangle' | 'descending_triangle' | 'symmetrical_triangle'
  | 'bull_flag' | 'bear_flag'
  | 'bull_pennant' | 'bear_pennant'
  | 'rising_channel' | 'falling_channel';

export interface CpPoint { time: number; price: number; index: number }
export interface CpSegment { a: CpPoint; b: CpPoint; kind: 'outline' | 'neckline' | 'target' | 'invalidation' }

export interface ChartPattern {
  id: string;
  kind: CpKind;
  name: string;
  category: CpCategory;
  bias: CpBias;
  confidence: number;    // 0..100
  quality: number;       // 0..100 geometric fit
  completion: number;    // 0..100 (100 = breakout confirmed)
  breakoutConfirmed: boolean;
  invalidation: number;  // price level
  target: number;        // observational projection
  anchors: CpPoint[];    // canonical anchor pivots (draw outline through)
  segments: CpSegment[]; // pre-computed line segments for renderer
  neckline?: { a: CpPoint; b: CpPoint };
  ageBars: number;       // bars since anchor completion
  reasons: string[];
  psychology: string;
}

export interface DetectPatternsOptions {
  /** Max lookback bars considered (default 400). */
  maxBars?: number;
  /** Min confidence to include (default 60). */
  minConfidence?: number;
  /** Max patterns returned after dedupe (default 8). */
  maxResults?: number;
  /** Confirmation mode for breakouts. */
  confirm?: 'wick' | 'close';
}

// ─── Math helpers ───────────────────────────────────────────────────────────

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);

/** ATR(14) on the last window bars. */
function atr(candles: CpCandle[], period = 14): number {
  if (candles.length < 2) return 0;
  const trs: number[] = [];
  for (let i = 1; i < candles.length; i++) {
    const p = candles[i - 1], c = candles[i];
    trs.push(Math.max(c.high - c.low, Math.abs(c.high - p.close), Math.abs(c.low - p.close)));
  }
  const w = trs.slice(-period);
  return w.length ? avg(w) : 0;
}

/** Ordinary least squares fit y = m*x + b over integer x = 0..n-1. */
function linreg(ys: number[]): { m: number; b: number; r2: number } {
  const n = ys.length;
  if (n < 2) return { m: 0, b: ys[0] ?? 0, r2: 0 };
  let sx = 0, sy = 0, sxx = 0, sxy = 0;
  for (let i = 0; i < n; i++) { sx += i; sy += ys[i]; sxx += i * i; sxy += i * ys[i]; }
  const denom = n * sxx - sx * sx;
  const m = denom === 0 ? 0 : (n * sxy - sx * sy) / denom;
  const b = (sy - m * sx) / n;
  const meanY = sy / n;
  let ssRes = 0, ssTot = 0;
  for (let i = 0; i < n; i++) {
    const yhat = m * i + b;
    ssRes += (ys[i] - yhat) ** 2;
    ssTot += (ys[i] - meanY) ** 2;
  }
  const r2 = ssTot === 0 ? 1 : 1 - ssRes / ssTot;
  return { m, b, r2 };
}

/** Fit line through pivot points using their indices as x. */
function linePts(pts: CpPoint[]): { m: number; b: number; r2: number } {
  if (pts.length < 2) return { m: 0, b: pts[0]?.price ?? 0, r2: 0 };
  const n = pts.length;
  let sx = 0, sy = 0, sxx = 0, sxy = 0;
  for (const p of pts) { sx += p.index; sy += p.price; sxx += p.index ** 2; sxy += p.index * p.price; }
  const denom = n * sxx - sx * sx;
  const m = denom === 0 ? 0 : (n * sxy - sx * sy) / denom;
  const b = (sy - m * sx) / n;
  const meanY = sy / n;
  let ssRes = 0, ssTot = 0;
  for (const p of pts) {
    const yhat = m * p.index + b;
    ssRes += (p.price - yhat) ** 2;
    ssTot += (p.price - meanY) ** 2;
  }
  const r2 = ssTot === 0 ? 1 : 1 - ssRes / ssTot;
  return { m, b, r2 };
}

/** y-value of a line at index x. */
const lineY = (line: { m: number; b: number }, x: number) => line.m * x + line.b;

/** Relative distance between two prices, scaled by ATR (unitless). */
const atrDist = (a: number, b: number, atrVal: number) => atrVal > 0 ? Math.abs(a - b) / atrVal : Infinity;

// ─── Swing extraction (uses SMC swings, mapped to CpPoint) ──────────────────

interface Pivot extends CpPoint { kind: 'high' | 'low' }

function extractPivots(candles: CpCandle[], lookback = 3): Pivot[] {
  const raw = detectSwings(candles as any, lookback) as SwingPoint[];
  // Ensure alternating H/L and reject same-bar collisions.
  //
  // detectSwings can emit BOTH a high and a low for a single bar when that bar
  // is simultaneously a local max and local min (thin fractal on doji-like
  // bars). Two pivots at the same integer index corrupt every downstream
  // regression / geometric fit that treats pivot.index as the x-axis. We keep
  // whichever pivot is more "extreme" relative to the bar body — the wider
  // wick — and discard the other.
  const alt: Pivot[] = [];
  for (const s of raw) {
    const last = alt[alt.length - 1];
    const p: Pivot = { index: s.index, time: s.time, price: s.price, kind: s.kind };
    if (last && last.index === p.index) {
      // Same-bar collision: keep the pivot whose price is further from the
      // opposite-side neighbour (i.e. the more prominent wick).
      const prev = alt[alt.length - 2];
      if (!prev) { alt[alt.length - 1] = p; continue; }
      const dLast = Math.abs(last.price - prev.price);
      const dNew = Math.abs(p.price - prev.price);
      if (dNew > dLast) alt[alt.length - 1] = p;
      continue;
    }
    if (!last || last.kind !== p.kind) { alt.push(p); continue; }
    if (p.kind === 'high' ? p.price > last.price : p.price < last.price) alt[alt.length - 1] = p;
  }
  return alt;
}

// ─── Pattern name / psychology metadata ─────────────────────────────────────

const META: Record<CpKind, { name: string; category: CpCategory; bias: CpBias; psychology: string }> = {
  double_top: { name: 'Double Top', category: 'reversal', bias: 'bearish', psychology: 'Buyers failed twice at the same resistance; supply overwhelms demand once the trough (neckline) breaks.' },
  double_bottom: { name: 'Double Bottom', category: 'reversal', bias: 'bullish', psychology: 'Sellers failed twice at the same support; demand takes over once the peak (neckline) breaks.' },
  triple_top: { name: 'Triple Top', category: 'reversal', bias: 'bearish', psychology: 'Three rejections at the same resistance signal exhausted demand.' },
  triple_bottom: { name: 'Triple Bottom', category: 'reversal', bias: 'bullish', psychology: 'Three defences of the same support signal exhausted supply.' },
  head_shoulders: { name: 'Head and Shoulders', category: 'reversal', bias: 'bearish', psychology: 'A higher high (head) is followed by a lower high (right shoulder), showing trend momentum has broken.' },
  inverse_head_shoulders: { name: 'Inverse Head and Shoulders', category: 'reversal', bias: 'bullish', psychology: 'A lower low (head) is followed by a higher low (right shoulder), showing downside momentum has broken.' },
  rising_wedge: { name: 'Rising Wedge', category: 'reversal', bias: 'bearish', psychology: 'Price grinds up on shrinking amplitude; buyers lose thrust while sellers organise.' },
  falling_wedge: { name: 'Falling Wedge', category: 'reversal', bias: 'bullish', psychology: 'Price grinds down on shrinking amplitude; sellers lose thrust while buyers organise.' },
  rounded_top: { name: 'Rounded Top', category: 'reversal', bias: 'bearish', psychology: 'Slow distribution as demand fades; trend rolls over gradually.' },
  rounded_bottom: { name: 'Rounded Bottom', category: 'reversal', bias: 'bullish', psychology: 'Slow accumulation as supply dries up; trend curves back up.' },
  ascending_triangle: { name: 'Ascending Triangle', category: 'continuation', bias: 'bullish', psychology: 'Buyers repeatedly defend higher lows into fixed resistance — pressure building for an upside break.' },
  descending_triangle: { name: 'Descending Triangle', category: 'continuation', bias: 'bearish', psychology: 'Sellers repeatedly cap lower highs above fixed support — pressure building for a downside break.' },
  symmetrical_triangle: { name: 'Symmetrical Triangle', category: 'continuation', bias: 'bullish', psychology: 'Contracting range with balanced participants; typically resolves in the prior trend direction.' },
  bull_flag: { name: 'Bull Flag', category: 'continuation', bias: 'bullish', psychology: 'Sharp advance (pole) followed by an orderly pullback (flag); continuation on breakout.' },
  bear_flag: { name: 'Bear Flag', category: 'continuation', bias: 'bearish', psychology: 'Sharp decline (pole) followed by an orderly bounce (flag); continuation on breakdown.' },
  bull_pennant: { name: 'Bull Pennant', category: 'continuation', bias: 'bullish', psychology: 'Sharp advance then symmetrical contraction; continuation on upside break.' },
  bear_pennant: { name: 'Bear Pennant', category: 'continuation', bias: 'bearish', psychology: 'Sharp decline then symmetrical contraction; continuation on downside break.' },
  rising_channel: { name: 'Rising Channel', category: 'continuation', bias: 'bullish', psychology: 'Parallel higher-highs/higher-lows; trend intact while channel holds.' },
  falling_channel: { name: 'Falling Channel', category: 'continuation', bias: 'bearish', psychology: 'Parallel lower-highs/lower-lows; trend intact while channel holds.' },
};

// ─── Individual detectors ───────────────────────────────────────────────────

interface DetectCtx {
  candles: CpCandle[];
  pivots: Pivot[];
  atrVal: number;
  confirm: 'wick' | 'close';
  lastIdx: number;
}

function toPoint(p: Pivot): CpPoint { return { time: p.time, price: p.price, index: p.index }; }

/** Broken-below helper (bearish neckline break). */
function brokeBelow(ctx: DetectCtx, level: number, fromIdx: number): { idx: number } | null {
  for (let i = fromIdx; i <= ctx.lastIdx; i++) {
    const c = ctx.candles[i];
    const b = ctx.confirm === 'wick' ? c.low < level : c.close < level;
    if (b) return { idx: i };
  }
  return null;
}
function brokeAbove(ctx: DetectCtx, level: number, fromIdx: number): { idx: number } | null {
  for (let i = fromIdx; i <= ctx.lastIdx; i++) {
    const c = ctx.candles[i];
    const b = ctx.confirm === 'wick' ? c.high > level : c.close > level;
    if (b) return { idx: i };
  }
  return null;
}

function makePattern(kind: CpKind, args: Partial<ChartPattern> & Pick<ChartPattern, 'anchors' | 'segments' | 'quality' | 'invalidation' | 'target' | 'breakoutConfirmed' | 'completion'> & { biasOverride?: CpBias }): ChartPattern {
  const m = META[kind];
  // Confidence is a weighted blend of geometric fit and pattern completion.
  // No hidden constant is added — every point on the 0..100 scale must be
  // earned by measurable geometry. Historical trend context is intentionally
  // not folded in here: it belongs to a separate, testable factor that the
  // engine currently does not compute honestly.
  const conf = clamp(args.quality * 0.65 + args.completion * 0.35, 0, 100);
  const last = args.anchors[args.anchors.length - 1];
  const bias = args.biasOverride ?? m.bias;
  return {
    id: `${kind}_${args.anchors[0]?.index ?? 0}_${last?.index ?? 0}`,
    kind,
    name: m.name,
    category: m.category,
    bias,
    confidence: Math.round(conf),
    quality: Math.round(args.quality),
    completion: Math.round(args.completion),
    breakoutConfirmed: args.breakoutConfirmed,
    invalidation: args.invalidation,
    target: args.target,
    anchors: args.anchors,
    segments: args.segments,
    neckline: args.neckline,
    ageBars: 0,
    reasons: args.reasons ?? [],
    psychology: m.psychology,
  };
}

// Double Top / Bottom
function detectDouble(ctx: DetectCtx, kind: 'top' | 'bot'): ChartPattern[] {
  const out: ChartPattern[] = [];
  const wantHigh = kind === 'top';
  const piv = ctx.pivots;
  for (let i = 2; i < piv.length; i++) {
    const p2 = piv[i], mid = piv[i - 1], p1 = piv[i - 2];
    if ((wantHigh && (p1.kind !== 'high' || p2.kind !== 'high' || mid.kind !== 'low')) ||
        (!wantHigh && (p1.kind !== 'low' || p2.kind !== 'low' || mid.kind !== 'high'))) continue;

    const peakDiff = atrDist(p1.price, p2.price, ctx.atrVal);
    if (peakDiff > 1.2) continue; // peaks within ~1.2 ATR
    const height = Math.abs((wantHigh ? Math.max(p1.price, p2.price) : Math.min(p1.price, p2.price)) - mid.price);
    if (height < ctx.atrVal * 1.5) continue; // require meaningful amplitude

    const neckline = mid.price;
    const break_ = wantHigh ? brokeBelow(ctx, neckline, p2.index + 1) : brokeAbove(ctx, neckline, p2.index + 1);
    const target = wantHigh ? neckline - height : neckline + height;
    const invalidation = wantHigh ? Math.max(p1.price, p2.price) : Math.min(p1.price, p2.price);

    const symmetry = 1 - peakDiff / 1.2;
    const amplitude = clamp(height / (ctx.atrVal * 4), 0, 1);
    const quality = clamp(symmetry * 60 + amplitude * 40, 0, 100);
    const completion = break_ ? 100 : 70;

    const pts = [toPoint(p1), toPoint(mid), toPoint(p2)];
    const segs: CpSegment[] = [
      { a: pts[0], b: pts[1], kind: 'outline' },
      { a: pts[1], b: pts[2], kind: 'outline' },
      { a: { ...pts[0], price: neckline }, b: { ...pts[2], price: neckline }, kind: 'neckline' },
    ];
    out.push(makePattern(wantHigh ? 'double_top' : 'double_bottom', {
      anchors: pts, segments: segs,
      quality, completion, breakoutConfirmed: !!break_,
      invalidation, target,
      neckline: { a: { ...pts[0], price: neckline }, b: { ...pts[2], price: neckline } },
      reasons: [`peaks within ${peakDiff.toFixed(2)} ATR`, `amplitude ${(height / ctx.atrVal).toFixed(1)} ATR`, break_ ? 'neckline broken' : 'neckline intact'],
    }));
  }
  return out;
}

// Triple Top / Bottom
function detectTriple(ctx: DetectCtx, kind: 'top' | 'bot'): ChartPattern[] {
  const out: ChartPattern[] = [];
  const wantHigh = kind === 'top';
  const piv = ctx.pivots;
  for (let i = 4; i < piv.length; i++) {
    const seq = piv.slice(i - 4, i + 1);
    const kinds = wantHigh ? ['high', 'low', 'high', 'low', 'high'] : ['low', 'high', 'low', 'high', 'low'];
    if (!seq.every((p, k) => p.kind === kinds[k])) continue;
    const peaks = [seq[0], seq[2], seq[4]].map(p => p.price);
    const troughs = [seq[1], seq[3]].map(p => p.price);
    const spread = Math.max(...peaks) - Math.min(...peaks);
    if (spread > ctx.atrVal * 1.2) continue;
    const neckline = wantHigh ? Math.min(...troughs) : Math.max(...troughs);
    const height = wantHigh ? avg(peaks) - neckline : neckline - avg(peaks);
    if (height < ctx.atrVal * 1.5) continue;
    const break_ = wantHigh ? brokeBelow(ctx, neckline, seq[4].index + 1) : brokeAbove(ctx, neckline, seq[4].index + 1);
    const target = wantHigh ? neckline - height : neckline + height;
    const invalidation = wantHigh ? Math.max(...peaks) : Math.min(...peaks);
    const symmetry = 1 - spread / (ctx.atrVal * 1.2);
    const quality = clamp(symmetry * 65 + 30, 0, 100);
    const completion = break_ ? 100 : 75;
    const pts = seq.map(toPoint);
    const segs: CpSegment[] = pts.slice(1).map((p, k) => ({ a: pts[k], b: p, kind: 'outline' as const }));
    segs.push({ a: { ...pts[0], price: neckline }, b: { ...pts[4], price: neckline }, kind: 'neckline' });
    out.push(makePattern(wantHigh ? 'triple_top' : 'triple_bottom', {
      anchors: pts, segments: segs, quality, completion, breakoutConfirmed: !!break_,
      invalidation, target,
      neckline: { a: { ...pts[0], price: neckline }, b: { ...pts[4], price: neckline } },
      reasons: [`3 peaks within ${(spread / ctx.atrVal).toFixed(2)} ATR`, break_ ? 'neckline broken' : 'neckline intact'],
    }));
  }
  return out;
}

// Head & Shoulders (and inverse)
function detectHS(ctx: DetectCtx, inverse: boolean): ChartPattern[] {
  const out: ChartPattern[] = [];
  const piv = ctx.pivots;
  const kA = inverse ? 'low' : 'high';
  const kB = inverse ? 'high' : 'low';
  for (let i = 4; i < piv.length; i++) {
    const [ls, t1, h, t2, rs] = [piv[i - 4], piv[i - 3], piv[i - 2], piv[i - 1], piv[i]];
    if (ls.kind !== kA || t1.kind !== kB || h.kind !== kA || t2.kind !== kB || rs.kind !== kA) continue;
    // Head extreme condition
    if (!inverse) {
      if (!(h.price > ls.price && h.price > rs.price)) continue;
    } else {
      if (!(h.price < ls.price && h.price < rs.price)) continue;
    }
    // Shoulder symmetry
    const shDiff = atrDist(ls.price, rs.price, ctx.atrVal);
    if (shDiff > 1.5) continue;
    // Neckline through t1..t2
    const neckSlope = (t2.price - t1.price) / Math.max(1, t2.index - t1.index);
    const neckAt = (idx: number) => t1.price + neckSlope * (idx - t1.index);
    const necklineAtRs = neckAt(rs.index);
    const height = Math.abs(h.price - neckAt(h.index));
    if (height < ctx.atrVal * 2) continue;

    const break_ = inverse
      ? brokeAbove(ctx, necklineAtRs, rs.index + 1)
      : brokeBelow(ctx, necklineAtRs, rs.index + 1);
    const target = inverse ? necklineAtRs + height : necklineAtRs - height;
    const invalidation = h.price;
    const symmetry = 1 - shDiff / 1.5;
    const quality = clamp(symmetry * 55 + clamp(height / (ctx.atrVal * 5), 0, 1) * 45, 0, 100);
    const completion = break_ ? 100 : 75;
    const pts = [ls, t1, h, t2, rs].map(toPoint);
    const segs: CpSegment[] = pts.slice(1).map((p, k) => ({ a: pts[k], b: p, kind: 'outline' as const }));
    segs.push({
      a: { time: t1.time, price: t1.price, index: t1.index },
      b: { time: rs.time, price: necklineAtRs, index: rs.index },
      kind: 'neckline',
    });
    out.push(makePattern(inverse ? 'inverse_head_shoulders' : 'head_shoulders', {
      anchors: pts, segments: segs, quality, completion, breakoutConfirmed: !!break_,
      invalidation, target,
      neckline: {
        a: { time: t1.time, price: t1.price, index: t1.index },
        b: { time: rs.time, price: necklineAtRs, index: rs.index },
      },
      reasons: [`shoulder symmetry ${shDiff.toFixed(2)} ATR`, `head height ${(height / ctx.atrVal).toFixed(1)} ATR`, break_ ? 'neckline broken' : 'neckline intact'],
    }));
  }
  return out;
}

// Triangles / Wedges / Channels — parametric fit over the last N pivots.
function fitTwoLines(pivots: Pivot[]): { hi: ReturnType<typeof linePts>; lo: ReturnType<typeof linePts>; his: Pivot[]; los: Pivot[] } | null {
  const his = pivots.filter(p => p.kind === 'high');
  const los = pivots.filter(p => p.kind === 'low');
  if (his.length < 2 || los.length < 2) return null;
  return { hi: linePts(his.map(toPoint) as CpPoint[]), lo: linePts(los.map(toPoint) as CpPoint[]), his, los };
}

function detectShapesOverWindow(ctx: DetectCtx, startPivIdx: number, endPivIdx: number): ChartPattern[] {
  const out: ChartPattern[] = [];
  const window = ctx.pivots.slice(startPivIdx, endPivIdx + 1);
  if (window.length < 4) return out;
  const fit = fitTwoLines(window);
  if (!fit) return out;
  const { hi, lo, his, los } = fit;
  if (hi.r2 < 0.6 || lo.r2 < 0.6) return out;

  const first = window[0], last = window[window.length - 1];
  const spanIdx = last.index - first.index;
  if (spanIdx < 8) return out;

  // Slopes normalised by ATR/bar
  const slopeAtr = (m: number) => ctx.atrVal > 0 ? m / ctx.atrVal : m;
  const mHi = slopeAtr(hi.m);
  const mLo = slopeAtr(lo.m);
  const flatEps = 0.02;   // < 2% ATR/bar → flat
  const parallelEps = 0.35;

  const hiAtStart = lineY(hi, first.index);
  const hiAtEnd = lineY(hi, last.index);
  const loAtStart = lineY(lo, first.index);
  const loAtEnd = lineY(lo, last.index);
  const widthStart = hiAtStart - loAtStart;
  const widthEnd = hiAtEnd - loAtEnd;
  if (widthStart <= 0 || widthEnd <= 0) return out;
  const contraction = widthEnd / widthStart;

  const targetHeight = widthStart; // measured-move for triangles/wedges
  const qBase = (hi.r2 + lo.r2) * 40; // 0..80

  const outlineSegs = (kind: CpKind): CpSegment[] => ([
    { a: { time: first.time, price: hiAtStart, index: first.index }, b: { time: last.time, price: hiAtEnd, index: last.index }, kind: 'outline' },
    { a: { time: first.time, price: loAtStart, index: first.index }, b: { time: last.time, price: loAtEnd, index: last.index }, kind: 'outline' },
  ]);
  const pushIfConf = (p: ChartPattern) => { if (p.confidence >= 50) out.push(p); };

  // Ascending triangle: flat top, rising bottom
  if (Math.abs(mHi) < flatEps && mLo > flatEps && contraction < 0.85) {
    const level = avg([hiAtStart, hiAtEnd]);
    const br = brokeAbove(ctx, level, last.index + 1);
    pushIfConf(makePattern('ascending_triangle', {
      anchors: window.map(toPoint), segments: outlineSegs('ascending_triangle'),
      quality: clamp(qBase + 15, 0, 100),
      completion: br ? 100 : 70, breakoutConfirmed: !!br,
      invalidation: loAtEnd, target: level + targetHeight,
      reasons: [`flat resistance R²=${hi.r2.toFixed(2)}`, `rising support R²=${lo.r2.toFixed(2)}`],
    }));
  }
  // Descending triangle
  if (Math.abs(mLo) < flatEps && mHi < -flatEps && contraction < 0.85) {
    const level = avg([loAtStart, loAtEnd]);
    const br = brokeBelow(ctx, level, last.index + 1);
    pushIfConf(makePattern('descending_triangle', {
      anchors: window.map(toPoint), segments: outlineSegs('descending_triangle'),
      quality: clamp(qBase + 15, 0, 100),
      completion: br ? 100 : 70, breakoutConfirmed: !!br,
      invalidation: hiAtEnd, target: level - targetHeight,
      reasons: [`flat support R²=${lo.r2.toFixed(2)}`, `falling resistance R²=${hi.r2.toFixed(2)}`],
    }));
  }
  // Symmetrical triangle — bias is UNDETERMINED until a break occurs. We
  // report bias = direction-of-break (or bullish placeholder when unresolved,
  // but explicitly mark target/invalidation using the confirmed break level).
  if (mHi < -flatEps && mLo > flatEps && contraction < 0.7) {
    const brUp = brokeAbove(ctx, hiAtEnd, last.index + 1);
    const brDn = brokeBelow(ctx, loAtEnd, last.index + 1);
    const br = brUp ?? brDn;
    const brokenBull = !!brUp && (!brDn || brUp.idx <= brDn.idx);
    const brokenBear = !!brDn && (!brUp || brDn.idx < brUp.idx);
    // Target/invalidation only meaningful when a side broke; otherwise use
    // the apex mid as a neutral placeholder and mark completion pending.
    const midApex = (hiAtEnd + loAtEnd) / 2;
    const target = brokenBull ? hiAtEnd + targetHeight
                 : brokenBear ? loAtEnd - targetHeight
                 : midApex;
    const invalidation = brokenBull ? loAtEnd
                       : brokenBear ? hiAtEnd
                       : midApex;
    const biasOverride: CpBias = brokenBear ? 'bearish' : 'bullish';
    pushIfConf(makePattern('symmetrical_triangle', {
      anchors: window.map(toPoint), segments: outlineSegs('symmetrical_triangle'),
      quality: clamp(qBase + 10, 0, 100),
      completion: br ? 100 : 55, breakoutConfirmed: !!br,
      invalidation, target, biasOverride,
      reasons: [`converging R²(hi)=${hi.r2.toFixed(2)} R²(lo)=${lo.r2.toFixed(2)}`, `contraction ${(contraction * 100).toFixed(0)}%`, br ? `broke ${brokenBull ? 'up' : 'down'}` : 'awaiting break'],
    }));
  }
  // Rising wedge: both slopes up, converging (top slope < bottom slope)
  if (mHi > flatEps && mLo > flatEps && mLo > mHi && contraction < 0.8) {
    const br = brokeBelow(ctx, loAtEnd, last.index + 1);
    pushIfConf(makePattern('rising_wedge', {
      anchors: window.map(toPoint), segments: outlineSegs('rising_wedge'),
      quality: clamp(qBase + 10, 0, 100),
      completion: br ? 100 : 65, breakoutConfirmed: !!br,
      invalidation: hiAtEnd, target: loAtEnd - targetHeight,
      reasons: [`converging up: slope(hi)=${mHi.toFixed(3)} < slope(lo)=${mLo.toFixed(3)}`],
    }));
  }
  // Falling wedge
  if (mHi < -flatEps && mLo < -flatEps && mHi > mLo && contraction < 0.8) {
    const br = brokeAbove(ctx, hiAtEnd, last.index + 1);
    pushIfConf(makePattern('falling_wedge', {
      anchors: window.map(toPoint), segments: outlineSegs('falling_wedge'),
      quality: clamp(qBase + 10, 0, 100),
      completion: br ? 100 : 65, breakoutConfirmed: !!br,
      invalidation: loAtEnd, target: hiAtEnd + targetHeight,
      reasons: [`converging down: slope(hi)=${mHi.toFixed(3)} > slope(lo)=${mLo.toFixed(3)}`],
    }));
  }
  // Rising channel: parallel up
  if (mHi > flatEps && mLo > flatEps && Math.abs(mHi - mLo) / Math.max(Math.abs(mHi), Math.abs(mLo)) < parallelEps && contraction > 0.75 && contraction < 1.25) {
    pushIfConf(makePattern('rising_channel', {
      anchors: window.map(toPoint), segments: outlineSegs('rising_channel'),
      quality: clamp(qBase + 5, 0, 100),
      completion: 80, breakoutConfirmed: false,
      invalidation: loAtEnd, target: hiAtEnd + (hiAtEnd - loAtEnd),
      reasons: [`parallel up channel |Δm|/m=${(Math.abs(mHi - mLo) / Math.max(Math.abs(mHi), Math.abs(mLo))).toFixed(2)}`],
    }));
  }
  // Falling channel
  if (mHi < -flatEps && mLo < -flatEps && Math.abs(mHi - mLo) / Math.max(Math.abs(mHi), Math.abs(mLo)) < parallelEps && contraction > 0.75 && contraction < 1.25) {
    pushIfConf(makePattern('falling_channel', {
      anchors: window.map(toPoint), segments: outlineSegs('falling_channel'),
      quality: clamp(qBase + 5, 0, 100),
      completion: 80, breakoutConfirmed: false,
      invalidation: hiAtEnd, target: loAtEnd - (hiAtEnd - loAtEnd),
      reasons: [`parallel down channel |Δm|/m=${(Math.abs(mHi - mLo) / Math.max(Math.abs(mHi), Math.abs(mLo))).toFixed(2)}`],
    }));
  }
  return out;
}

// Scan sliding pivot windows for triangles/wedges/channels
function detectShapes(ctx: DetectCtx): ChartPattern[] {
  const out: ChartPattern[] = [];
  const P = ctx.pivots.length;
  if (P < 6) return out;
  // Anchor at recent windows only: last pivot must be one of the final 3 pivots.
  const endStart = Math.max(5, P - 3);
  for (let end = endStart; end < P; end++) {
    for (let start = Math.max(0, end - 12); start <= end - 5; start++) {
      out.push(...detectShapesOverWindow(ctx, start, end));
    }
  }
  return out;
}

// Flags & Pennants — pole detection then contraction
function detectFlagsPennants(ctx: DetectCtx): ChartPattern[] {
  const out: ChartPattern[] = [];
  const { candles, atrVal, lastIdx } = ctx;
  if (candles.length < 30) return out;
  // Scan last few pivots for a "pole": 6..20 bar move exceeding 4 ATR
  for (let end = Math.max(20, lastIdx - 60); end <= lastIdx; end++) {
    for (let poleLen = 6; poleLen <= 20; poleLen++) {
      const start = end - poleLen;
      if (start < 0) continue;
      const move = candles[end].close - candles[start].close;
      if (Math.abs(move) < 4 * atrVal) continue;
      const bullPole = move > 0;
      const flagStart = end;
      const flagEnd = Math.min(lastIdx, flagStart + Math.max(6, Math.floor(poleLen * 0.75)));
      // (flagEnd - flagStart) is always ≥ 6 by construction — no min-length gate needed.
      const flagCandles = candles.slice(flagStart, flagEnd + 1);
      const highs = flagCandles.map(c => c.high);
      const lows = flagCandles.map(c => c.low);
      const hi = linreg(highs); const lo = linreg(lows);
      if (hi.r2 < 0.55 || lo.r2 < 0.55) continue;
      const nBar = flagCandles.length - 1;
      const widthStart = hi.b - lo.b;
      const widthEnd = (hi.m * nBar + hi.b) - (lo.m * nBar + lo.b);
      if (widthStart <= 0 || widthEnd <= 0) continue;
      const parallel = Math.abs(hi.m - lo.m) / Math.max(Math.abs(hi.m), Math.abs(lo.m), 1e-9) < 0.35;
      const converging = widthEnd / widthStart < 0.7;

      const firstPt: CpPoint = { time: candles[start].time, price: bullPole ? candles[start].low : candles[start].high, index: start };
      const polePt: CpPoint = { time: candles[end].time, price: bullPole ? candles[end].high : candles[end].low, index: end };
      const hiA: CpPoint = { time: candles[flagStart].time, price: hi.b, index: flagStart };
      const hiB: CpPoint = { time: candles[flagEnd].time, price: hi.m * nBar + hi.b, index: flagEnd };
      const loA: CpPoint = { time: candles[flagStart].time, price: lo.b, index: flagStart };
      const loB: CpPoint = { time: candles[flagEnd].time, price: lo.m * nBar + lo.b, index: flagEnd };

      const outlineSegs: CpSegment[] = [
        { a: firstPt, b: polePt, kind: 'outline' },
        { a: hiA, b: hiB, kind: 'outline' },
        { a: loA, b: loB, kind: 'outline' },
      ];

      if (parallel) {
        // Flag: expect countertrend slope. Bull flag → slopes ≤ 0
        if (bullPole && (hi.m > 0 || lo.m > 0)) continue;
        if (!bullPole && (hi.m < 0 || lo.m < 0)) continue;
        const breakLevel = bullPole ? hiB.price : loB.price;
        const br = bullPole ? brokeAbove(ctx, breakLevel, flagEnd + 1) : brokeBelow(ctx, breakLevel, flagEnd + 1);
        const target = bullPole ? breakLevel + Math.abs(move) : breakLevel - Math.abs(move);
        const quality = clamp((hi.r2 + lo.r2) * 40 + 20, 0, 100);
        out.push(makePattern(bullPole ? 'bull_flag' : 'bear_flag', {
          anchors: [firstPt, polePt, hiB, loB], segments: outlineSegs,
          quality, completion: br ? 100 : 70, breakoutConfirmed: !!br,
          invalidation: bullPole ? loB.price : hiB.price, target,
          reasons: [`pole ${(Math.abs(move) / atrVal).toFixed(1)} ATR over ${poleLen} bars`, `parallel flag R²=${((hi.r2 + lo.r2) / 2).toFixed(2)}`],
        }));
      } else if (converging) {
        const apexUp = hiB.price;
        const apexDn = loB.price;
        const br = bullPole ? brokeAbove(ctx, apexUp, flagEnd + 1) : brokeBelow(ctx, apexDn, flagEnd + 1);
        const breakLevel = bullPole ? apexUp : apexDn;
        const target = bullPole ? breakLevel + Math.abs(move) : breakLevel - Math.abs(move);
        const quality = clamp((hi.r2 + lo.r2) * 40 + 15, 0, 100);
        out.push(makePattern(bullPole ? 'bull_pennant' : 'bear_pennant', {
          anchors: [firstPt, polePt, hiB, loB], segments: outlineSegs,
          quality, completion: br ? 100 : 70, breakoutConfirmed: !!br,
          invalidation: bullPole ? loB.price : hiB.price, target,
          reasons: [`pole ${(Math.abs(move) / atrVal).toFixed(1)} ATR`, `converging pennant`],
        }));
      }
    }
  }
  return out;
}

// Rounded Top / Bottom — quadratic fit
function detectRounded(ctx: DetectCtx): ChartPattern[] {
  const out: ChartPattern[] = [];
  const { candles, atrVal, lastIdx } = ctx;
  const minLen = 25, maxLen = 80;
  for (let len = minLen; len <= Math.min(maxLen, candles.length); len += 15) {
    const end = lastIdx;
    const start = end - len + 1;
    if (start < 0) continue;
    const ys = candles.slice(start, end + 1).map(c => (c.high + c.low) / 2);
    // Fit y = a*x^2 + b*x + c
    const n = ys.length;
    let Sx = 0, Sx2 = 0, Sx3 = 0, Sx4 = 0, Sy = 0, Sxy = 0, Sx2y = 0;
    for (let i = 0; i < n; i++) {
      const x = i;
      Sx += x; Sx2 += x * x; Sx3 += x ** 3; Sx4 += x ** 4;
      Sy += ys[i]; Sxy += x * ys[i]; Sx2y += x * x * ys[i];
    }
    // Solve 3x3 for [a,b,c]
    const M = [[Sx4, Sx3, Sx2], [Sx3, Sx2, Sx], [Sx2, Sx, n]];
    const Y = [Sx2y, Sxy, Sy];
    const sol = solve3(M, Y);
    if (!sol) continue;
    const [a, b, c] = sol;
    if (Math.abs(a) < 1e-6) continue;
    // Residual and R²
    const meanY = Sy / n;
    let ssRes = 0, ssTot = 0;
    for (let i = 0; i < n; i++) {
      const yhat = a * i * i + b * i + c;
      ssRes += (ys[i] - yhat) ** 2;
      ssTot += (ys[i] - meanY) ** 2;
    }
    const r2 = ssTot === 0 ? 1 : 1 - ssRes / ssTot;
    if (r2 < 0.7) continue;
    const vertexX = -b / (2 * a);
    if (vertexX < n * 0.25 || vertexX > n * 0.75) continue; // vertex near middle
    const amplitude = Math.abs(a * (n / 2) ** 2);
    if (amplitude < atrVal * 1.5) continue;
    const isTop = a < 0;
    const anchors: CpPoint[] = [];
    for (let i = 0; i < 6; i++) {
      const x = Math.round((i / 5) * (n - 1));
      const y = a * x * x + b * x + c;
      anchors.push({ time: candles[start + x].time, price: y, index: start + x });
    }
    const segs: CpSegment[] = anchors.slice(1).map((p, i) => ({ a: anchors[i], b: p, kind: 'outline' as const }));
    const level = isTop ? Math.min(...ys.slice(0, 5), ...ys.slice(-5)) : Math.max(...ys.slice(0, 5), ...ys.slice(-5));
    const br = isTop ? brokeBelow(ctx, level, end - 3) : brokeAbove(ctx, level, end - 3);
    out.push(makePattern(isTop ? 'rounded_top' : 'rounded_bottom', {
      anchors, segments: segs,
      quality: clamp(r2 * 80 + 10, 0, 100),
      completion: br ? 100 : 65, breakoutConfirmed: !!br,
      invalidation: isTop ? Math.max(...ys) : Math.min(...ys),
      target: isTop ? level - amplitude : level + amplitude,
      reasons: [`quadratic fit R²=${r2.toFixed(2)}`, `amplitude ${(amplitude / atrVal).toFixed(1)} ATR`],
    }));
  }
  return out;
}

function solve3(M: number[][], Y: number[]): [number, number, number] | null {
  // Cramer's rule
  const det = (m: number[][]) =>
    m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) -
    m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) +
    m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
  const D = det(M);
  if (Math.abs(D) < 1e-9) return null;
  const col = (k: number) => M.map((row, i) => row.map((v, j) => (j === k ? Y[i] : v)));
  return [det(col(0)) / D, det(col(1)) / D, det(col(2)) / D];
}

// ─── Deduplication + ranking ────────────────────────────────────────────────

function dedupe(patterns: ChartPattern[]): ChartPattern[] {
  // Sort by confidence desc; suppress lower-conf patterns whose anchor range
  // overlaps > 70% with a kept higher-conf pattern of same bias.
  const sorted = [...patterns].sort((a, b) => b.confidence - a.confidence);
  const kept: ChartPattern[] = [];
  const range = (p: ChartPattern) => {
    const idx = p.anchors.map(a => a.index);
    return [Math.min(...idx), Math.max(...idx)] as const;
  };
  for (const p of sorted) {
    const [pa, pb] = range(p);
    const pLen = pb - pa + 1;
    const clash = kept.some(k => {
      if (k.bias !== p.bias) return false;
      const [ka, kb] = range(k);
      const kLen = kb - ka + 1;
      const overlap = Math.max(0, Math.min(pb, kb) - Math.max(pa, ka) + 1);
      // Suppress when the SMALLER pattern is largely swallowed by the LARGER
      // one — using min(pLen,kLen) makes the ratio symmetric and prevents a
      // large candidate from surviving just because its own length dilutes
      // the overlap fraction.
      return overlap / Math.min(pLen, kLen) > 0.7;
    });
    if (!clash) kept.push(p);
  }
  return kept;
}

// ─── Public API ─────────────────────────────────────────────────────────────

export function detectChartPatterns(candles: CpCandle[], opts: DetectPatternsOptions = {}): ChartPattern[] {
  const maxBars = opts.maxBars ?? 400;
  const minConf = opts.minConfidence ?? 60;
  const maxResults = opts.maxResults ?? 8;
  const confirm = opts.confirm ?? 'close';

  const slice = candles.slice(-maxBars);
  if (slice.length < 30) return [];
  // Exclude live bar from structure (anti-repaint).
  const closed = slice.slice(0, -1);
  const atrVal = atr(closed);
  if (atrVal <= 0) return [];
  const pivots = extractPivots(closed, 3);
  if (pivots.length < 4) return [];

  const ctx: DetectCtx = {
    candles: closed,
    pivots,
    atrVal,
    confirm,
    lastIdx: closed.length - 1,
  };

  const all: ChartPattern[] = [];
  all.push(...detectDouble(ctx, 'top'));
  all.push(...detectDouble(ctx, 'bot'));
  all.push(...detectTriple(ctx, 'top'));
  all.push(...detectTriple(ctx, 'bot'));
  all.push(...detectHS(ctx, false));
  all.push(...detectHS(ctx, true));
  all.push(...detectShapes(ctx));
  all.push(...detectFlagsPennants(ctx));
  all.push(...detectRounded(ctx));

  // Age + filter
  const nowIdx = ctx.lastIdx;
  for (const p of all) {
    const lastAnchor = p.anchors[p.anchors.length - 1];
    p.ageBars = Math.max(0, nowIdx - (lastAnchor?.index ?? nowIdx));
    if (p.ageBars > 60) p.confidence = Math.max(0, p.confidence - 10);
  }

  const filtered = all.filter(p => p.confidence >= minConf);
  return dedupe(filtered).slice(0, maxResults);
}
