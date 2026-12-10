// Plan-aware live-price cadence for the the upstream / Yahoo / Binance pipelines.
//
// Free users pay ~5 s on focused pages and ~30 s on list views; pro /
// trader users get sub-second focus and ~2 s lists — the single source of
// truth for the entire app so no page can accidentally pin itself to the
// slow default.
//
// Shape mirrors what fno/config exposes for chain cadence, so the two feel
// consistent and admins can tune both from feature_flags if we ever want to.

import { useMemo } from 'react';
import { useSubscription } from '@/hooks/useSubscription';

export interface LiveCadenceMs {
  /** Stock / crypto detail pages (focused view, chart updates). */
  detail: number;
  /** Watchlist, home-page tickers, portfolio holdings (list context). */
  list: number;
  /** F&O futures / option tiles under the live chain. */
  tile: number;
  /** True when the user is on a tier that unlocks faster cadence. */
  advanced: boolean;
}

export const FREE_CADENCE: LiveCadenceMs = {
  detail: 5_000,
  list: 30_000,
  tile: 5_000,
  advanced: false,
};

export const PRO_CADENCE: LiveCadenceMs = {
  // 1 s focus matches the pro F&O chain cadence we ship; crypto WS already
  // beats this, and Yahoo / the upstream happily serve at 1 req/s per symbol via
  // our existing in-store dedup + fetchStockQuote cache.
  detail: 1_000,
  list: 2_000,
  tile: 1_000,
  advanced: true,
};

export function liveCadenceFor(plan: string | null | undefined): LiveCadenceMs {
  if (plan === 'pro' || plan === 'trader') return PRO_CADENCE;
  return FREE_CADENCE;
}

/** React hook — subscribes to the shared useSubscription store. */
export function useLiveCadence(): LiveCadenceMs {
  const { plan } = useSubscription();
  return useMemo(() => liveCadenceFor(plan), [plan]);
}
