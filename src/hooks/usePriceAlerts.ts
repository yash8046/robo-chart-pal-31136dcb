import { useState, useEffect, useCallback, useRef } from 'react';
import { haptics } from '@/lib/haptics';
import { useGamificationContext } from '@/contexts/GamificationContext';
import { supabase } from '@/integrations/supabase/client';
import { currentUser } from '@/lib/currentUser';

export interface PriceAlert {
  id: string;
  symbol: string;
  price: number;
  condition: 'above' | 'below';
  triggered: boolean;
  createdAt: number;
  message?: string;
}

const STORAGE_KEY = 'price_alerts';

function loadAlerts(): PriceAlert[] {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    return stored ? JSON.parse(stored) : [];
  } catch { return []; }
}

function saveAlerts(alerts: PriceAlert[]) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(alerts));
}

export function usePriceAlerts() {
  const { trackFeatureUse } = useGamificationContext();
  const [alerts, setAlerts] = useState<PriceAlert[]>(() => loadAlerts());
  const lastChecked = useRef<Record<string, number>>({});

  useEffect(() => { saveAlerts(alerts); }, [alerts]);

  const addAlert = useCallback((symbol: string, price: number, condition: 'above' | 'below', message?: string) => {
    const alert: PriceAlert = {
      id: `alert_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      symbol, price, condition, triggered: false,
      createdAt: Date.now(), message,
    };
    setAlerts(prev => [...prev, alert]);
    trackFeatureUse('price_alert_count').catch(() => {});
    return alert;
  }, [trackFeatureUse]);

  const removeAlert = useCallback((id: string) => {
    setAlerts(prev => prev.filter(a => a.id !== id));
  }, []);

  const clearTriggered = useCallback(() => {
    setAlerts(prev => prev.filter(a => !a.triggered));
  }, []);

  const checkAlerts = useCallback((symbol: string, currentPrice: number) => {
    const now = Date.now();
    // Throttle: check at most every 2 seconds per symbol
    if (lastChecked.current[symbol] && now - lastChecked.current[symbol] < 2000) return;
    lastChecked.current[symbol] = now;

    setAlerts(prev => {
      let changed = false;
      const updated = prev.map(alert => {
        if (alert.triggered || alert.symbol !== symbol) return alert;
        const triggered =
          (alert.condition === 'above' && currentPrice >= alert.price) ||
          (alert.condition === 'below' && currentPrice <= alert.price);
        if (triggered) {
          changed = true;
          trackFeatureUse('price_alert_triggered').catch(() => {});
          // Haptic feedback
          haptics.success();

          // Deliver via FCM (push + in-app notification center) to the signed-in user.
          // Falls back to a local browser Notification if not signed in.
          const cleanSym = symbol.replace(/\.NS$|\.BO$/i, '').replace(/USDT$|USDC$/i, '');
          const title = alert.condition === 'above'
            ? `🔔 ${cleanSym} crossed your alert`
            : `🔔 ${cleanSym} dipped below your alert`;
          const body = alert.condition === 'above'
            ? `Now at ${currentPrice.toFixed(2)}, above your ${alert.price.toFixed(2)} level. Tap to see the move.`
            : `Now at ${currentPrice.toFixed(2)}, under your ${alert.price.toFixed(2)} level. Tap to see what's happening.`;
          (async () => {
            try {
              const user = await currentUser();
              if (user?.id) {
                await supabase.functions.invoke('send-push', {
                  body: {
                    user_ids: [user.id],
                    title,
                    body,
                    category: 'price_alert',
                    ignore_daily_cap: true,
                    skip_center: true,
                    data: {
                      symbol,
                      condition: alert.condition,
                      target_price: String(alert.price),
                      current_price: String(currentPrice),
                      dedupe_key: `price_alert:${alert.id}`,
                      url: `/#/stocks/${encodeURIComponent(symbol)}`,
                    },
                  },
                });
                return;
              }
            } catch (e) {
              console.warn('[price-alert] send-push failed, falling back to local', e);
            }
            try {
              if ('Notification' in window && Notification.permission === 'granted') {
                new Notification(title, { body, icon: '/favicon.png' });
              }
            } catch {}
          })();

          return { ...alert, triggered: true };
        }
        return alert;
      });
      return changed ? updated : prev;
    });
  }, []);

  const requestNotificationPermission = useCallback(async () => {
    if ('Notification' in window && Notification.permission === 'default') {
      await Notification.requestPermission();
    }
  }, []);

  return {
    alerts,
    addAlert,
    removeAlert,
    clearTriggered,
    checkAlerts,
    requestNotificationPermission,
    activeAlerts: alerts.filter(a => !a.triggered),
    triggeredAlerts: alerts.filter(a => a.triggered),
  };
}
