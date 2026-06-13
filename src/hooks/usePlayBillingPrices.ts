import { useEffect, useState, useCallback } from 'react';
import { Capacitor } from '@capacitor/core';
import { App as CapacitorApp } from '@capacitor/app';
import { fetchPlayPrices, invalidatePlayPriceCache, type PlayProductPrice } from '@/lib/billingService';
import { supabase } from '@/integrations/supabase/client';

export type PlayPriceStatus = 'idle' | 'loading' | 'ready' | 'error';

/**
 * Returns localized Play Billing prices keyed by productId together with a
 * load `status`. On non-native platforms, status stays `idle` and the map is
 * empty — callers should fall back to `usePricing()` only on web.
 *
 * Refreshes automatically on:
 *  - mount
 *  - Android app resume (Play country / billing account may have changed)
 *  - Supabase auth state change
 */
export function usePlayBillingPrices(
  products: { productId: string; type: 'subs' | 'inapp' }[],
) {
  const [prices, setPrices] = useState<Map<string, PlayProductPrice>>(new Map());
  const [status, setStatus] = useState<PlayPriceStatus>(
    Capacitor.isNativePlatform() ? 'loading' : 'idle',
  );
  const key = products.map((p) => `${p.type}:${p.productId}`).sort().join('|');

  const refresh = useCallback(async (force = false) => {
    if (!Capacitor.isNativePlatform() || products.length === 0) return;
    if (force) invalidatePlayPriceCache();
    setStatus('loading');
    try {
      const map = await fetchPlayPrices(products);
      // Only mark ready if at least one of the requested products came back.
      const anyHit = products.some((p) => map.has(p.productId));
      setPrices(new Map(map));
      setStatus(anyHit ? 'ready' : 'error');
    } catch {
      setStatus('error');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  useEffect(() => {
    let cancelled = false;
    refresh(false).catch(() => { if (!cancelled) setStatus('error'); });

    let resumeHandle: { remove: () => void } | null = null;
    if (Capacitor.isNativePlatform()) {
      CapacitorApp.addListener('appStateChange', ({ isActive }) => {
        if (isActive && !cancelled) refresh(true);
      }).then((h) => { resumeHandle = h; }).catch(() => {});
    }

    const { data: authSub } = supabase.auth.onAuthStateChange(() => {
      if (!cancelled) refresh(true);
    });

    return () => {
      cancelled = true;
      resumeHandle?.remove();
      authSub?.subscription?.unsubscribe();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refresh]);

  return { prices, status, refresh: () => refresh(true) };
}
