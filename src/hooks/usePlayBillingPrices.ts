import { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { fetchPlayPrices, type PlayProductPrice } from '@/lib/billingService';

/**
 * Returns localized Play Billing prices keyed by productId. On native Android
 * these come straight from Google Play (so prices match the user's Play
 * billing country), on web the map is empty and callers fall back to the
 * database-driven `usePricing()` values.
 */
export function usePlayBillingPrices(
  products: { productId: string; type: 'subs' | 'inapp' }[],
) {
  const [prices, setPrices] = useState<Map<string, PlayProductPrice>>(new Map());
  const key = products.map((p) => `${p.type}:${p.productId}`).sort().join('|');

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let cancelled = false;
    fetchPlayPrices(products).then((map) => {
      if (!cancelled) setPrices(new Map(map));
    });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return prices;
}
