import { useCallback, useEffect, useState } from 'react';
import {
  getCryptoPersonalizationEventName,
  getCryptoRecommendations,
  getRecentlyViewedCrypto,
  trackCryptoView,
  type TrackableCryptoView,
} from '@/lib/recentlyViewedCrypto';

export function useCryptoPersonalization() {
  const [recentlyViewed, setRecentlyViewed] = useState(() => getRecentlyViewedCrypto());
  const [recommendations, setRecommendations] = useState(() => getCryptoRecommendations());

  const refresh = useCallback(() => {
    setRecentlyViewed(getRecentlyViewedCrypto());
    setRecommendations(getCryptoRecommendations());
  }, []);

  const trackView = useCallback((crypto: TrackableCryptoView) => {
    trackCryptoView(crypto);
    refresh();
  }, [refresh]);

  useEffect(() => {
    const eventName = getCryptoPersonalizationEventName();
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
    trackCryptoView: trackView,
    getRecentlyViewed: getRecentlyViewedCrypto,
    getRecommendations: getCryptoRecommendations,
  };
}