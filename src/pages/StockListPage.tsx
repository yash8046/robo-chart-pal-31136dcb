import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, TrendingDown, TrendingUp } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import StockLogo from '@/components/StockLogo';
import { type StockGridItem } from '@/components/StockGridSection';
import { supabase } from '@/integrations/supabase/client';
import { usePersonalization } from '@/hooks/usePersonalization';
import { displayStockSymbol } from '@/lib/displaySymbols';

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

const getChangeAmount = (stock: StockGridItem) => {
  if (typeof stock.changeAmount === 'number') return stock.changeAmount;
  const previousPrice = stock.change <= -100 ? 0 : stock.price / (1 + stock.change / 100);
  return stock.price - previousPrice;
};

function StockListRow({ stock, rank, onClick }: { stock: StockGridItem; rank: number; onClick: () => void }) {
  const changeAmount = getChangeAmount(stock);
  const isGain = stock.change >= 0;

  return (
    <button
      type="button"
      onClick={onClick}
      className="group flex min-h-[82px] w-full items-center justify-between gap-3 rounded-2xl glass-surface px-3.5 py-3 text-left transition-all duration-200 active:scale-[0.98]"
    >
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-border/40 bg-muted/30 text-[11px] font-black text-muted-foreground">
          {rank}
        </div>
        <StockLogo symbol={stock.symbol} name={stock.name} size="sm" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-bold text-foreground">{displayStockSymbol(stock.symbol)}</p>
          <p className="truncate text-[11px] font-medium text-muted-foreground">{stock.name}</p>
          <div className="mt-1 h-1 overflow-hidden rounded-full bg-muted/40">
            <div className={`h-full rounded-full ${isGain ? 'bg-gain/70' : 'bg-loss/70'}`} style={{ width: `${Math.min(100, Math.max(12, Math.abs(stock.change) * 14))}%` }} />
          </div>
        </div>
      </div>

      <div className="min-w-[112px] rounded-xl border border-border/30 bg-background/35 px-2.5 py-2 text-right">
        <p className="text-[9px] font-bold uppercase tracking-wide text-muted-foreground">Last</p>
        <p className="truncate text-[14px] font-bold text-foreground">{formatPrice(stock)}</p>
        <p className={`truncate text-[12px] font-semibold ${isGain ? 'text-gain' : 'text-loss'}`}>
          {isGain ? '+' : ''}{stock.change.toFixed(2)}%
        </p>
        {Number.isFinite(changeAmount) && Math.abs(changeAmount) > 0 && (
          <p className={`truncate text-[10px] font-bold ${isGain ? 'text-gain/80' : 'text-loss/80'}`}>
            {changeAmount >= 0 ? '+' : '-'}{stock.currency || '₹'}{Math.abs(changeAmount).toLocaleString(stock.currency === '$' ? 'en-US' : 'en-IN', { maximumFractionDigits: 2 })}
          </p>
        )}
      </div>
    </button>
  );
}

export default function StockListPage({ mode }: { mode: ListMode }) {
  const navigate = useNavigate();
  const location = useLocation();
  const { recommendations } = usePersonalization();
  const config = pageConfig[mode];
  const params = new URLSearchParams(location.search);
  const requestedType = params.get('type') === 'losers' ? 'losers' : config.type;
  const [stocks, setStocks] = useState<StockGridItem[]>([]);
  const [loading, setLoading] = useState(mode !== 'recommendations');

  const title = mode === 'us-market'
    ? `US ${requestedType === 'losers' ? 'Top Losers' : 'Top Gainers'}`
    : config.title;
  const isLosersView = requestedType === 'losers';
  const marketLabel = config.market === 'US' ? 'NYSE · NASDAQ' : 'NSE';

  const recommendationStocks = useMemo(() => recommendations.map((stock) => toGridStock(stock, '₹')), [recommendations]);

  useEffect(() => {
    if (mode === 'recommendations') {
      setStocks(recommendationStocks);
      setLoading(false);
      return;
    }

    let active = true;
    setLoading(true);
    supabase.functions.invoke('market-movers', { body: { count: 24, market: config.market } })
      .then(({ data }) => {
        if (!active) return;
        const list = requestedType === 'losers' ? data?.losers : data?.gainers;
        setStocks((list || []).map((stock: any) => toGridStock(stock, config.market === 'US' ? '$' : '₹')));
      })
      .finally(() => active && setLoading(false));

    return () => { active = false; };
  }, [config.market, mode, recommendationStocks, requestedType]);

  return (
    <main className="min-h-[100dvh] bg-background pb-28">
      <div
        className="sticky top-0 z-20 flex items-center gap-3 border-b border-border/30 bg-background/95 px-4 pb-3 pt-[max(0.75rem,calc(env(safe-area-inset-top,0px)+0.75rem))] backdrop-blur-xl"
      >
        <button type="button" onClick={() => navigate(-1)} className="rounded-full p-2 active:scale-95">
          <ArrowLeft className="h-5 w-5 text-foreground" />
        </button>
        <div>
          <h1 className="text-base font-semibold text-foreground">{title}</h1>
          <p className="text-[11px] font-medium text-muted-foreground">Full list</p>
        </div>
      </div>

      <div className="space-y-4 px-4 py-4">
        <section className="overflow-hidden rounded-3xl border border-border/40 bg-gradient-to-br from-card via-background to-muted/30 p-4 shadow-sm">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">{marketLabel}</p>
              <h2 className="mt-1 text-xl font-black leading-tight text-foreground">{isLosersView ? 'Market Pressure' : 'Momentum Leaders'}</h2>
              <p className="mt-1 text-[12px] font-medium text-muted-foreground">{stocks.length || 24} ranked stocks with live price movement</p>
            </div>
            <div className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ${isLosersView ? 'bg-loss/10 text-loss' : 'bg-gain/10 text-gain'}`}>
              {isLosersView ? <TrendingDown className="h-6 w-6" /> : <TrendingUp className="h-6 w-6" />}
            </div>
          </div>
          <div className="mt-4 grid grid-cols-3 gap-2">
            <div className="rounded-2xl bg-muted/30 px-3 py-2">
              <p className="text-[9px] font-bold uppercase text-muted-foreground">List</p>
              <p className="text-[12px] font-bold text-foreground">{isLosersView ? 'Losers' : 'Gainers'}</p>
            </div>
            <div className="rounded-2xl bg-muted/30 px-3 py-2">
              <p className="text-[9px] font-bold uppercase text-muted-foreground">Market</p>
              <p className="text-[12px] font-bold text-foreground">{config.market}</p>
            </div>
            <div className="rounded-2xl bg-muted/30 px-3 py-2">
              <p className="text-[9px] font-bold uppercase text-muted-foreground">Count</p>
              <p className="text-[12px] font-bold text-foreground">{stocks.length || '—'}</p>
            </div>
          </div>
        </section>

        {loading ? (
          <div className="grid grid-cols-1 gap-3">
            {Array.from({ length: 8 }).map((_, index) => (
              <div key={index} className="min-h-[82px] animate-pulse rounded-2xl glass-surface p-4" />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3">
            {stocks.map((stock, index) => (
              <StockListRow key={stock.symbol} rank={index + 1} stock={stock} onClick={() => navigate(`/stock/${stock.symbol}`)} />
            ))}
          </div>
        )}
      </div>
    </main>
  );
}