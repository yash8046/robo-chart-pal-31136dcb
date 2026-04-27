import { useCallback, useEffect, useState } from 'react';
import {
  getPersonalizationEventName,
  getRecentlyViewedStocks,
  getRecommendations,
  clearStockPersonalizationCache,
  trackStockView,
  type RecentlyViewedStock,
  type RecommendationStock,
  type TrackableStockView,
} from '@/lib/recentlyViewedStocks';

export function usePersonalization() {
  const [recentlyViewed, setRecentlyViewed] = useState<RecentlyViewedStock[]>(() => getRecentlyViewedStocks());
  const [recommendations, setRecommendations] = useState<RecommendationStock[]>(() => getRecommendations());

  const refresh = useCallback(() => {
    setRecentlyViewed(getRecentlyViewedStocks());
    setRecommendations(getRecommendations());
  }, []);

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
    getRecommendations,
  };
}
