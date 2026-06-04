import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { initProductAnalytics, trackPageView } from '@/lib/productAnalytics';

/** Logs a screen_view to Firebase Analytics + product analytics on every route change. */
export function useAnalyticsPageViews() {
  const location = useLocation();
  useEffect(() => {
    initProductAnalytics();
    const path = location.pathname || '/';
    // Product analytics: immediate, so dwell time is tracked accurately
    trackPageView(path);
    // Firebase: debounced
    const id = window.setTimeout(() => {
      import('@/lib/analytics').then((m) => m.logScreenView(path)).catch(() => {});
    }, 2500);
    return () => window.clearTimeout(id);
  }, [location.pathname]);
}

