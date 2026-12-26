const KEY = 'crypto-watchlist-favorites';
export const CRYPTO_WATCHLIST_EVENT = 'crypto-watchlist-changed';

export function loadFavorites(): string[] {
  try {
    const stored = localStorage.getItem(KEY);
    if (stored) return JSON.parse(stored);
  } catch {}
  // Examples until the first change. Three, so the free limit of five still leaves room to add.
  return ['BTCUSDT', 'ETHUSDT', 'SOLUSDT'];
}

export function saveFavorites(list: string[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
    window.dispatchEvent(new Event(CRYPTO_WATCHLIST_EVENT));
  } catch {}
}