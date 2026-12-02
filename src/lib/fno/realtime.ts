// Live F&O order/execution updates over Supabase Realtime (postgres changes).
// Realtime delivers deltas only, so on (re)subscribe we do one reconcile fetch of the
// account (orders included) and merge; server-side execution ids make re-merges safe.
import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { fnoRequest, type FnoAccountResult } from './api';

export function useFnoRealtime(enabled = true) {
  const client = useQueryClient();
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    let channel: ReturnType<typeof supabase.channel> | null = null;

    const reconcile = async () => {
      try {
        const r = await fnoRequest<FnoAccountResult>({ action: 'account' });
        if (!cancelled) client.setQueryData(['fno-account'], (prev: FnoAccountResult | undefined) => ({ ...r, settings: r.settings ?? prev?.settings }));
      } catch { /* next realtime event or poll reconciles */ }
    };

    // Throttle the realtime-triggered invalidate — each postgres_changes
    // event used to invalidate immediately, so a burst of order updates
    // (e.g. a bracket order's SL + TP legs filling at once) would fire
    // 3-5 fno-paper calls within 500ms and blow the Supabase edge pool.
    // ZeroStake pushes order updates over one WS and only reconciles when
    // the server-stamped version actually changes; we approximate that with
    // a 2 s trailing throttle per channel.
    let orderThrottleTimer: number | null = null;
    const onOrder = () => {
      if (orderThrottleTimer != null) return;
      orderThrottleTimer = window.setTimeout(() => {
        orderThrottleTimer = null;
        void client.invalidateQueries({ queryKey: ['fno-account'] });
      }, 2000);
    };

    (async () => {
      const { data: { session } } = await supabase.auth.getSession();
      if (cancelled || !session?.user?.id) return;
      const uid = session.user.id;
      channel = supabase
        .channel(`fno-live-${uid}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'fno_orders', filter: `user_id=eq.${uid}` }, onOrder)
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'executions', filter: `user_id=eq.${uid}` }, onOrder)
        .subscribe(status => { if (status === 'SUBSCRIBED') void reconcile(); });
    })();

    return () => {
      cancelled = true;
      if (orderThrottleTimer != null) { window.clearTimeout(orderThrottleTimer); orderThrottleTimer = null; }
      if (channel) supabase.removeChannel(channel);
    };
  }, [enabled, client]);
}
