import { useEffect } from 'react';
import { useTradingStore } from '@/stores/tradingStore';
import { useAuth } from '@/contexts/AuthContext';

/**
 * Global poller that evaluates pending limit orders every 30s, regardless
 * of which page the user is on. Without this, limit orders only ticked
 * while the home page was open. Notifications + toast fire from the store
 * when an order fills.
 */
export default function LimitOrderWatcher() {
  const { user } = useAuth();
  const checkLimitOrders = useTradingStore((s) => s.checkLimitOrders);
  const limitOrders = useTradingStore((s) => s.limitOrders);
  const hasPending = limitOrders.some((o) => o.status === 'pending');

  useEffect(() => {
    if (!user?.id || !hasPending) return;

    let cancelled = false;
    const tick = () => { if (!cancelled) checkLimitOrders().catch(() => {}); };

    // Run once immediately, then every 30s while at least one pending order exists.
    tick();
    const interval = window.setInterval(tick, 30_000);

    // Re-check when the tab regains focus (catches off-screen fills).
    const onVisible = () => { if (document.visibilityState === 'visible') tick(); };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      cancelled = true;
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [user?.id, hasPending, checkLimitOrders]);

  return null;
}
