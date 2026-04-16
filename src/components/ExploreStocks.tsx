import { useState, useEffect, useCallback } from 'react';
import { TrendingUp, TrendingDown } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import { useTradingStore } from '@/stores/tradingStore';

interface MarketStock {
  symbol: string;
  name: string;
  price: number;
  change: number;
}

// Hydrate in-memory cache from localStorage on module load
const moversCache: Record<string, { gainers: MarketStock[]; losers: MarketStock[]; ts: number }> = (() => {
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
  const { marketRegion } = useTradingStore();
  const [gainers, setGainers] = useState<MarketStock[]>([]);
  const [losers, setLosers] = useState<MarketStock[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchMovers = useCallback(async (force = false) => {
    const cached = moversCache[marketRegion];
    if (!force && cached && Date.now() - cached.ts < CACHE_TTL) {
      setGainers(cached.gainers);
      setLosers(cached.losers);
      setLoading(false);
      return;
    }
    // Show cached data instantly while fetching fresh
    if (cached) {
      setGainers(cached.gainers);
      setLosers(cached.losers);
      setLoading(false);
    } else {
      setLoading(true);
    }
    try {
      const { data } = await supabase.functions.invoke('market-movers', {
        body: { count: 10, market: marketRegion },
      });
      if (data) {
        const g = data.gainers?.length ? data.gainers : [];
        const l = data.losers?.length ? data.losers : [];
        setGainers(g);
        setLosers(l);
        moversCache[marketRegion] = { gainers: g, losers: l, ts: Date.now() };
        persistMoversCache();
      }
    } catch (e) {
      console.warn('Failed to fetch market movers:', e);
    } finally {
      setLoading(false);
    }
  }, [marketRegion]);

  useEffect(() => {
    fetchMovers();
    const interval = setInterval(() => fetchMovers(), 5 * 60_000);
    return () => clearInterval(interval);
  }, [fetchMovers]);

  (ExploreStocks as any).__refresh = () => fetchMovers(true);

  if (!loading && gainers.length === 0 && losers.length === 0) return null;

  const currencySymbol = marketRegion === 'IN' ? '₹' : '$';
  const exchangeLabel = marketRegion === 'IN' ? 'NSE' : 'US';

  const SkeletonCards = () => (
    <>
      {Array.from({ length: 4 }).map((_, i) => (
        <div key={i} className="flex-shrink-0 glass-surface rounded-2xl px-3.5 py-2.5 min-w-[110px] animate-pulse">
          <div className="h-3 w-12 bg-muted-foreground/10 rounded mb-1.5" />
          <div className="h-2.5 w-16 bg-muted-foreground/10 rounded mb-1.5" />
          <div className="h-2.5 w-10 bg-muted-foreground/10 rounded" />
        </div>
      ))}
    </>
  );

  const StockCard = ({ s }: { s: MarketStock }) => (
    <button
      onClick={() => navigate(`/stock/${s.symbol}`)}
      className={`flex-shrink-0 rounded-2xl px-3.5 py-2.5 min-w-[110px] text-left active:scale-95 transition-all duration-150 glass-surface ${
        s.change >= 0
          ? 'hover:shadow-[0_0_12px_hsl(142_71%_45%/0.08)]'
          : 'hover:shadow-[0_0_12px_hsl(0_72%_51%/0.08)]'
      }`}
    >
      <div className="font-mono text-[11px] font-bold text-foreground/90 truncate">{s.symbol}</div>
      <div className="font-mono text-[13px] font-bold text-foreground mt-0.5">
        {currencySymbol}{s.price.toLocaleString(marketRegion === 'IN' ? 'en-IN' : 'en-US', { maximumFractionDigits: 1 })}
      </div>
      <div className={`font-mono text-[11px] font-semibold mt-0.5 ${s.change >= 0 ? 'text-gain' : 'text-loss'}`}>
        {s.change >= 0 ? '+' : ''}{s.change.toFixed(2)}%
      </div>
    </button>
  );

  return (
    <div className="space-y-3">
      {/* Gainers */}
      <div>
        <div className="flex items-center justify-between px-1 mb-2">
          <div className="flex items-center gap-1.5">
            <TrendingUp className="w-3.5 h-3.5 text-gain/70" />
            <span className="text-[12px] font-semibold text-foreground/80">Top Gainers</span>
          </div>
          <span className="text-[9px] text-muted-foreground/40 font-mono">Live · {exchangeLabel}</span>
        </div>
        <div className="flex gap-2 overflow-x-auto scrollbar-thin pb-1">
          {loading ? <SkeletonCards /> : gainers.map(s => <StockCard key={s.symbol} s={s} />)}
        </div>
      </div>

      {/* Losers */}
      {(loading || losers.length > 0) && (
        <div>
          <div className="flex items-center justify-between px-1 mb-2">
            <div className="flex items-center gap-1.5">
              <TrendingDown className="w-3.5 h-3.5 text-loss/70" />
              <span className="text-[12px] font-semibold text-foreground/80">Top Losers</span>
            </div>
            <span className="text-[9px] text-muted-foreground/40 font-mono">Live · {exchangeLabel}</span>
          </div>
          <div className="flex gap-2 overflow-x-auto scrollbar-thin pb-1">
            {loading ? <SkeletonCards /> : losers.map(s => <StockCard key={s.symbol} s={s} />)}
          </div>
        </div>
      )}
    </div>
  );
}