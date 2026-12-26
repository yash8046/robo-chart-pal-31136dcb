import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import StockLogo from '@/components/StockLogo';
import { type StockGridItem } from '@/components/StockGridSection';
import { supabase } from '@/integrations/supabase/client';
import { usePersonalization } from '@/hooks/usePersonalization';
import { displayStockSymbol } from '@/lib/displaySymbols';
import { useFeatureEnabled } from '@/lib/featureFlags';
import { getLastQuote, setLastQuote } from '@/lib/lastPriceCache';
import { useLiveStockPrices } from '@/hooks/useLivePrice';
import { US_STOCK_SET } from '@/data/usStockUniverse';

type ListMode = 'recommendations' | 'gainers' | 'losers' | 'us-market';

const pageConfig: Record<ListMode, { title: string; market: 'IN' | 'US'; type: 'gainers' | 'losers' }> = {
  recommendations: { title: 'Stocks You May Like', market: 'IN', type: 'gainers' },
  gainers: { title: 'Top Gainers', market: 'IN', type: 'gainers' },
  losers: { title: 'Top Losers', market: 'IN', type: 'losers' },
  'us-market': { title: 'US Market', market: 'US', type: 'gainers' },
};

const toGridStock = (stock: any, currency: '₹' | '$'): StockGridItem => ({
  symbol: stock.symbol,
  name: stock.name || stock.symbol,
  price: Number(stock.price || 0),
  change: Number(stock.change ?? stock.changePercent ?? 0),
  changeAmount: typeof stock.changeAmount === 'number' ? stock.changeAmount : undefined,
  currency,
});

const formatPrice = (stock: StockGridItem) => {
  const locale = stock.currency === '$' ? 'en-US' : 'en-IN';
  return `${stock.currency || '₹'}${stock.price.toLocaleString(locale, { maximumFractionDigits: stock.currency === '$' ? 1 : 2 })}`;
};

function StockListRow({ stock, onClick }: { stock: StockGridItem; onClick: () => void }) {
  const quoteKey = `stock:${stock.symbol}`;
  const live = Number.isFinite(stock.price) && stock.price > 0;
  const cached = live ? null : getLastQuote(quoteKey);
  if (live) setLastQuote(quoteKey, { price: stock.price, change: stock.change, changeAmount: stock.changeAmount, currency: stock.currency === '$' ? 'USD' : 'INR' });
  const resolved: StockGridItem = cached
    ? { ...stock, price: cached.price, change: cached.change, changeAmount: cached.changeAmount }
    : stock;
  const hasQuote = Number.isFinite(resolved.price) && resolved.price > 0;
  const isGain = resolved.change >= 0;


  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center justify-between gap-3 rounded-2xl glass-surface px-4 py-3 text-left transition-all duration-200 active:scale-[0.98]"
    >
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <StockLogo symbol={stock.symbol} name={stock.name} size="sm" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[14px] font-bold text-foreground">{displayStockSymbol(stock.symbol)}</p>
          <p className="truncate text-[11px] font-medium text-muted-foreground">{stock.name}</p>
        </div>
      </div>

      <div className="text-right">
        <p className="text-[14px] font-bold text-foreground">{hasQuote ? formatPrice(resolved) : '—'}</p>
        <p className={`text-[12px] font-semibold ${!hasQuote ? 'text-muted-foreground' : isGain ? 'text-gain' : 'text-loss'}`}>
          {hasQuote ? `${isGain ? '+' : ''}${resolved.change.toFixed(2)}%` : '—'}
        </p>
      </div>
    </button>
  );
}

// Module-scoped SWR cache — survives route changes within the session and
// instantly hydrates the list on revisit (eliminates the Android WebView
// flicker where skeletons flash before real values arrive).
const moversCache = new Map<string, { stocks: StockGridItem[]; ts: number }>();
const SWR_KEY = (market: 'IN' | 'US', type: 'gainers' | 'losers') => `movers:${market}:${type}`;
const SWR_TTL = 3 * 60_000; // match the edge function's 3m cache

