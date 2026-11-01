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

    const onOrder = () => {
      // Order rows change in lockstep with the account version; refetch keeps the ledger consistent.
      void client.invalidateQueries({ queryKey: ['fno-account'] });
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
      if (channel) supabase.removeChannel(channel);
    };
  }, [enabled, client]);
}
