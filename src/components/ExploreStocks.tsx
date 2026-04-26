import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import StockLogo from '@/components/StockLogo';

interface MarketStock {
  symbol: string;
  name: string;
  price: number;
  change: number;
}

type MarketKey = 'IN' | 'US';

interface MarketMovers {
  gainers: MarketStock[];
  losers: MarketStock[];
}

// Hydrate in-memory cache from localStorage on module load
const moversCache: Partial<Record<MarketKey, { data: MarketMovers; ts: number }>> = (() => {
  try {
    const stored = localStorage.getItem('explore-movers-cache');
    return stored ? JSON.parse(stored) : {};
  } catch { return {}; }
})();
const CACHE_TTL = 3 * 60_000;

function persistMoversCache() {
  try { localStorage.setItem('explore-movers-cache', JSON.stringify(moversCache)); } catch {}
}

export default function ExploreStocks() {
  const navigate = useNavigate();
  const [markets, setMarkets] = useState<Record<MarketKey, MarketMovers>>({
    IN: { gainers: [], losers: [] },
    US: { gainers: [], losers: [] },
  });
  const [loading, setLoading] = useState(true);

  const fetchMovers = useCallback(async (force = false) => {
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

    try {
      const [inRes, usRes] = await Promise.allSettled([
        supabase.functions.invoke('market-movers', { body: { count: 4, market: 'IN' } }),
        supabase.functions.invoke('market-movers', { body: { count: 4, market: 'US' } }),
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
  }, []);

  useEffect(() => {
    fetchMovers();
    const interval = setInterval(() => fetchMovers(), 5 * 60_000);
    return () => clearInterval(interval);
  }, [fetchMovers]);

  (ExploreStocks as any).__refresh = () => fetchMovers(true);

  if (!loading && Object.values(markets).every((market) => market.gainers.length === 0 && market.losers.length === 0)) return null;

  const SkeletonCards = () => (
    <div className="grid grid-cols-4 gap-2 sm:grid-cols-5 md:grid-cols-6">
      {Array.from({ length: 8 }).map((_, i) => (
        <div key={i} className="aspect-square min-h-[88px] rounded-xl bg-card p-2 animate-pulse">
          <div className="mx-auto mb-2 h-7 w-7 rounded-full bg-muted" />
          <div className="mx-auto mb-1 h-3 w-10 rounded bg-muted" />
          <div className="mx-auto mb-1 h-3 w-12 rounded bg-muted" />
          <div className="mx-auto h-3 w-9 rounded bg-muted" />
        </div>
      ))}
    </div>
  );

  const StockCard = ({ s, market }: { s: MarketStock; market: MarketKey }) => (
    <button
      onClick={() => navigate(`/stock/${s.symbol}`)}
      className="aspect-square min-h-[88px] rounded-xl bg-card p-2 text-center transition-transform duration-100 active:scale-95"
    >
      <div className="mx-auto mb-1 flex justify-center">
        <StockLogo symbol={s.symbol} name={s.name} size="sm" />
      </div>
      <div className="truncate text-[11px] font-semibold text-foreground">{s.symbol}</div>
      <div className="truncate text-[10px] font-semibold text-foreground">
        {market === 'IN' ? '₹' : '$'}{s.price.toLocaleString(market === 'IN' ? 'en-IN' : 'en-US', { maximumFractionDigits: 1 })}
      </div>
      <div className={`truncate text-[10px] font-medium ${s.change >= 0 ? 'text-gain' : 'text-loss'}`}>
        {s.change >= 0 ? '+' : ''}{s.change.toFixed(2)}%
      </div>
    </button>
  );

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
      <div className="flex items-center justify-between px-1">
        <div>
          <p className="text-[13px] font-semibold text-foreground/85">{label} Movers</p>
          <p className="text-[10px] font-mono text-muted-foreground/40">Live · {exchange}</p>
        </div>
      </div>

      <div>
        <div className="flex items-center gap-1.5 px-1 mb-2">
          <TrendingUp className="w-3.5 h-3.5 text-gain/70" />
          <span className="text-[12px] font-semibold text-foreground/80">Top Gainers</span>
        </div>
        {loading ? (
          <SkeletonCards />
        ) : (
          <div className="grid grid-cols-2 gap-3">
            {gainers.map((stock) => <StockCard key={`${market}-g-${stock.symbol}`} s={stock} market={market} />)}
          </div>
        )}
      </div>

      {(loading || losers.length > 0) && (
        <div>
          <div className="flex items-center gap-1.5 px-1 mb-2">
            <TrendingDown className="w-3.5 h-3.5 text-loss/70" />
            <span className="text-[12px] font-semibold text-foreground/80">Top Losers</span>
          </div>
          {loading ? (
            <SkeletonCards />
          ) : (
            <div className="grid grid-cols-2 gap-3">
              {losers.map((stock) => <StockCard key={`${market}-l-${stock.symbol}`} s={stock} market={market} />)}
            </div>
          )}
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-6">
      <MarketSection market="IN" label="India" exchange="NSE" gainers={markets.IN.gainers} losers={markets.IN.losers} />
      <MarketSection market="US" label="US" exchange="NYSE · NASDAQ" gainers={markets.US.gainers} losers={markets.US.losers} />
    </div>
  );
}