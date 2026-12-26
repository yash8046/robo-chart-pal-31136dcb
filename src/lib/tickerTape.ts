// Settings of the ticker tape, the strip of prices above Stocks and F&O (components/MarketIndices).
// Kept on this device. Symbols of your own are part of Pro and Elite; the indices are for everybody.
import { useSyncExternalStore } from 'react';
import type { PlanType } from '@/hooks/useSubscription';
import { readDevice, writeDevice } from '@/lib/deviceCache';
import { severalLists, type Refusal } from '@/lib/watchlistPolicy';

interface TickerIndex {
  /** Yahoo symbol; also the key of its price and of its page. */
  symbol: string;
  name: string;
  group: 'india' | 'us' | 'metal';
  /** Name in the exchange feed that carries the Indian indices. */
  feed?: string;
}

/** In the order in which the strip shows them. */
export const TICKER_INDICES: readonly TickerIndex[] = [
  { symbol: '^NSEI', name: 'NIFTY 50', group: 'india', feed: 'NIFTY' },
  { symbol: '^BSESN', name: 'SENSEX', group: 'india', feed: 'SENSEX' },
  { symbol: '^NSEBANK', name: 'BANK NIFTY', group: 'india', feed: 'BANKNIFTY' },
  { symbol: '^CNXFIN', name: 'FINNIFTY', group: 'india', feed: 'FINNIFTY' },
  { symbol: '^NSEMIDCP', name: 'MIDCPNIFTY', group: 'india', feed: 'MIDCPNIFTY' },
  { symbol: '^BSEBANK', name: 'BANKEX', group: 'india', feed: 'BANKEX' },
  { symbol: '^GSPC', name: 'S&P 500', group: 'us' },
  { symbol: '^IXIC', name: 'NASDAQ', group: 'us' },
  { symbol: '^DJI', name: 'DOW JONES', group: 'us' },
  { symbol: '^RUT', name: 'RUSSELL 2000', group: 'us' },
  { symbol: '^VIX', name: 'VIX', group: 'us' },
  { symbol: 'GC=F', name: 'GOLD', group: 'metal' },
  { symbol: 'SI=F', name: 'SILVER', group: 'metal' },
  { symbol: 'PA=F', name: 'PALLADIUM', group: 'metal' },
  { symbol: 'PL=F', name: 'PLATINUM', group: 'metal' },
];
const US_METALS = ['GC=F', 'SI=F'];

/** What the strip of a market can show. */
export const tickerIndices = (region: 'IN' | 'US') => TICKER_INDICES.filter(i => (region === 'IN'
  ? i.group !== 'us'
  : i.group === 'us' || US_METALS.includes(i.symbol)));

/** A stock or coin the user added. */
export interface OwnSymbol {
  market: 'stock' | 'crypto';
  /** Stock symbol, or the pair of a coin such as BTCUSDT. */
  symbol: string;
  name: string;
  /** Ticker of the price source, for stocks. */
  yahoo?: string;
}
export const ownKey = (s: Pick<OwnSymbol, 'market' | 'symbol'>) => `${s.market}:${s.symbol}`;
/** What the strip calls it. */
export const ownLabel = (s: OwnSymbol) => (s.market === 'crypto' ? s.symbol.replace(/USDT$/, '') : s.symbol);

export const MAX_OWN_SYMBOLS = 12;
/** Pro and Elite. What was added stays saved when a plan ends and is shown again with the next one. */
export const ownSymbolsAllowed = severalLists;

function ownSymbolRefusal(plan: PlanType, count: number): Refusal | null {
  if (!ownSymbolsAllowed(plan)) return { message: 'Your own ticker symbols are part of Pro and Elite.', upgrade: true };
  return count >= MAX_OWN_SYMBOLS ? { message: `The ticker holds ${MAX_OWN_SYMBOLS} symbols of your own. Remove one to add another.`, upgrade: false } : null;
}

export type TickerSize = 'small' | 'medium' | 'large';
export interface TickerPrefs {
  enabled: boolean;
  autoScroll: boolean;
  /** 1 (slow) to 5 (fast), see TICKER_SPEEDS. */
  speed: number;
  size: TickerSize;
  /** Which of TICKER_INDICES are shown. An empty list is a choice too. */
  indices: string[];
  own: OwnSymbol[];
  includeWatchlist: boolean;
}

