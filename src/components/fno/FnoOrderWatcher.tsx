import { useEffect, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/integrations/supabase/client';
import { isAnyFnoMarketOpen } from '../../../supabase/functions/_shared/options/instruments';
import { fnoRequest, syncSharedCash, type FnoAccountResult } from '@/lib/fno/api';
import { useFnoSettings } from '@/lib/fno/config';
import { notifyFnoEvents } from '@/lib/fno/notify';

/**
 * checkFnoOrders: while the user has resting F&O orders and the session is open, asks the
 * server every 30s to check them against the exchange price (the app never sends a price).
 * One cheap count query on sign-in; nothing runs for users without orders.
 */
export default function FnoOrderWatcher() {
  const { user } = useAuth();
  const client = useQueryClient();
  const { enabled } = useFnoSettings();
  const busy = useRef(false);
  const { data: active = 0 } = useQuery({
    queryKey: ['fno-orders-active'],
    enabled: !!user?.id && enabled,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { count, error } = await supabase.from('fno_orders').select('id', { count: 'exact', head: true }).in('status', ['pending', 'open']);
      if (error) throw error;
      return count ?? 0;
    },
  });

  useEffect(() => {
    if (!user?.id || !enabled) return;
    const refresh = () => {
      if (document.visibilityState !== 'visible') return;
      void client.invalidateQueries({ queryKey: ['fno-account'] });
      void client.invalidateQueries({ queryKey: ['fno-orders-active'] });
    };
    // A stock or crypto trade changes the cash that F&O can use. F&O's own changes are marked and skipped.
    const onCash = (event: Event) => {
      const detail = (event as CustomEvent<{ market?: string; balance?: number } | null>).detail;
      if (typeof detail?.balance === 'number' && detail.market !== 'fno') void client.invalidateQueries({ queryKey: ['fno-account'] });
    };
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    window.addEventListener('portfolio-balance-updated', onCash);
    return () => {
      window.removeEventListener('portfolio-balance-updated', onCash);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [user?.id, enabled, client]);

  useEffect(() => {
    if (!user?.id || !enabled || active === 0) return;
    let stopped = false;
    const checkFnoOrders = async () => {
      if (stopped || busy.current || document.visibilityState !== 'visible' || !isAnyFnoMarketOpen(Date.now())) return;
      busy.current = true;
      try {
        const r = await fnoRequest<FnoAccountResult>({ action: 'fill_orders' });
        const prev = client.getQueryData<FnoAccountResult>(['fno-account']);
        if (prev && prev.version > r.version) return;
        client.setQueryData(['fno-account'], { ...r, settings: r.settings ?? prev?.settings });
        if (r.orders) client.setQueryData(['fno-orders-active'], r.orders.filter(o => o.status === 'pending' || o.status === 'open').length);
        if (r.events?.length) notifyFnoEvents(r.events);
        syncSharedCash(r);
      } catch { /* next tick retries */ } finally { busy.current = false; }
    };
    void checkFnoOrders();
    // Was 30 s. Since realtime.ts now invalidates on actual order changes
    // (throttled), this polling loop is only the backup — one minute is
    // plenty and halves fno-paper load on Lovable's shared edge pool.
    const id = window.setInterval(checkFnoOrders, 60_000);
    const onVisible = () => { if (document.visibilityState === 'visible') void checkFnoOrders(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { stopped = true; window.clearInterval(id); document.removeEventListener('visibilitychange', onVisible); };
  }, [user?.id, enabled, active, client]);

  return null;
}
