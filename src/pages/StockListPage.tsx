import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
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

function StockListRow({ stock, onClick }: { stock: StockGridItem; onClick: () => void }) {
  const changeAmount = getChangeAmount(stock);
  const isGain = stock.change >= 0;

  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-h-[76px] w-full items-center justify-between gap-3 rounded-2xl glass-surface px-4 py-3 text-left transition-all duration-200 active:scale-[0.98]"
    >
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <StockLogo symbol={stock.symbol} name={stock.name} size="sm" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-bold text-foreground">{displayStockSymbol(stock.symbol)}</p>
          <p className="truncate text-[11px] font-medium text-muted-foreground">{stock.name}</p>
        </div>
      </div>

      <div className="min-w-[112px] text-right">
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
    <main className="min-h-[100dvh] bg-background pb-28 pt-safe">
      <div className="sticky top-0 z-20 flex items-center gap-3 border-b border-border/30 bg-background/95 px-4 py-3 backdrop-blur-xl">
        <button type="button" onClick={() => navigate(-1)} className="rounded-full p-2 active:scale-95">
          <ArrowLeft className="h-5 w-5 text-foreground" />
        </button>
        <div>
          <h1 className="text-base font-semibold text-foreground">{title}</h1>
          <p className="text-[11px] font-medium text-muted-foreground">Full list</p>
        </div>
      </div>

      <div className="px-4 py-4">
        {loading ? (
          <div className="grid grid-cols-1 gap-3">
            {Array.from({ length: 8 }).map((_, index) => (
              <div key={index} className="min-h-[110px] animate-pulse rounded-3xl glass-surface p-4" />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3">
            {stocks.map((stock) => (
              <StockListRow key={stock.symbol} stock={stock} onClick={() => navigate(`/stock/${stock.symbol}`)} />
            ))}
          </div>
        )}
      </div>
    </main>
  );
}