import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import StockGridSection, { type StockGridItem } from '@/components/StockGridSection';
import BannerAdSlot from '@/components/ads/BannerAdSlot';
import { useFeatureEnabled } from '@/lib/featureFlags';
import { useUserRegion } from '@/hooks/useUserRegion';
import { useAuth } from '@/contexts/AuthContext';
import { useTradingStore } from '@/stores/tradingStore';
import { getMarketOpenCloseUtc, detectUserTimezone } from '@/lib/marketHours';
import { waitForMarketPrefetch } from '@/lib/marketPrefetch';

// Render today's session hours in the device's local timezone, e.g.
// "9:15 AM – 3:30 PM" for an IST user looking at IN, or "7:30 PM – 2:00 AM"
// for an IST user looking at US. DST-aware via marketHours utils.
function formatLocalSessionHours(market: 'IN' | 'US'): string {
  const tz = detectUserTimezone();
  const { open, close } = getMarketOpenCloseUtc(market);
  const fmt = (ms: number) =>
    new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit', hour12: true })
      .format(new Date(ms));
  return `${fmt(open)} – ${fmt(close)} local`;
}

interface MarketStock {
  symbol: string;
  name: string;
  price: number;
  change: number;
  changeAmount?: number;
  spark?: number[];
}

type MarketKey = 'IN' | 'US';

interface MarketMovers {
  gainers: MarketStock[];
  losers: MarketStock[];
}

// Hydrate in-memory cache from localStorage on module load
// v2 key: previous cache lacked `spark` arrays — bump to invalidate stale entries.
const MOVERS_CACHE_KEY = 'explore-movers-cache-v2';
const moversCache: Partial<Record<MarketKey, { data: MarketMovers; ts: number }>> = (() => {
  try {
    const stored = localStorage.getItem(MOVERS_CACHE_KEY);
    return stored ? JSON.parse(stored) : {};
  } catch { return {}; }
})();

/** Re-read the boot prefetch's results (it writes the same localStorage key). */
function rehydrateMoversCache() {
  try {
    const stored = localStorage.getItem(MOVERS_CACHE_KEY);
    if (!stored) return;
    const parsed = JSON.parse(stored) as typeof moversCache;
    for (const key of ['IN', 'US'] as MarketKey[]) {
      const fresh = parsed[key];
      if (fresh && (!moversCache[key] || fresh.ts > moversCache[key]!.ts)) {
        moversCache[key] = fresh;
      }
    }
  } catch { /* ignore */ }
}
try { localStorage.removeItem('explore-movers-cache'); } catch {}
const CACHE_TTL = 3 * 60_000;

function persistMoversCache() {
  try { localStorage.setItem(MOVERS_CACHE_KEY, JSON.stringify(moversCache)); } catch {}
}

