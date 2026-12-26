// Names, extra lists (Pro and Elite) and the list that is open, for stocks, crypto and F&O.
//
// The first list of each market stays where it always was: stocks in the account (user_watchlist, also
// read by the alert jobs), crypto and F&O on the device. Only the extra lists live here. They are kept
// on the device and copied to the account by chartUiPrefsSync, so another device shows them too.
import { readDevice, writeDevice } from '@/lib/deviceCache';
import type { SavedContract } from '@/lib/fno/explore';

export type WatchMarket = 'stock' | 'crypto' | 'fno';
/** A symbol, or for F&O the contract itself. */
export type WatchItem = string | SavedContract;
export interface ExtraList { id: string; name: string; items: WatchItem[] }
interface MarketLists { firstName?: string; lists: ExtraList[] }
type Saved = Partial<Record<WatchMarket, MarketLists>>;

export const FIRST_LIST = 'first';
export const WATCHLISTS_KEY = 'algoinsight:watchlists:v1';
/** Which list is open is a matter of this device and is not copied. */
export const OPEN_LIST_KEY = 'algoinsight:watchlist-open:v1';
const EVENT = 'algo:watchlists';

export const itemKey = (item: WatchItem) => (typeof item === 'string' ? item : item.key);
const isItem = (v: unknown): v is WatchItem => typeof v === 'string' || (!!v && typeof v === 'object' && typeof (v as SavedContract).key === 'string');

export function readLists(market: WatchMarket): { firstName: string; lists: ExtraList[] } {
  const saved = readDevice<Saved>(WATCHLISTS_KEY)?.[market];
  const lists = Array.isArray(saved?.lists) ? saved.lists : [];
  return {
    firstName: typeof saved?.firstName === 'string' && saved.firstName ? saved.firstName : 'Watchlist 1',
    lists: lists.flatMap(l => (l && typeof l.id === 'string' && typeof l.name === 'string' ? [{ id: l.id, name: l.name, items: Array.isArray(l.items) ? l.items.filter(isItem) : [] }] : [])),
  };
}

function write(market: WatchMarket, next: MarketLists) {
  const value = { ...(readDevice<Saved>(WATCHLISTS_KEY) ?? {}), [market]: next };
  writeDevice(WATCHLISTS_KEY, value);
  // The account sync listens for this event, as it does for the chart layout.
  window.dispatchEvent(new StorageEvent('storage', { key: WATCHLISTS_KEY, newValue: JSON.stringify(value) }));
}

/** Id of the open list; the first one when the saved list no longer exists. */
export function openListId(market: WatchMarket): string {
  const id = readDevice<Partial<Record<WatchMarket, string>>>(OPEN_LIST_KEY)?.[market];
  return id && readLists(market).lists.some(l => l.id === id) ? id : FIRST_LIST;
}
export const openExtraList = (market: WatchMarket): ExtraList | null => {
  const id = openListId(market);
  return readLists(market).lists.find(l => l.id === id) ?? null;
};
export function openList(market: WatchMarket, id: string) {
  writeDevice(OPEN_LIST_KEY, { ...(readDevice<object>(OPEN_LIST_KEY) ?? {}), [market]: id });
  window.dispatchEvent(new Event(EVENT));
}

export function createList(market: WatchMarket, name: string): string {
  const { firstName, lists } = readLists(market);
  const id = crypto.randomUUID();
  write(market, { firstName, lists: [...lists, { id, name, items: [] }] });
  openList(market, id);
  return id;
}
export function renameList(market: WatchMarket, id: string, name: string) {
  const { firstName, lists } = readLists(market);
  write(market, id === FIRST_LIST ? { firstName: name, lists } : { firstName, lists: lists.map(l => (l.id === id ? { ...l, name } : l)) });
}
export function deleteList(market: WatchMarket, id: string) {
  const { firstName, lists } = readLists(market);
  if (openListId(market) === id) openList(market, FIRST_LIST);
  write(market, { firstName, lists: lists.filter(l => l.id !== id) });
}
export function setListItems(market: WatchMarket, id: string, items: WatchItem[]) {
  const { firstName, lists } = readLists(market);
  write(market, { firstName, lists: lists.map(l => (l.id === id ? { ...l, items } : l)) });
}

export function subscribeLists(onChange: () => void): () => void {
  const onStorage = (e: StorageEvent) => { if (!e.key || e.key === WATCHLISTS_KEY || e.key === OPEN_LIST_KEY) onChange(); };
  window.addEventListener(EVENT, onChange);
  window.addEventListener('storage', onStorage);
  return () => { window.removeEventListener(EVENT, onChange); window.removeEventListener('storage', onStorage); };
}
/** Changes whenever a list or the open list does. */
export function listsVersion(): string {
  try { return `${localStorage.getItem(WATCHLISTS_KEY)}|${localStorage.getItem(OPEN_LIST_KEY)}`; } catch { return ''; }
}
