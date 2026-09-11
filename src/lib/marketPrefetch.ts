/**
 * Boot-time market prefetch.
 *
 * Fired once as soon as the app boots (during the splash screen), long before
 * the dashboard components mount. It warms:
 *   - Top gainers/losers for IN + US (the "Discover / Explore" rails)
 *   - The USD→INR rate used for every foreign asset conversion
 *
 * Results land in the SAME localStorage cache ExploreStocks reads, so by the
 * time the home page paints the rails already have real prices instead of
 * skeletons. Consumers can await `waitForMarketPrefetch()` to avoid firing a
 * duplicate request for data that is already in flight.
 */
import { supabase } from '@/integrations/supabase/client';
import { getUsdToInrRate } from '@/lib/exchangeRate';

export const MOVERS_CACHE_KEY = 'explore-movers-cache-v2';

type MarketKey = 'IN' | 'US';

let inflight: Promise<void> | null = null;

function writeCache(market: MarketKey, data: { gainers: unknown[]; losers: unknown[] }) {
  try {
    const raw = localStorage.getItem(MOVERS_CACHE_KEY);
    const cache = raw ? JSON.parse(raw) : {};
    cache[market] = { data, ts: Date.now() };
    localStorage.setItem(MOVERS_CACHE_KEY, JSON.stringify(cache));
  } catch {
    /* storage full / private mode — prefetch is best-effort */
  }
}

async function fetchMovers(market: MarketKey) {
  try {
    const { data } = await supabase.functions.invoke('market-movers', {
      body: { count: 8, market },
    });
    if (data?.gainers?.length || data?.losers?.length) {
      writeCache(market, { gainers: data.gainers || [], losers: data.losers || [] });
    }
  } catch {
    /* silent — the component's own loop retries */
  }
}

/** Idempotent. Safe to call from anywhere; only the first call does work. */
export function prefetchMarketData(): Promise<void> {
  if (inflight) return inflight;
  inflight = (async () => {
    await Promise.allSettled([
      fetchMovers('IN'),
      fetchMovers('US'),
      getUsdToInrRate().catch(() => 0),
    ]);
  })();
  return inflight;
}

/** Resolves when the boot prefetch finished (or immediately if never started). */
export function waitForMarketPrefetch(): Promise<void> {
  return inflight ?? Promise.resolve();
}