export default function ExploreStocks() {
  const navigate = useNavigate();
  const usEnabled = useFeatureEnabled('us_market_enabled');
  const inEnabled = useFeatureEnabled('india_market_enabled', true);
  const { user_region } = useUserRegion();
  const { user, isGuest } = useAuth();
  const marketRegion = useTradingStore((s) => s.marketRegion);
  // Guests don't have a server-side user_region; use their chosen marketRegion
  // (set by GuestRegionPicker) to decide ordering.
  const usFirst = (!user || isGuest)
    ? marketRegion === 'US'
    : user_region === 'GLOBAL';
  const [markets, setMarkets] = useState<Record<MarketKey, MarketMovers>>({
    IN: { gainers: [], losers: [] },
    US: { gainers: [], losers: [] },
  });
  const [loading, setLoading] = useState(true);

  const fetchMovers = useCallback(async (force = false) => {
    // Pick up anything the boot-time prefetch already fetched during splash.
    rehydrateMoversCache();
    const inCache = moversCache.IN;
    const usCache = moversCache.US;
    const hasFreshCache = !force
      && inCache && usCache
      && Date.now() - inCache.ts < CACHE_TTL
      && Date.now() - usCache.ts < CACHE_TTL;

    if (hasFreshCache) {
      setMarkets({ IN: inCache.data, US: usCache.data });
      setLoading(false);
      return;
    }

    if (inCache || usCache) {
      setMarkets({
        IN: inCache?.data || { gainers: [], losers: [] },
        US: usCache?.data || { gainers: [], losers: [] },
      });
      setLoading(false);
    } else {
      setLoading(true);
    }

    if (!force) {
      // The splash-time prefetch may still be in flight — reuse it instead of
      // firing a second identical request.
      await waitForMarketPrefetch();
      rehydrateMoversCache();
      const pIn = moversCache.IN;
      const pUs = moversCache.US;
      if (pIn && pUs && Date.now() - pIn.ts < CACHE_TTL && Date.now() - pUs.ts < CACHE_TTL) {
        setMarkets({ IN: pIn.data, US: pUs.data });
        setLoading(false);
        return;
      }
    }

    try {
      const [inRes, usRes] = await Promise.allSettled([
        inEnabled ? supabase.functions.invoke('market-movers', { body: { count: 8, market: 'IN' } }) : Promise.resolve({ data: null }),
        usEnabled ? supabase.functions.invoke('market-movers', { body: { count: 8, market: 'US' } }) : Promise.resolve({ data: null }),
      ]);

      const inData = inRes.status === 'fulfilled' ? (inRes.value as any)?.data : null;
      const usData = usRes.status === 'fulfilled' ? (usRes.value as any)?.data : null;

      const inHasData = !!(inData?.gainers?.length || inData?.losers?.length);
      const usHasData = !!(usData?.gainers?.length || usData?.losers?.length);

      // Only overwrite a market's data if the new payload contains rows.
      // Otherwise keep cached/previous values so the section doesn't vanish.
      setMarkets((prev) => ({
        IN: inHasData
          ? { gainers: inData.gainers || [], losers: inData.losers || [] }
          : (moversCache.IN?.data || prev.IN),
        US: usHasData
          ? { gainers: usData.gainers || [], losers: usData.losers || [] }
          : (moversCache.US?.data || prev.US),
      }));

      if (inHasData) moversCache.IN = { data: { gainers: inData.gainers, losers: inData.losers }, ts: Date.now() };
      if (usHasData) moversCache.US = { data: { gainers: usData.gainers, losers: usData.losers }, ts: Date.now() };
      if (inHasData || usHasData) persistMoversCache();

      if (!inHasData && !usHasData) {
        console.warn('market-movers: empty response for both markets, keeping cached data');
      }
    } catch (e) {
      console.warn('Failed to fetch market movers (keeping cached):', e);
    } finally {
      setLoading(false);
    }
  }, [usEnabled, inEnabled]);

  useEffect(() => {
    fetchMovers();
    const interval = setInterval(() => fetchMovers(), 5 * 60_000);
    return () => clearInterval(interval);
  }, [fetchMovers]);

  (ExploreStocks as any).__refresh = () => fetchMovers(true);

  if (!loading && Object.values(markets).every((market) => market.gainers.length === 0 && market.losers.length === 0)) return null;

  const SkeletonCards = () => (
    <div className="grid grid-cols-2 gap-3">
      {Array.from({ length: 4 }).map((_, i) => (
        <div key={i} className="glass-surface rounded-3xl p-4 min-h-[110px] animate-pulse">
          <div className="h-3 w-14 bg-muted-foreground/10 rounded mb-2" />
          <div className="h-4 w-20 bg-muted-foreground/10 rounded mb-2" />
          <div className="h-3 w-12 bg-muted-foreground/10 rounded" />
        </div>
      ))}
    </div>
  );

  const toGridStocks = (items: MarketStock[], market: MarketKey): StockGridItem[] => items.map((stock) => ({
    symbol: stock.symbol,
    name: stock.name,
    price: stock.price,
    change: stock.change,
    changeAmount: stock.changeAmount,
    spark: stock.spark,
    currency: market === 'IN' ? '₹' : '$',
  }));

  const MarketSection = ({
    market,
    label,
    exchange,
    gainers,
    losers,
  }: {
    market: MarketKey;
    label: string;
    exchange: string;
    gainers: MarketStock[];
    losers: MarketStock[];
  }) => (
    <div className="space-y-3">
      <BannerAdSlot placement={`movers_${market.toLowerCase()}_top`} />
      <div className="flex items-center justify-between px-1">
        <div>
          <p className="text-[13px] font-semibold text-foreground/85">{label} Movers</p>
          <p className="text-[10px] font-mono text-muted-foreground/40">
            Live · {exchange}
            {(market === 'US' || market === 'IN') && (
              <span className="ml-1">· {formatLocalSessionHours(market)}</span>
            )}
          </p>
        </div>
      </div>

      {loading ? <SkeletonCards /> : (
        <StockGridSection
          title="Top Gainers"
          stocks={toGridStocks(gainers, market)}
          onStockClick={(symbol) => navigate(`/stock/${symbol}`)}
          onViewMore={() => navigate(market === 'US' ? '/us-market?type=gainers' : '/gainers')}
        />
      )}

      {(loading || losers.length > 0) && (
        loading ? <SkeletonCards /> : (
          <>
          <BannerAdSlot placement={`movers_${market.toLowerCase()}_losers_top`} />
          <StockGridSection
            title="Top Losers"
            stocks={toGridStocks(losers, market)}
            onStockClick={(symbol) => navigate(`/stock/${symbol}`)}
            onViewMore={() => navigate(market === 'US' ? '/us-market?type=losers' : '/losers')}
          />
          </>
        )
      )}
    </div>
  );

  const inSection = inEnabled ? <MarketSection key="IN" market="IN" label="India" exchange="NSE" gainers={markets.IN.gainers} losers={markets.IN.losers} /> : null;
  const usSection = usEnabled ? <MarketSection key="US" market="US" label="US" exchange="NYSE · NASDAQ" gainers={markets.US.gainers} losers={markets.US.losers} /> : null;

  // GLOBAL accounts: show US first, but still surface India movers below since
  // Global users can hold both .NS and US tickers.
  // INDIA accounts: India first, then US (if enabled).
  return (
    <div className="space-y-6">
      {usFirst ? <>{usSection}{inSection}</> : <>{inSection}{usSection}</>}
    </div>
  );
}