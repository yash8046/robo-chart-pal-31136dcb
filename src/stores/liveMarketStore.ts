/**
 * Centralized live-market data store.
 *
 * SINGLE SOURCE OF TRUTH for every live quote in the app.
 *
 * Producers (only allowed writers):
 *   - liveMarketBootstrap.ts → one Binance `!miniTicker@arr` WebSocket
 *   - liveMarketBootstrap.ts → one Yahoo Finance polling loop
 *
 * Consumers use `useLiveCryptoPrice(pair)` / `useLiveStockPrice(key, meta)`
 * hooks. Selectors are symbol-scoped so only components displaying a changed
 * symbol re-render.
 *
 * Subscriptions are ref-counted. Each stock subscription may declare a
 * desired `refreshMs`; the poll loop fetches at the MINIMUM cadence across
 * all live subs for that symbol (i.e. the most demanding consumer wins).
 */
import { create } from 'zustand';

export interface LiveQuote {
  price: number;
  changePct: number;
  change?: number;
  prevClose?: number;
  open?: number;
  high?: number;
  low?: number;
  volume?: number;
  quoteVolume?: number;
  ts: number;
}

export interface StockSubMeta {
  yahooSymbol?: string;
  region?: 'IN' | 'US';
  symbolIsYahoo?: boolean;
  /** Desired refresh cadence in ms. Loop uses MIN across all subs. */
  refreshMs?: number;
}

interface StockSubscription {
  count: number;
  meta: StockSubMeta;
  /** Every live subscriber's requested refreshMs (may repeat). */
  refreshMsList: number[];
  /** Earliest timestamp at which the next fetch may run. */
  nextDueAt: number;
}

interface CryptoSubscription {
  count: number;
}

interface LiveMarketState {
  cryptoPrices: Record<string, LiveQuote>;
  stockPrices: Record<string, LiveQuote>;
  cryptoSubs: Record<string, CryptoSubscription>;
  stockSubs: Record<string, StockSubscription>;

  subscribeCrypto: (pair: string) => () => void;
  subscribeStock: (key: string, meta?: StockSubMeta) => () => void;

  setCryptoPrice: (pair: string, quote: LiveQuote) => void;
  setStockPrice: (key: string, quote: LiveQuote) => void;
  setManyCryptoPrices: (updates: Array<[string, LiveQuote]>) => void;

  /** Producer hook: mark next fetch time for a stock key. */
  markStockNextDue: (key: string, nextDueAt: number) => void;
}

const DEFAULT_STOCK_REFRESH_MS = 30_000;

const EPS = 1e-9;
function quoteEquals(a: LiveQuote | undefined, b: LiveQuote): boolean {
  if (!a) return false;
  return (
    Math.abs(a.price - b.price) < EPS &&
    Math.abs((a.changePct ?? 0) - (b.changePct ?? 0)) < EPS &&
    Math.abs((a.high ?? 0) - (b.high ?? 0)) < EPS &&
    Math.abs((a.low ?? 0) - (b.low ?? 0)) < EPS
  );
}

/**
 * Validate + merge an incoming quote against the last known good one.
 *
 * Producers occasionally emit an "empty" quote (price 0 / NaN) when a fetch
 * fails, a market is closed, or a payload is partial. Writing that into the
 * store made every consumer flash ₹0 and then snap back to the real price.
 * Rules:
 *  - a non-positive / non-finite price is DROPPED entirely (returns null)
 *    when we already have a good value, and never stored otherwise;
 *  - optional fields that are missing/invalid inherit the previous value.
 */
function mergeQuote(prev: LiveQuote | undefined, next: LiveQuote): LiveQuote | null {
  const priceOk = Number.isFinite(next.price) && next.price > 0;
  if (!priceOk) return null;

  const keep = <T,>(v: T | undefined, fallback: T | undefined): T | undefined =>
    typeof v === 'number' ? (Number.isFinite(v) && v > 0 ? v : fallback) : (v ?? fallback);

  return {
    ...next,
    changePct: Number.isFinite(next.changePct) ? next.changePct : (prev?.changePct ?? 0),
    change: Number.isFinite(next.change as number) ? next.change : prev?.change,
    prevClose: keep(next.prevClose, prev?.prevClose),
    open: keep(next.open, prev?.open),
    high: keep(next.high, prev?.high),
    low: keep(next.low, prev?.low),
    volume: next.volume ?? prev?.volume,
    quoteVolume: next.quoteVolume ?? prev?.quoteVolume,
  };
}

