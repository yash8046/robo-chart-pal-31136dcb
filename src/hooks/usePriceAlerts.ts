import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/AuthContext';
import { useGamificationContext } from '@/contexts/GamificationContext';
import { haptics } from '@/lib/haptics';
import { firstTime } from '@/lib/notificationEcho';
import { formatInCurrency } from '@/lib/exchangeRate';
import { addAlert, alertLabel, cachedAlerts, loadAlerts, rememberAlerts, removeAlerts, type AlertList, type PriceAlert } from '@/lib/priceAlerts';
import { alertCondition, alertReached } from '../../supabase/functions/_shared/market/priceAlerts';
import { priceAlertCopy } from '../../supabase/functions/_shared/notificationCopy';

interface Instrument {
  kind: 'stock' | 'crypto';
  symbol: string;
  /** What one unit of the exchange currency is worth in the currency on the screen. */
  rate: number;
  currency: 'INR' | 'USD';
}

export function usePriceAlerts({ kind, symbol, rate, currency }: Instrument) {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const { trackFeatureUse } = useGamificationContext();
  const [list, setList] = useState<AlertList>(() => ({ onServer: !!userId, alerts: cachedAlerts(userId) }));
  const [failed, setFailed] = useState(false);
  const latest = useRef(list);
  const owner = useRef(userId);
  // Kept outside React state: a chart must not render again for every tick.
  const last = useRef({ symbol, price: 0 });

  const update = useCallback((next: AlertList) => {
    latest.current = next;
    setList(next);
    rememberAlerts(owner.current, next);
  }, []);

  const reload = useCallback(async () => {
    const asked = owner.current;
    if (!asked) return;
    try {
      const next = await loadAlerts(asked);
      if (owner.current !== asked) return;
      update(next);
      setFailed(false);
    } catch {
      if (owner.current === asked) setFailed(true); // the last known list stays on the screen
    }
  }, [update]);

  useEffect(() => {
    if (owner.current !== userId) {
      owner.current = userId;
      latest.current = { onServer: !!userId, alerts: cachedAlerts(userId) };
      setList(latest.current);
    }
    void reload();
  }, [userId, reload]);

  /** Last known price in the currency of the exchange, 0 while it is not known. */
  const price = useCallback(() => (last.current.symbol === symbol ? last.current.price : 0), [symbol]);

  /** `level` is what the user typed, in the currency on the screen. */
  const add = useCallback(async (level: number): Promise<boolean> => {
    const own = level / rate;
    const now = latest.current;
    try {
      const saved = await addAlert(now.onServer, { kind, symbol, price: own, condition: alertCondition(own, price()), label: alertLabel(level, currency) });
      update({ ...latest.current, alerts: [saved, ...latest.current.alerts] });
      haptics.success();
      trackFeatureUse('price_alert_count').catch(() => {});
      return true;
    } catch (e) {
      toast.error((e as Error).message);
      return false;
    }
  }, [kind, symbol, price, rate, currency, update, trackFeatureUse]);

  const remove = useCallback(async (ids: string[]) => {
    const before = latest.current;
    update({ ...before, alerts: before.alerts.filter((a) => !ids.includes(a.id)) });
    try {
      await removeAlerts(before.onServer, ids);
    } catch (e) {
      toast.error((e as Error).message);
      void reload();
    }
  }, [update, reload]);

  // The open chart sees the price first. The server fires the same alert within a minute, and
  // its push carries the same key, so nothing is said twice.
  const check = useCallback((now: number) => {
    if (!(now > 0)) return;
    last.current = { symbol, price: now };
    const reached = latest.current.alerts.filter((a) => !a.triggered && a.kind === kind && a.symbol === symbol && alertReached(a, now));
    if (!reached.length) return;
    update({ ...latest.current, alerts: latest.current.alerts.map((a) => (reached.includes(a) ? { ...a, triggered: true } : a)) });
    for (const alert of reached) {
      if (!firstTime(`price_alert:${alert.id}`)) continue;
      const { title, body } = priceAlertCopy({ ...alert, nowText: formatInCurrency(now * rate, currency) });
      haptics.success();
      toast.success(title, { description: body });
      trackFeatureUse('price_alert_triggered').catch(() => {});
    }
  }, [kind, symbol, rate, currency, update, trackFeatureUse]);

  const of = (triggered: boolean) => list.alerts.filter((a) => a.triggered === triggered);
  return { symbol, price, rate, currency, onServer: list.onServer, failed, active: of(false), reached: of(true), add, remove, reload, check };
}
export type PriceAlerts = ReturnType<typeof usePriceAlerts>;
export type { PriceAlert };
