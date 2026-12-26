import { useEffect, useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useTradingStore } from '@/stores/tradingStore';
import { useLiveStockPrices } from '@/hooks/useLivePrice';
import { useLiveCadence } from '@/hooks/useLiveCadence';
import { useStockListSync } from '@/hooks/useWatchlist';

const INDIAN_INDICES = ['^NSEI', '^BSESN', '^NSEBANK'];
const isIndianSymbol = (symbol?: string) => Boolean(symbol && (
  symbol.endsWith('.NS') || symbol.endsWith('.BO') || INDIAN_INDICES.includes(symbol)
));

/** Stocks owns quote hydration independently of which tab is mounted. */
export function useWatchlistQuotes() {
  useStockListSync();
  const { watchlist, updatePrice, loadUserWatchlist, watchlistLoaded } = useTradingStore(useShallow(s => ({
    watchlist: s.watchlist, updatePrice: s.updatePrice,
    loadUserWatchlist: s.loadUserWatchlist, watchlistLoaded: s.watchlistLoaded,
  })));
  const cadence = useLiveCadence();
  const symbolKey = watchlist.map(w => `${w.symbol}:${w.yahooSymbol || ''}`).join(',');
  useEffect(() => {
    if (!watchlistLoaded) void loadUserWatchlist();
  }, [watchlistLoaded, loadUserWatchlist]);

  // Hydrate from localStorage cache so values don't flash to ₹0/$0 while loading.
  // IMPORTANT: cache entries are stamped with the IST trading date. A stale
  // prevClose from yesterday (or from a previously signed-in account) produces
  // wildly wrong ±% (e.g. HDFCBANK showing -21%). We only rehydrate cache
  // entries from TODAY, and a session that loads a different account starts
  // fresh.
  const istDateStr = () => new Date(Date.now() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
  // Sanity guard: persisted watchlist state/localStorage can survive account
  // switches and keep split-unadjusted prevClose values (HDFCBANK: ₹994 vs
  // ₹777 → fake -21.06%). Clear those immediately, then refresh from 2-day
  // intraday quote data below.
  const MAX_STALE_PERSISTED_PCT = 20;
  const MAX_SANE_FETCH_PCT = 40;
  const pctChange = (price: number, prev: number) => ((price - prev) / prev) * 100;
  const isSanePair = (price: number, prev: number, maxPct = MAX_SANE_FETCH_PCT) =>
    prev > 0 && price > 0 && Math.abs(pctChange(price, prev)) <= maxPct;


  useEffect(() => {
    if (watchlist.length === 0) return;
    try {
      const today = istDateStr();
      const raw = localStorage.getItem('watchlist_price_cache');
      if (!raw) return;
      const cache = JSON.parse(raw) as Record<string, { price: number; prevClose: number; date?: string }>;
      // Drop stale entries (different IST trading day OR insane % swing) so they can't be used.
      let mutated = false;
      for (const k of Object.keys(cache)) {
        const entry = cache[k];
        if (!entry) continue;
        if (entry.date !== today || !isSanePair(entry.price, entry.prevClose, MAX_STALE_PERSISTED_PCT)) {
          delete cache[k];
          mutated = true;
        }
      }
      if (mutated) localStorage.setItem('watchlist_price_cache', JSON.stringify(cache));
      watchlist.forEach(item => {
        if (isIndianSymbol(item.yahooSymbol) && item.price > 0 && Math.abs(item.changePercent) > MAX_STALE_PERSISTED_PCT) {
          updatePrice(item.symbol, item.price, item.price);
          return;
        }
        if (item.price === 0 && cache[item.symbol]?.price && cache[item.symbol].prevClose > 0) {
          updatePrice(item.symbol, cache[item.symbol].price, cache[item.symbol].prevClose);
        }
      });
    } catch {}
    // intentionally only on mount + when watchlist symbols list changes
  }, [symbolKey, updatePrice]);

  // Subscribe every watchlist symbol to the centralized live-market store.
  // The bootstrap loop (5s Yahoo poll) will push fresh prices into the store;
  // this hook re-renders us only when one of our subscribed keys changes.
  const liveEntries = useMemo(
    () =>
      watchlist.map((item) => ({
        key: item.symbol,
        meta: {
          yahooSymbol: item.yahooSymbol,
          region: isIndianSymbol(item.yahooSymbol) ? ('IN' as const) : ('US' as const),
          symbolIsYahoo: !!item.yahooSymbol && (item.yahooSymbol.includes('.') || item.yahooSymbol.startsWith('^')),
          // Plan-aware list cadence: pro/trader → 2 s, free → 30 s.
          refreshMs: cadence.list,
        },
      })),
    [symbolKey, cadence.list],
  );
  const livePrices = useLiveStockPrices(liveEntries);

  // Mirror centralized live prices into the tradingStore so all other
  // consumers (positions math, portfolio, etc.) see the same numbers.
  useEffect(() => {
    for (const item of watchlist) {
      const q = livePrices[item.symbol];
      if (!q) continue;
      const price = q.price;
      const prev = q.prevClose || item.price || price;
      if (price > 0 && prev > 0 && isSanePair(price, prev, MAX_SANE_FETCH_PCT)) {
        updatePrice(item.symbol, price, prev);
        try {
          const raw = localStorage.getItem('watchlist_price_cache');
          const cache = raw ? JSON.parse(raw) : {};
          cache[item.symbol] = { price, prevClose: prev, date: istDateStr() };
          localStorage.setItem('watchlist_price_cache', JSON.stringify(cache));
        } catch {}
      }
    }
  }, [livePrices, watchlist, updatePrice]);

}