export const useLiveMarketStore = create<LiveMarketState>((set, get) => ({
  cryptoPrices: {},
  stockPrices: {},
  cryptoSubs: {},
  stockSubs: {},

  subscribeCrypto: (pairRaw) => {
    const pair = pairRaw.toUpperCase();
    set((s) => {
      const prev = s.cryptoSubs[pair];
      return {
        cryptoSubs: {
          ...s.cryptoSubs,
          [pair]: { count: (prev?.count ?? 0) + 1 },
        },
      };
    });
    return () => {
      set((s) => {
        const prev = s.cryptoSubs[pair];
        if (!prev) return {} as any;
        const nextCount = prev.count - 1;
        const nextSubs = { ...s.cryptoSubs };
        if (nextCount <= 0) delete nextSubs[pair];
        else nextSubs[pair] = { count: nextCount };
        return { cryptoSubs: nextSubs };
      });
    };
  },

  subscribeStock: (key, meta = {}) => {
    const desired = Math.max(1_000, meta.refreshMs ?? DEFAULT_STOCK_REFRESH_MS);
    set((s) => {
      const prev = s.stockSubs[key];
      const mergedMeta: StockSubMeta = { ...prev?.meta, ...meta };
      // Never carry `refreshMs` in meta (it's tracked per-sub in refreshMsList).
      delete (mergedMeta as any).refreshMs;
      const refreshMsList = prev ? [...prev.refreshMsList, desired] : [desired];
      return {
        stockSubs: {
          ...s.stockSubs,
          [key]: {
            count: (prev?.count ?? 0) + 1,
            meta: mergedMeta,
            refreshMsList,
            nextDueAt: prev?.nextDueAt ?? 0,
          },
        },
      };
    });
    return () => {
      set((s) => {
        const prev = s.stockSubs[key];
        if (!prev) return {} as any;
        const nextCount = prev.count - 1;
        const nextSubs = { ...s.stockSubs };
        if (nextCount <= 0) {
          delete nextSubs[key];
        } else {
          const idx = prev.refreshMsList.indexOf(desired);
          const nextList =
            idx >= 0
              ? [...prev.refreshMsList.slice(0, idx), ...prev.refreshMsList.slice(idx + 1)]
              : prev.refreshMsList;
          nextSubs[key] = { ...prev, count: nextCount, refreshMsList: nextList };
        }
        return { stockSubs: nextSubs };
      });
    };
  },

  setCryptoPrice: (pairRaw, quote) => {
    const pair = pairRaw.toUpperCase();
    const cur = get().cryptoPrices[pair];
    const merged = mergeQuote(cur, quote);
    if (!merged || quoteEquals(cur, merged)) return;
    set((s) => ({ cryptoPrices: { ...s.cryptoPrices, [pair]: merged } }));
  },

  setStockPrice: (key, quote) => {
    const cur = get().stockPrices[key];
    const merged = mergeQuote(cur, quote);
    if (!merged || quoteEquals(cur, merged)) return;
    set((s) => ({ stockPrices: { ...s.stockPrices, [key]: merged } }));
  },

  setManyCryptoPrices: (updates) => {
    const cur = get().cryptoPrices;
    let mutated = false;
    const next: Record<string, LiveQuote> = { ...cur };
    for (const [pair, q] of updates) {
      const key = pair.toUpperCase();
      const merged = mergeQuote(cur[key], q);
      if (merged && !quoteEquals(cur[key], merged)) {
        next[key] = merged;
        mutated = true;
      }
    }
    if (mutated) set({ cryptoPrices: next });
  },

  markStockNextDue: (key, nextDueAt) => {
    const prev = get().stockSubs[key];
    if (!prev) return;
    // Direct mutation would be cheaper, but we keep it immutable-safe.
    set((s) => {
      const cur = s.stockSubs[key];
      if (!cur) return {} as any;
      return { stockSubs: { ...s.stockSubs, [key]: { ...cur, nextDueAt } } };
    });
  },
}));

/** Direct (non-hook) read helpers — for order placement / imperative code. */
export function getLiveCryptoQuote(pair: string): LiveQuote | undefined {
  return useLiveMarketStore.getState().cryptoPrices[pair.toUpperCase()];
}
export function getLiveStockQuote(key: string): LiveQuote | undefined {
  return useLiveMarketStore.getState().stockPrices[key];
}

/** Minimum requested refresh cadence for a stock sub (ms). */
export function getStockRefreshMs(sub: StockSubscription | undefined): number {
  if (!sub || sub.refreshMsList.length === 0) return DEFAULT_STOCK_REFRESH_MS;
  return Math.min(...sub.refreshMsList);
}

export { DEFAULT_STOCK_REFRESH_MS };
