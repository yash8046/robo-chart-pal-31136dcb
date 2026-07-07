/**
 * Centralized live-market data store.
 *
 * SINGLE SOURCE OF TRUTH for every live quote in the app.
 *
 * Producers (only allowed writers):
 *   - liveMarketBootstrap.ts → one Binance `!miniTicker@arr` WebSocket
 *   - liveMarketBootstrap.ts → one Yahoo Finance polling loop (5s)
 *
 * Consumers use `useLiveCryptoPrice(pair)` / `useLiveStockPrice(key, meta)`
 * hooks. Selectors are symbol-scoped so only components displaying a changed
 * symbol re-render.
 *
 * Subscriptions are ref-counted; the poll loop only fetches symbols with a
 * live count > 0. Historical/candle fetching is NOT routed through here.
 */
import { create } from 'zustand';

export interface LiveQuote {
  price: number;          // last price (canonical currency: crypto=USD, stock=native)
  changePct: number;      // % change vs day open / prev close
  change?: number;        // absolute change in same currency as `price`
  prevClose?: number;     // stocks
  open?: number;          // crypto (24h open); stocks (day open if available)
  high?: number;
  low?: number;
  volume?: number;
  quoteVolume?: number;
  ts: number;             // last update timestamp (ms)
}

export interface StockSubMeta {
  yahooSymbol?: string;
  region?: 'IN' | 'US';
  symbolIsYahoo?: boolean;
}

interface Subscription<M = unknown> {
  count: number;
  meta: M;
}

interface LiveMarketState {
  cryptoPrices: Record<string, LiveQuote>;
  stockPrices: Record<string, LiveQuote>;
  cryptoSubs: Record<string, Subscription<undefined>>;
  stockSubs: Record<string, Subscription<StockSubMeta>>;

  subscribeCrypto: (pair: string) => () => void;
  subscribeStock: (key: string, meta?: StockSubMeta) => () => void;

  setCryptoPrice: (pair: string, quote: LiveQuote) => void;
  setStockPrice: (key: string, quote: LiveQuote) => void;
  setManyCryptoPrices: (updates: Array<[string, LiveQuote]>) => void;
}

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
          [pair]: { count: (prev?.count ?? 0) + 1, meta: undefined },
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
        else nextSubs[pair] = { ...prev, count: nextCount };
        return { cryptoSubs: nextSubs };
      });
    };
  },

  subscribeStock: (key, meta = {}) => {
    set((s) => {
      const prev = s.stockSubs[key];
      const mergedMeta: StockSubMeta = { ...prev?.meta, ...meta };
      return {
        stockSubs: {
          ...s.stockSubs,
          [key]: { count: (prev?.count ?? 0) + 1, meta: mergedMeta },
        },
      };
    });
    return () => {
      set((s) => {
        const prev = s.stockSubs[key];
        if (!prev) return {} as any;
        const nextCount = prev.count - 1;
        const nextSubs = { ...s.stockSubs };
        if (nextCount <= 0) delete nextSubs[key];
        else nextSubs[key] = { ...prev, count: nextCount };
        return { stockSubs: nextSubs };
      });
    };
  },

  setCryptoPrice: (pairRaw, quote) => {
    const pair = pairRaw.toUpperCase();
    const cur = get().cryptoPrices[pair];
    if (quoteEquals(cur, quote)) return;
    set((s) => ({ cryptoPrices: { ...s.cryptoPrices, [pair]: quote } }));
  },

  setStockPrice: (key, quote) => {
    const cur = get().stockPrices[key];
    if (quoteEquals(cur, quote)) return;
    set((s) => ({ stockPrices: { ...s.stockPrices, [key]: quote } }));
  },

  setManyCryptoPrices: (updates) => {
    const cur = get().cryptoPrices;
    let mutated = false;
    const next: Record<string, LiveQuote> = { ...cur };
    for (const [pair, q] of updates) {
      const key = pair.toUpperCase();
      if (!quoteEquals(cur[key], q)) {
        next[key] = q;
        mutated = true;
      }
    }
    if (mutated) set({ cryptoPrices: next });
  },
}));

/** Direct (non-hook) read helpers — for order placement / imperative code. */
export function getLiveCryptoQuote(pair: string): LiveQuote | undefined {
  return useLiveMarketStore.getState().cryptoPrices[pair.toUpperCase()];
}
export function getLiveStockQuote(key: string): LiveQuote | undefined {
  return useLiveMarketStore.getState().stockPrices[key];
}
