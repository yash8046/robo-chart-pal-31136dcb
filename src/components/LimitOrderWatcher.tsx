import { useEffect } from 'react';
import { useTradingStore } from '@/stores/tradingStore';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/integrations/supabase/client';

/**
 * Global poller that evaluates active limit orders, handles timeout/expiry
 * cancellations, and triggers fallback fills. Polls every 30s while at least
 * one pending/open order exists. Also subscribes to realtime updates so the
 * UI reflects status changes (filled/cancelled) without needing a refresh.
 */
export default function LimitOrderWatcher() {
  const { user } = useAuth();
  const checkLimitOrders = useTradingStore((s) => s.checkLimitOrders);
  const loadFromDB = useTradingStore((s) => s.loadFromDB);
  const limitOrders = useTradingStore((s) => s.limitOrders);
  const hasActive = limitOrders.some((o) => o.status === 'pending' || o.status === 'open');

  // Poll whenever there's an active order.
  useEffect(() => {
    if (!user?.id || !hasActive) return;

    let cancelled = false;
    const tick = () => { if (!cancelled) checkLimitOrders().catch(() => {}); };

    tick();
    const interval = window.setInterval(tick, 30_000);

    const onVisible = () => { if (document.visibilityState === 'visible') tick(); };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      cancelled = true;
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [user?.id, hasActive, checkLimitOrders]);

  // Realtime: any change to my limit orders → reload so the UI updates instantly.
  useEffect(() => {
    if (!user?.id) return;
    const channel = supabase
      .channel(`limit-orders:${user.id}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'limit_orders', filter: `user_id=eq.${user.id}` },
        () => { loadFromDB().catch(() => {}); }
      )
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [user?.id, loadFromDB]);

  return null;
}
