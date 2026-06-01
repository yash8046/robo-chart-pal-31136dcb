import { useCallback, useEffect, useState } from 'react';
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

export function usePersonalization() {
  const { user_region } = useUserRegion();
  const regionPref: RegionPreference = user_region === 'GLOBAL' ? 'US' : 'IN';

  const [recentlyViewed, setRecentlyViewed] = useState<RecentlyViewedStock[]>(() => getRecentlyViewedStocks());
  const [recommendations, setRecommendations] = useState<RecommendationStock[]>(() => getRecommendations(regionPref));

  const refresh = useCallback(() => {
    setRecentlyViewed(getRecentlyViewedStocks());
    setRecommendations(getRecommendations(regionPref));
  }, [regionPref]);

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
    getRecommendations: () => getRecommendations(regionPref),
  };
}
