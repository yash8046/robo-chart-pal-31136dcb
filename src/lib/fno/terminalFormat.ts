import { roundToTick } from '../../../supabase/functions/_shared/options/orders';

/** Candle/volume colours used by the F&O terminal chart (rgba-safe: the chart
 *  library cannot read a hex alpha suffix on an hsl() string and paints black). */
export const CHART_UP = '#089981';
export const CHART_DOWN = '#F23645';
export const VOLUME_UP = 'rgba(8, 153, 129, 0.5)';
export const VOLUME_DOWN = 'rgba(242, 54, 69, 0.5)';

/** Volume is a count, never money: 22.75 K, 1.2 L, 3 Cr. */
export function compactVolume(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return '—';
  const abs = Math.abs(v);
  const short = (n: number, unit: string) => `${parseFloat(n.toFixed(2))} ${unit}`;
  if (abs >= 1e7) return short(v / 1e7, 'Cr');
  if (abs >= 1e5) return short(v / 1e5, 'L');
  if (abs >= 1e3) return short(v / 1e3, 'K');
  return String(Math.round(v));
}

/** The feed sends volume as a running day total; turn it into volume per candle. */
export function perBarVolume(bars: ReadonlyArray<{ volume?: number | null }>): number[] {
  return bars.map((b, i) => {
    const cur = b.volume ?? 0;
    const prev = i > 0 ? bars[i - 1].volume ?? 0 : 0;
    return prev > 0 && cur >= prev ? cur - prev : cur;
  });
}

/**
 * After-hours market order. The server only parks limit orders, and fills a
 * triggered one at its own live price, not at the limit. So a limit set well
 * past the last price behaves as "market at the open" with a price cap.
 */
export function amoMarketLimit(side: 'buy' | 'sell', kind: 'future' | 'option', price: number, tick: number): number {
  const factor = kind === 'future' ? (side === 'buy' ? 1.1 : 0.9) : side === 'buy' ? 1.5 : 0;
  return Math.max(tick, roundToTick(price * factor, tick));
}

/** Day change in percent at the last trade, from the feed's own price and change (same previous close). */
export function changeAtLastTrade(feedPrice: number | null, feedChangePct: number | null, lastTrade: number): number | null {
  if (!feedPrice || feedChangePct === null || feedChangePct <= -100) return feedChangePct;
  const previousClose = feedPrice / (1 + feedChangePct / 100);
  return (lastTrade / previousClose - 1) * 100;
}

/** Seconds left in the current candle, counted from the last bar's open time. */
export function secondsToBarClose(barTime: number, intervalSec: number, nowSec: number): number {
  const into = (((nowSec - barTime) % intervalSec) + intervalSec) % intervalSec;
  return Math.ceil(intervalSec - into);
}
