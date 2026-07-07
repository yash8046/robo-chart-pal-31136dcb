/**
 * Symbol-scoped selector hooks over liveMarketStore.
 *
 * - Only the components subscribed to a given symbol re-render when it ticks.
 * - Subscription is ref-counted; unmount decrements the count.
 */
import { useEffect, useRef } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  useLiveMarketStore,
  type LiveQuote,
  type StockSubMeta,
} from '@/stores/liveMarketStore';

/** Live crypto quote for a Binance pair (e.g. "BTCUSDT"). */
export function useLiveCryptoPrice(pair: string | undefined | null): LiveQuote | undefined {
  useEffect(() => {
    if (!pair) return;
    const off = useLiveMarketStore.getState().subscribeCrypto(pair);
    return off;
  }, [pair]);
  const key = pair ? pair.toUpperCase() : '';
  return useLiveMarketStore((s) => (key ? s.cryptoPrices[key] : undefined));
}

/**
 * Live stock quote for a symbol key (e.g. "TSLA", "RELIANCE").
 * `meta` supplies the Yahoo symbol / region if the key isn't itself the
 * Yahoo-native symbol.
 */
export function useLiveStockPrice(
  key: string | undefined | null,
  meta?: StockSubMeta,
): LiveQuote | undefined {
  // Stable meta: we serialise so consumers can pass a fresh object each render.
  const metaKey = meta ? JSON.stringify(meta) : '';
  const metaRef = useRef(meta);
  metaRef.current = meta;

  useEffect(() => {
    if (!key) return;
    const off = useLiveMarketStore.getState().subscribeStock(key, metaRef.current || {});
    return off;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, metaKey]);

  return useLiveMarketStore((s) => (key ? s.stockPrices[key] : undefined));
}

/** Subscribe to many crypto pairs (list-page use-case). */
export function useLiveCryptoPrices(pairs: string[]): Record<string, LiveQuote | undefined> {
  const joined = pairs.map((p) => p.toUpperCase()).sort().join(',');
  useEffect(() => {
    if (pairs.length === 0) return;
    const store = useLiveMarketStore.getState();
    const offs = pairs.map((p) => store.subscribeCrypto(p));
    return () => offs.forEach((o) => o());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [joined]);
  return useLiveMarketStore(
    useShallow((s) => {
      const out: Record<string, LiveQuote | undefined> = {};
      for (const p of pairs) out[p.toUpperCase()] = s.cryptoPrices[p.toUpperCase()];
      return out;
    }),
  );
}

/** Subscribe to many stock keys (watchlist / list-page use-case). */
export function useLiveStockPrices(
  entries: Array<{ key: string; meta?: StockSubMeta }>,
): Record<string, LiveQuote | undefined> {
  const joined = entries.map((e) => `${e.key}|${e.meta?.yahooSymbol || ''}|${e.meta?.region || ''}`).sort().join(',');
  useEffect(() => {
    if (entries.length === 0) return;
    const store = useLiveMarketStore.getState();
    const offs = entries.map((e) => store.subscribeStock(e.key, e.meta || {}));
    return () => offs.forEach((o) => o());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [joined]);
  return useLiveMarketStore(
    useShallow((s) => {
      const out: Record<string, LiveQuote | undefined> = {};
      for (const e of entries) out[e.key] = s.stockPrices[e.key];
      return out;
    }),
  );
}
