import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/AuthContext';
import { useTradingStore } from '@/stores/tradingStore';
import { currentPlan } from '@/hooks/useSubscription';
import { CRYPTO_WATCHLIST_EVENT, loadFavorites, saveFavorites } from '@/lib/cryptoWatchlist';
import { FNO_LISTS_EVENT, readWatch, writeWatch, type FnoContractItem, type SavedContract } from '@/lib/fno/explore';
import { addRefusal, newListRefusal, type Refusal } from '@/lib/watchlistPolicy';
import {
  createList, deleteList, FIRST_LIST, itemKey, listsVersion, openList, openListId, readLists, renameList, setListItems, subscribeLists,
  type WatchItem, type WatchMarket,
} from '@/lib/watchlists';
import { saveStockInList } from '@/lib/stockWatchlist';

function subscribe(onChange: () => void) {
  const off = subscribeLists(onChange);
  for (const event of [CRYPTO_WATCHLIST_EVENT, FNO_LISTS_EVENT, 'storage']) window.addEventListener(event, onChange);
  return () => { off(); for (const event of [CRYPTO_WATCHLIST_EVENT, FNO_LISTS_EVENT, 'storage']) window.removeEventListener(event, onChange); };
}
const firstItems = (market: WatchMarket): WatchItem[] => (market === 'crypto' ? loadFavorites() : market === 'fno' ? readWatch() : []);
const version = (market: WatchMarket) => `${listsVersion()}|${firstItems(market).map(itemKey).join()}`;

function refuse(refusal: Refusal) {
  toast.error(refusal.message, refusal.upgrade ? { action: { label: 'See plans', onClick: () => { window.location.hash = '#/credits'; } } } : undefined);
}

/** The watchlists of one market. Every star button and list goes through this, so they share one limit. */
export function useWatchlist(market: WatchMarket) {
  const { user } = useAuth();
  const stocks = useTradingStore(s => s.watchlist);
  const reloadStocks = useTradingStore(s => s.loadUserWatchlist);
  const state = useSyncExternalStore(subscribe, () => version(market), () => '');
  const { lists, openId, saved } = useMemo(() => {
    const { firstName, lists: extra } = readLists(market);
    const id = openListId(market);
    return { lists: [{ id: FIRST_LIST, name: firstName }, ...extra.map(l => ({ id: l.id, name: l.name }))], openId: id, saved: extra.find(l => l.id === id)?.items ?? firstItems(market) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [market, state]);
  // The stock store already holds the open list, with prices.
  const items: WatchItem[] = useMemo(() => (market === 'stock' ? stocks.map(s => s.symbol) : saved), [market, stocks, saved]);
  const has = useCallback((key: string) => items.some(i => itemKey(i) === key), [items]);

  const toggle = async (item: string | FnoContractItem): Promise<'added' | 'removed' | 'refused'> => {
    const key = typeof item === 'string' ? item : item.key;
    let current = items;
    if (market === 'stock') {
      // A tap before the list has arrived must not take a saved stock for a new one.
      if (!useTradingStore.getState().watchlistLoaded) await reloadStocks();
      current = useTradingStore.getState().watchlist.map(s => s.symbol);
    }
    const remove = current.some(i => itemKey(i) === key);
    if (!remove) {
      const refusal = addRefusal(currentPlan(user?.id), current.length, openId === FIRST_LIST);
      if (refusal) { refuse(refusal); return 'refused'; }
    }
    if (market === 'stock') {
      await saveStockInList(key, !remove, current.length);
      await reloadStocks();
      return remove ? 'removed' : 'added';
    }
    const entry: WatchItem = typeof item === 'string' ? item : contractEntry(item);
    const next = remove ? items.filter(i => itemKey(i) !== key) : market === 'fno' ? [entry, ...items] : [...items, entry];
    if (openId !== FIRST_LIST) setListItems(market, openId, next);
    else if (market === 'crypto') saveFavorites(next as string[]);
    else writeWatch(next as SavedContract[]);
    return remove ? 'removed' : 'added';
  };

  const afterListChange = () => { if (market === 'stock') void reloadStocks(); };
  return {
    lists, openId, items, has, toggle,
    open: (id: string) => { openList(market, id); afterListChange(); },
    /** False when the plan does not allow another list; the reason is shown. */
    mayCreate: () => { const refusal = newListRefusal(currentPlan(user?.id), lists.length); if (refusal) refuse(refusal); return !refusal; },
    create: (name: string) => { createList(market, name); afterListChange(); },
    rename: (id: string, name: string) => renameList(market, id, name),
    remove: (id: string) => { deleteList(market, id); afterListChange(); },
  };
}

/** What a list needs to know about a contract. Order book and Greeks are read live. */
const contractEntry = ({ key, symbol, type, strike, expiry, ltp, changePct }: FnoContractItem): SavedContract => ({ key, symbol, type, strike, expiry, ltp, changePct, at: Date.now() });

/** Loads the stock list again when another list was opened elsewhere, e.g. taken over from the account. */
export function useStockListSync() {
  const reload = useTradingStore(s => s.loadUserWatchlist);
  const loaded = useTradingStore(s => s.watchlistLoaded);
  const state = useSyncExternalStore(subscribeLists, listsVersion, () => '');
  const seen = useRef(state);
  useEffect(() => {
    if (seen.current === state) return;
    seen.current = state;
    if (loaded) void reload();
  }, [state, loaded, reload]);
}
