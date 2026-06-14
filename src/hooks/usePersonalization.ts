import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  getPersonalizationEventName,
  getRecentlyViewedStocks,
  getRecommendations,
  clearStockPersonalizationCache,
  trackStockView,
  type RecentlyViewedStock,
  type RecommendationStock,
  type RegionPreference,
  type TrackableStockView,
} from '@/lib/recentlyViewedStocks';
import { useUserRegion } from '@/hooks/useUserRegion';
import { useAuth } from '@/contexts/AuthContext';
import { useTradingStore } from '@/stores/tradingStore';

export function usePersonalization() {
  const { user_region } = useUserRegion();
  const { user, isGuest } = useAuth();
  const marketRegion = useTradingStore((s) => s.marketRegion);
  const watchlist = useTradingStore((s) => s.watchlist);
  const positions = useTradingStore((s) => s.positions);

  // Guests don't have user_region in the DB — honour the active market
  // region from the trading store so a guest in "Global" mode sees US-leaning
  // recommendations instead of always falling back to IN.
  const regionPref: RegionPreference = (!user || isGuest)
    ? (marketRegion === 'US' ? 'US' : 'IN')
    : (user_region === 'GLOBAL' ? 'US' : 'IN');

  const watchlistSymbols = useMemo(
    () => Array.from(new Set(watchlist.map((w) => w.symbol).filter(Boolean))),
    [watchlist],
  );
  const holdingsSymbols = useMemo(
    () => Array.from(new Set(positions.map((p) => p.symbol).filter(Boolean))),
    [positions],
  );

  const [recentlyViewed, setRecentlyViewed] = useState<RecentlyViewedStock[]>(() => getRecentlyViewedStocks());
  const [recommendations, setRecommendations] = useState<RecommendationStock[]>(
    () => getRecommendations(regionPref, { watchlistSymbols, holdingsSymbols }),
  );

  const refresh = useCallback(() => {
    setRecentlyViewed(getRecentlyViewedStocks());
    setRecommendations(getRecommendations(regionPref, { watchlistSymbols, holdingsSymbols }));
  }, [regionPref, watchlistSymbols, holdingsSymbols]);

  const trackView = useCallback((stock: TrackableStockView) => {
    trackStockView(stock);
    refresh();
  }, [refresh]);

  useEffect(() => {
    clearStockPersonalizationCache();
    refresh();

    const eventName = getPersonalizationEventName();
    window.addEventListener(eventName, refresh);
    window.addEventListener('storage', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      window.removeEventListener(eventName, refresh);
      window.removeEventListener('storage', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [refresh]);

  return {
    recentlyViewed,
    recommendations,
    trackStockView: trackView,
    getRecentlyViewed: getRecentlyViewedStocks,
    getRecommendations: () => getRecommendations(regionPref, { watchlistSymbols, holdingsSymbols }),
  };
}
