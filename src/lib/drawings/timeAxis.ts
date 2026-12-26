/**
 * Where a moment lies on the chart. The chart library only knows moments that have a candle: it answers
 * nothing for any other, and puts a position between two candles at the left edge. A drawing made on
 * 5-minute candles therefore vanished on the daily chart. Here every moment has a place: on its candle,
 * between two candles, or in the empty space before the first and after the last.
 */
export interface TimeAxis {
  toX: (time: number) => number | null;
  /** `snap` moves it onto the nearest candle, also in the empty space. */
  toTime: (x: number, snap?: boolean) => number | null;
  /** Position of the candle closest to x; -1 without candles. */
  nearest: (x: number) => number;
  /** Candles between two moments, in the empty space as many as would fit. */
  bars: (a: number, b: number) => number;
  spacing: number;
}

/** Older versions saved the position of the candle instead of its time when a point lay beyond the last one. */
const OLDEST_TIME = 100_000_000;

/** Seconds of a chart time: a number, "2026-12-24", or { year, month, day }. */
export function toSeconds(time: unknown): number {
  if (typeof time === 'number') return time;
  if (typeof time === 'string') return Date.parse(time.length === 10 ? `${time}T00:00:00Z` : time) / 1000;
  const t = time as { year: number; month: number; day: number };
  return Date.UTC(t.year, t.month - 1, t.day) / 1000;
}

/** Usual distance of two candles. The median, because nights and weekends are longer. */
export function candleStep(times: readonly number[]): number {
  const gaps: number[] = [];
  for (let i = Math.max(1, times.length - 60); i < times.length; i++) gaps.push(times[i] - times[i - 1]);
  gaps.sort((a, b) => a - b);
  return gaps[gaps.length >> 1] || 60;
}

/** `xAt` gives the place of the candle with that position in `times`. */
export function timeAxis(times: readonly number[], xAt: (index: number) => number | null, fallbackSpacing = 6): TimeAxis {
  const n = times.length;
  const step = candleStep(times);
  const x0 = n ? xAt(0) : null;
  const xn = n ? xAt(n - 1) : null;
  const ready = x0 !== null && xn !== null;
  const spacing = ready && n > 1 ? (xn - x0) / (n - 1) || fallbackSpacing : fallbackSpacing;

  /** Fractional position of a moment. */
  const indexOf = (time: number): number => {
    if (time < OLDEST_TIME) return time;
    if (time <= times[0]) return (time - times[0]) / step;
    if (time >= times[n - 1]) return n - 1 + (time - times[n - 1]) / step;
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (times[mid] <= time) lo = mid; else hi = mid; }
    return lo + (time - times[lo]) / (times[hi] - times[lo]);
  };
  const xOf = (index: number): number => {
    if (index < 0) return x0! + index * spacing;
    if (index > n - 1) return xn! + (index - n + 1) * spacing;
    const i = Math.floor(index), a = xAt(i) ?? x0! + i * spacing;
    return i === index ? a : a + (index - i) * ((xAt(i + 1) ?? a + spacing) - a);
  };
  const positionAt = (x: number): number => {
    if (x <= x0!) return (x - x0!) / spacing;
    if (x >= xn!) return n - 1 + (x - xn!) / spacing;
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if ((xAt(mid) ?? x0! + mid * spacing) <= x) lo = mid; else hi = mid; }
    const a = xAt(lo) ?? 0, b = xAt(hi) ?? a + spacing;
    return lo + (b > a ? (x - a) / (b - a) : 0);
  };
  const timeAt = (index: number): number => {
    if (index <= 0) return times[0] + index * step;
    if (index >= n - 1) return times[n - 1] + (index - n + 1) * step;
    const i = Math.floor(index);
    return times[i] + (index - i) * (times[i + 1] - times[i]);
  };

  return {
    spacing,
    toX: time => (ready && Number.isFinite(time) ? xOf(indexOf(time)) : null),
    toTime: (x, snap) => {
      if (!ready) return null;
      const at = positionAt(x);
      return timeAt(snap ? Math.round(at) : at);
    },
    nearest: x => (ready ? Math.max(0, Math.min(n - 1, Math.round(positionAt(x)))) : -1),
    bars: (a, b) => (n ? Math.round(Math.abs(indexOf(b) - indexOf(a))) : 0),
  };
}