function readSessionCache(key: string): StockGridItem[] | null {
  try {
    const raw = sessionStorage.getItem(`__${key}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { stocks: StockGridItem[]; ts: number };
    if (Date.now() - parsed.ts > SWR_TTL * 4) return null; // hard ceiling
    return parsed.stocks;
  } catch { return null; }
}
function writeSessionCache(key: string, stocks: StockGridItem[]) {
  try { sessionStorage.setItem(`__${key}`, JSON.stringify({ stocks, ts: Date.now() })); } catch {}
}

export default function StockListPage({ mode }: { mode: ListMode }) {
  const navigate = useNavigate();
  const location = useLocation();
  const { recommendations } = usePersonalization();
  const usMarketEnabled = useFeatureEnabled('us_market_enabled');
  const config = pageConfig[mode];
  const params = new URLSearchParams(location.search);
  const requestedType = params.get('type') === 'losers' ? 'losers' : config.type;

  const recommendationStocks = useMemo(() => recommendations.map((stock) => toGridStock(stock, US_STOCK_SET.has(stock.symbol.toUpperCase()) ? '$' : '₹')), [recommendations]);
  const liveEntries = useMemo(() => mode !== 'recommendations' ? [] : recommendationStocks.map((stock) => {
    const isUs = stock.currency === '$';
    return {
      key: stock.symbol.toUpperCase(),
      meta: { yahooSymbol: isUs ? stock.symbol : `${stock.symbol}.NS`, region: (isUs ? 'US' : 'IN') as 'US' | 'IN' },
    };
  }), [mode, recommendationStocks]);
  const livePrices = useLiveStockPrices(liveEntries);

  // Synchronously seed state from cache so the very first paint shows real
  // values — no skeleton flash on revisit.
  const cacheKey = SWR_KEY(config.market, requestedType);
  const initial = useMemo<StockGridItem[]>(() => {
    if (mode === 'recommendations') return recommendationStocks;
    return moversCache.get(cacheKey)?.stocks ?? readSessionCache(cacheKey) ?? [];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, cacheKey]);

  const [stocks, setStocks] = useState<StockGridItem[]>(initial);
  // Only show skeletons when we genuinely have nothing to render.
  const [loading, setLoading] = useState(initial.length === 0 && mode !== 'recommendations');

  const title = mode === 'us-market'
    ? `US ${requestedType === 'losers' ? 'Top Losers' : 'Top Gainers'}`
    : config.title;

  const unavailable = mode === 'us-market' && !usMarketEnabled;

  useEffect(() => {
    if (unavailable) return;
    if (mode === 'recommendations') {
      setStocks(recommendationStocks);
      setLoading(false);
      return;
    }

    // Hydrate from cache synchronously on mount/key change.
    const cached = moversCache.get(cacheKey)?.stocks ?? readSessionCache(cacheKey);
    if (cached && cached.length) {
      setStocks(cached);
      setLoading(false);
    }

    // Skip the network call entirely if our in-memory cache is still fresh.
    const cachedEntry = moversCache.get(cacheKey);
    if (cachedEntry && Date.now() - cachedEntry.ts < SWR_TTL) return;

    let active = true;
    supabase.functions.invoke('market-movers', { body: { count: 24, market: config.market } })
      .then(({ data }) => {
        if (!active) return;
        const list = requestedType === 'losers' ? data?.losers : data?.gainers;
        const next = (list || []).map((stock: any) => toGridStock(stock, config.market === 'US' ? '$' : '₹'));
        if (next.length === 0 && stocks.length > 0) return; // never wipe stale data with empty
        setStocks(next);
        moversCache.set(cacheKey, { stocks: next, ts: Date.now() });
        writeSessionCache(cacheKey, next);
      })
      .finally(() => active && setLoading(false));

    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config.market, mode, recommendationStocks, requestedType, cacheKey, unavailable]);

  if (unavailable) {
    return (
      <main className="grid min-h-[100dvh] place-items-center bg-background px-6 text-center">
        <div>
          <h1 className="text-3xl font-bold text-foreground">404</h1>
          <p className="mt-2 text-sm text-muted-foreground">Page not found</p>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-[100dvh] bg-background pb-28">
      <div className="sticky top-0 z-20 flex items-center gap-3 border-b border-border/30 bg-background/95 px-4 pb-3 pt-[max(0.75rem,calc(env(safe-area-inset-top,0px)+0.75rem))] backdrop-blur-xl">
        <button type="button" onClick={() => navigate(-1)} aria-label="Back" className="rounded-full p-2 active:scale-95">
          <ArrowLeft className="h-5 w-5 text-foreground" />
        </button>
        <div>
          <h1 className="text-base font-semibold text-foreground">{title}</h1>
          <p className="text-[11px] font-medium text-muted-foreground">{stocks.length || ''} {stocks.length ? 'stocks' : 'Full list'}</p>
        </div>
      </div>

      <div className="space-y-2 px-4 py-4">
        {loading ? (
          Array.from({ length: 8 }).map((_, index) => (
            <div key={index} className="h-[68px] animate-pulse rounded-2xl glass-surface" />
          ))
        ) : (
          stocks.map((stock) => {
            const live = livePrices[stock.symbol.toUpperCase()];
            return live && live.price > 0 ? { ...stock, price: live.price, change: live.changePct ?? stock.change } : stock;
          }).map((stock) => (
            <StockListRow key={stock.symbol} stock={stock} onClick={() => navigate(`/stock/${stock.symbol}`)} />
          ))
        )}
      </div>
    </main>
  );
}