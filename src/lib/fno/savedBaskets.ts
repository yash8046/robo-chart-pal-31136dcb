// Baskets with a name. Kept on the device and copied to the account by chartUiPrefsSync, like the extra
// watchlists. A basket is only a list of orders to send; sending goes through the normal order functions.
import { readDevice, writeDevice } from '@/lib/deviceCache';
import type { BasketItem } from './basket';

export interface SavedBasket { id: string; name: string; legs: BasketItem[] }
export const SAVED_BASKETS_KEY = 'algoinsight:fno-baskets:v1';

const isLeg = (l: unknown): l is BasketItem => {
  const leg = l as Partial<BasketItem> | null;
  return !!leg && typeof leg === 'object' && typeof leg.id === 'string' && typeof leg.symbol === 'string' && (leg.side === 'buy' || leg.side === 'sell');
};
export function readBaskets(): SavedBasket[] {
  const saved = readDevice<{ baskets?: unknown }>(SAVED_BASKETS_KEY)?.baskets;
  return Array.isArray(saved)
    ? saved.flatMap(b => (b && typeof b.id === 'string' && typeof b.name === 'string' ? [{ id: b.id, name: b.name, legs: Array.isArray(b.legs) ? b.legs.filter(isLeg) : [] }] : []))
    : [];
}
function write(baskets: SavedBasket[]) {
  writeDevice(SAVED_BASKETS_KEY, { baskets });
  window.dispatchEvent(new StorageEvent('storage', { key: SAVED_BASKETS_KEY, newValue: JSON.stringify({ baskets }) }));
}

export function createBasket(name: string, legs: BasketItem[] = []): string {
  const id = crypto.randomUUID();
  write([...readBaskets(), { id, name, legs }]);
  return id;
}
export const updateBasket = (id: string, patch: Partial<Pick<SavedBasket, 'name' | 'legs'>>) => write(readBaskets().map(b => (b.id === id ? { ...b, ...patch } : b)));
export const deleteBasket = (id: string) => write(readBaskets().filter(b => b.id !== id));

export function subscribeBaskets(onChange: () => void): () => void {
  const listen = (e: StorageEvent) => { if (!e.key || e.key === SAVED_BASKETS_KEY) onChange(); };
  window.addEventListener('storage', listen);
  return () => window.removeEventListener('storage', listen);
}
export const basketsVersion = (): string => { try { return localStorage.getItem(SAVED_BASKETS_KEY) ?? ''; } catch { return ''; } };
