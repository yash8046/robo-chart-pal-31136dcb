// Backtest Date Range utilities

export type DateRangePreset = '1d' | '7d' | '30d' | '3m' | '6m' | '1y' | 'all';

export const DATE_RANGE_OPTIONS: { value: DateRangePreset; label: string }[] = [
  { value: '1d', label: '1 Day' },
  { value: '7d', label: '7 Days' },
  { value: '30d', label: '30 Days' },
  { value: '3m', label: '3 Months' },
  { value: '6m', label: '6 Months' },
  { value: '1y', label: '1 Year' },
  { value: 'all', label: 'All Data' },
];

export function getDateRangeCutoff(preset: DateRangePreset): number | null {
  if (preset === 'all') return null;
  const now = Date.now() / 1000;
  const DAY = 86400;
  switch (preset) {
    case '1d': return now - 1 * DAY;
    case '7d': return now - 7 * DAY;
    case '30d': return now - 30 * DAY;
    case '3m': return now - 90 * DAY;
    case '6m': return now - 180 * DAY;
    case '1y': return now - 365 * DAY;
    default: return null;
  }
}

export function filterCandlesByRange<T extends { time: number }>(candles: T[], preset: DateRangePreset): T[] {
  const cutoff = getDateRangeCutoff(preset);
  if (!cutoff) return candles;
  return candles.filter(c => c.time >= cutoff);
}

export function formatBacktestPeriod(candles: { time: number }[]): string {
  if (candles.length === 0) return '';
  const fmt = (ts: number) => new Date(ts * 1000).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  return `${fmt(candles[0].time)} → ${fmt(candles[candles.length - 1].time)}`;
}