/** Pixels a second. A fixed pace, so that a longer strip does not run faster. */
export const TICKER_SPEEDS = [12, 18, 26, 40, 60] as const;
export const tickerPace = (speed: number) => TICKER_SPEEDS[speed - 1] ?? TICKER_SPEEDS[2];

export const DEFAULT_TICKER: TickerPrefs = {
  enabled: true, autoScroll: true, speed: 3, size: 'medium',
  indices: TICKER_INDICES.map(i => i.symbol).filter(s => !['^CNXFIN', '^NSEMIDCP', '^BSEBANK'].includes(s)),
  own: [], includeWatchlist: false,
};

const SIZES: readonly unknown[] = ['small', 'medium', 'large'];
const isOwn = (v: unknown): v is OwnSymbol => {
  const s = v as OwnSymbol | null;
  return !!s && (s.market === 'crypto' || (s.market === 'stock' && typeof s.yahoo === 'string')) && typeof s.symbol === 'string' && !!s.symbol && typeof s.name === 'string';
};
/** Earlier versions kept the seconds for one pass of the whole strip. */
const speedFromSeconds = (s: number) => (s >= 120 ? 1 : s >= 80 ? 2 : s >= 45 ? 3 : s >= 30 ? 4 : 5);

/** Reads what the device holds; missing or broken parts become the defaults. */
export function tickerPrefs(saved: unknown): TickerPrefs {
  if (!saved || typeof saved !== 'object') return DEFAULT_TICKER;
  const s = saved as Record<string, unknown>;
  const flag = (key: 'enabled' | 'autoScroll' | 'includeWatchlist') => (typeof s[key] === 'boolean' ? s[key] as boolean : DEFAULT_TICKER[key]);
  // `symbols` is the name earlier versions used.
  const indices = Array.isArray(s.indices) ? s.indices : Array.isArray(s.symbols) ? s.symbols : DEFAULT_TICKER.indices;
  const own = Array.isArray(s.own) ? s.own.filter(isOwn) : [];
  return {
    enabled: flag('enabled'), autoScroll: flag('autoScroll'), includeWatchlist: flag('includeWatchlist'),
    speed: Number.isInteger(s.speed) && (s.speed as number) >= 1 && (s.speed as number) <= TICKER_SPEEDS.length ? s.speed as number
      : typeof s.speedSeconds === 'number' && s.speedSeconds > 0 ? speedFromSeconds(s.speedSeconds) : DEFAULT_TICKER.speed,
    size: SIZES.includes(s.size) ? s.size as TickerSize : DEFAULT_TICKER.size,
    indices: TICKER_INDICES.map(i => i.symbol).filter(i => indices.includes(i)),
    own: own.filter((o, i) => own.findIndex(other => ownKey(other) === ownKey(o)) === i).slice(0, MAX_OWN_SYMBOLS),
  };
}

const KEY = 'app_ticker_tape:v3';
const EVENT = 'algo:ticker-tape';
let current: TickerPrefs | null = null;

const read = () => (current ??= tickerPrefs(readDevice(KEY)));
export function setTicker(patch: Partial<TickerPrefs>) {
  current = tickerPrefs({ ...read(), ...patch });
  writeDevice(KEY, current);
  window.dispatchEvent(new Event(EVENT));
}
function subscribe(onChange: () => void) {
  // Another tab changed it.
  const onStorage = (e: StorageEvent) => { if (!e.key || e.key === KEY) { current = null; onChange(); } };
  window.addEventListener(EVENT, onChange);
  window.addEventListener('storage', onStorage);
  return () => { window.removeEventListener(EVENT, onChange); window.removeEventListener('storage', onStorage); };
}
export const useTickerTape = (): TickerPrefs => useSyncExternalStore(subscribe, read, read);

export function toggleTickerIndex(symbol: string) {
  const { indices } = read();
  setTicker({ indices: indices.includes(symbol) ? indices.filter(s => s !== symbol) : [...indices, symbol] });
}
/** Adds or removes a symbol. Says why when the plan or the limit does not allow another one. */
export function toggleOwnSymbol(plan: PlanType, item: OwnSymbol): Refusal | null {
  const { own } = read();
  const rest = own.filter(o => ownKey(o) !== ownKey(item));
  if (rest.length === own.length) {
    const refusal = ownSymbolRefusal(plan, own.length);
    if (refusal) return refusal;
    rest.push(item);
  }
  setTicker({ own: rest });
  return null;
}
