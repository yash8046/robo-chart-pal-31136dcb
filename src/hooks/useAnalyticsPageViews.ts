import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';

/** Logs a screen_view to Firebase Analytics on every route change. */
export function useAnalyticsPageViews() {
  const location = useLocation();
  useEffect(() => {
    const path = location.pathname || '/';
    const id = window.setTimeout(() => {
      import('@/lib/analytics').then((m) => m.logScreenView(path)).catch(() => {});
    }, 2500);
    return () => window.clearTimeout(id);
  }, [location.pathname]);
}
