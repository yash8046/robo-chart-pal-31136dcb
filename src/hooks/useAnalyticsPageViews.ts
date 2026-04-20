import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { logScreenView } from '@/lib/analytics';

/** Logs a screen_view to Firebase Analytics on every route change. */
export function useAnalyticsPageViews() {
  const location = useLocation();
  useEffect(() => {
    const path = location.pathname || '/';
    logScreenView(path);
  }, [location.pathname]);
}
