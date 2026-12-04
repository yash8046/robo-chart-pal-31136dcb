import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CRYPTO_WATCHLIST_EVENT, loadFavorites, saveFavorites } from '@/lib/cryptoWatchlist';

describe('shared crypto favorites', () => {
  beforeEach(() => localStorage.removeItem('crypto-watchlist-favorites'));

  it('uses the existing saved list rather than replacing it with defaults', () => {
    localStorage.setItem('crypto-watchlist-favorites', JSON.stringify(['ADAUSDT', 'BTCUSDT']));
    expect(loadFavorites()).toEqual(['ADAUSDT', 'BTCUSDT']);
    saveFavorites(['ADAUSDT', 'BTCUSDT', 'ETHUSDT']);
    expect(loadFavorites()).toEqual(['ADAUSDT', 'BTCUSDT', 'ETHUSDT']);
  });

  it('notifies mounted views and retains an intentionally empty watchlist', () => {
    const listener = vi.fn();
    window.addEventListener(CRYPTO_WATCHLIST_EVENT, listener);
    try {
      saveFavorites([]);
      expect(listener).toHaveBeenCalledTimes(1);
      expect(loadFavorites()).toEqual([]);
      expect(localStorage.getItem('crypto-watchlist-favorites')).toBe('[]');
    } finally { window.removeEventListener(CRYPTO_WATCHLIST_EVENT, listener); }
  });
});