import { istDate } from '../../../supabase/functions/_shared/options/instruments';
import { readDevice, writeDevice } from '@/lib/deviceCache';

// Dates only, never prices: with the nearest expiry known, the option chain is asked for together with
// the quote instead of after it. A date that has changed costs one request and is corrected by the quote.
const KEY = 'algoinsight:fno-expiries:v1';
const MAX_SYMBOLS = 40;
type Saved = Record<string, string[]>;

const read = (): Saved => {
  const saved = readDevice<Saved>(KEY);
  return saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
};

/** The nearest expiry seen last time that has not passed yet, or ''. */
export function savedNearExpiry(symbol: string, now = Date.now()): string {
  const list = read()[symbol];
  const today = istDate(now);
  return (Array.isArray(list) && list.find(date => typeof date === 'string' && date >= today)) || '';
}

export function saveExpiries(symbol: string, expiries: string[]): void {
  const saved = read();
  const next = expiries.slice(0, 3);
  if (!next.length || saved[symbol]?.join() === next.join()) return;
  const { [symbol]: _old, ...others } = saved;
  writeDevice(KEY, Object.fromEntries([...Object.entries(others), [symbol, next] as const].slice(-MAX_SYMBOLS)));
}
