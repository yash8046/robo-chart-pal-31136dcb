// Smart auto-drawing math — pure, no chart/library deps.
// Each function returns plain data the renderer can feed into a LineSeries.
// All inputs are normalized {time, open, high, low, close, volume?} arrays.

export interface Bar { time: any; open: number; high: number; low: number; close: number; volume?: number }
export interface LinePoint { time: any; value: number }
export interface SRLevel { price: number; strength: number; kind: 'support' | 'resistance' }
export interface TrendlineSegment { from: LinePoint; to: LinePoint; kind: 'up' | 'down' }
export interface FibLevels {
  from: LinePoint; to: LinePoint;
  levels: { ratio: number; price: number; label: string }[];
}

// ───────────── Anchored VWAP ─────────────
// Volume-weighted average from anchorIdx → end. Falls back to typical-price
// average when volume is missing (synthesizes per-bar volume = 1).
export function anchoredVWAP(bars: Bar[], anchorIdx = 0): LinePoint[] {
  if (!bars.length) return [];
  const start = Math.max(0, Math.min(anchorIdx, bars.length - 1));
  const out: LinePoint[] = [];
  let pv = 0, vv = 0;
  for (let i = start; i < bars.length; i++) {
    const b = bars[i];
    const typical = (b.high + b.low + b.close) / 3;
    const vol = b.volume && b.volume > 0 ? b.volume : 1;
    pv += typical * vol;
    vv += vol;
    out.push({ time: b.time, value: vv ? pv / vv : typical });
  }
  return out;
}

// ───────────── Swing detection (used by S/R + trendlines) ─────────────
interface Swing { idx: number; price: number; time: any; kind: 'high' | 'low' }

function findSwings(bars: Bar[], lookback = 3): Swing[] {
  const out: Swing[] = [];
  for (let i = lookback; i < bars.length - lookback; i++) {
    let isHigh = true, isLow = true;
    for (let j = 1; j <= lookback; j++) {
      if (bars[i].high <= bars[i - j].high || bars[i].high <= bars[i + j].high) isHigh = false;
      if (bars[i].low  >= bars[i - j].low  || bars[i].low  >= bars[i + j].low ) isLow = false;
      if (!isHigh && !isLow) break;
    }
    if (isHigh) out.push({ idx: i, price: bars[i].high, time: bars[i].time, kind: 'high' });
    else if (isLow) out.push({ idx: i, price: bars[i].low, time: bars[i].time, kind: 'low' });
  }
  return out;
}

// ───────────── Auto Support/Resistance ─────────────
// Cluster swing prices within `tolPct` of each other; keep up to `maxLevels`
// strongest clusters (strength = number of swings in cluster).
export function autoSupportResistance(
  bars: Bar[], { tolPct = 0.4, maxLevels = 6, lookback = 3 } = {},
): SRLevel[] {
  if (bars.length < lookback * 2 + 1) return [];
  const swings = findSwings(bars, lookback);
  if (!swings.length) return [];

  // Sort by price, then cluster sequentially.
  const sorted = [...swings].sort((a, b) => a.price - b.price);
  const clusters: { price: number; strength: number; highs: number; lows: number }[] = [];
  for (const s of sorted) {
    const last = clusters[clusters.length - 1];
    if (last && Math.abs(s.price - last.price) / last.price * 100 <= tolPct) {
      // Weighted average so the cluster center drifts toward member density.
      last.price = (last.price * last.strength + s.price) / (last.strength + 1);
      last.strength += 1;
      if (s.kind === 'high') last.highs += 1; else last.lows += 1;
    } else {
      clusters.push({ price: s.price, strength: 1, highs: s.kind === 'high' ? 1 : 0, lows: s.kind === 'low' ? 1 : 0 });
    }
  }

  const lastClose = bars[bars.length - 1].close;
  return clusters
    .filter(c => c.strength >= 2)
    .sort((a, b) => b.strength - a.strength)
    .slice(0, maxLevels)
    .map(c => ({
      price: +c.price.toFixed(4),
      strength: c.strength,
      kind: c.price >= lastClose ? 'resistance' : 'support',
    }));
}

// ───────────── Auto Trendlines ─────────────
// Connects two most-recent swing highs (down-trendline) and two most-recent
// swing lows (up-trendline). Extends past the last bar by ~12% of the range.
export function autoTrendlines(bars: Bar[], lookback = 3): TrendlineSegment[] {
  if (bars.length < lookback * 2 + 4) return [];
  const swings = findSwings(bars, lookback);
  const highs = swings.filter(s => s.kind === 'high').slice(-3);
  const lows  = swings.filter(s => s.kind === 'low').slice(-3);
  const out: TrendlineSegment[] = [];
  const extendIdx = Math.max(0, Math.min(bars.length - 1, bars.length - 1));
  const extendTime = bars[extendIdx].time;

  if (highs.length >= 2) {
    const a = highs[highs.length - 2], b = highs[highs.length - 1];
    // Project the line to the latest bar.
    const slope = (b.price - a.price) / Math.max(1, b.idx - a.idx);
    const projected = b.price + slope * (extendIdx - b.idx);
    out.push({ from: { time: a.time, value: a.price }, to: { time: extendTime, value: projected }, kind: 'down' });
  }
  if (lows.length >= 2) {
    const a = lows[lows.length - 2], b = lows[lows.length - 1];
    const slope = (b.price - a.price) / Math.max(1, b.idx - a.idx);
    const projected = b.price + slope * (extendIdx - b.idx);
    out.push({ from: { time: a.time, value: a.price }, to: { time: extendTime, value: projected }, kind: 'up' });
  }
  return out;
}

// ───────────── Auto Fibonacci Retracement ─────────────
// Anchored at the highest high & lowest low within `recent` bars (default
// last 120). Direction inferred by which extremum is more recent.
export function autoFib(bars: Bar[], recent = 120): FibLevels | null {
  if (!bars.length) return null;
  const start = Math.max(0, bars.length - recent);
  let hiIdx = start, loIdx = start;
  for (let i = start; i < bars.length; i++) {
    if (bars[i].high > bars[hiIdx].high) hiIdx = i;
    if (bars[i].low  < bars[loIdx].low ) loIdx = i;
  }
  const hi = bars[hiIdx], lo = bars[loIdx];
  if (hi.high === lo.low) return null;

  const upMove = hiIdx > loIdx; // most recent extremum
  const from: LinePoint = upMove ? { time: lo.time, value: lo.low } : { time: hi.time, value: hi.high };
  const to:   LinePoint = upMove ? { time: hi.time, value: hi.high } : { time: lo.time, value: lo.low };
  const range = to.value - from.value;
  const ratios = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];
  const levels = ratios.map(r => ({
    ratio: r,
    price: +(from.value + range * r).toFixed(4),
    label: r === 0 || r === 1 ? `${(r * 100).toFixed(0)}%` : `${(r * 100).toFixed(1)}%`,
  }));
  return { from, to, levels };
}
