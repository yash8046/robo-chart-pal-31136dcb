import WatchlistStar from '@/components/home/WatchlistStar';
import { Button } from '@/components/ui/button';
import { ArrowRight } from 'lucide-react';
import StockLogo from '@/components/StockLogo';
import CryptoLogo from '@/components/CryptoLogo';
import { displayStockSymbol } from '@/lib/displaySymbols';
import Sparkline from '@/components/Sparkline';
import { formatPrice as formatPriceCentral } from '@/lib/exchangeRate';
import { useActiveCurrency } from '@/hooks/useActiveCurrency';
import { getLastQuote, setLastQuote } from '@/lib/lastPriceCache';

export interface StockGridItem {
  symbol: string;
  name: string;
  price: number;
  change: number;
  changeAmount?: number;
  currency?: '₹' | '$';
  spark?: number[];
  assetType?: 'stock' | 'crypto';
  baseAsset?: string;
}

interface StockGridSectionProps {
  title: string;
  subtitle?: string;
  stocks: StockGridItem[];
  onStockClick: (symbol: string) => void;
  onViewMore: () => void;
}

const formatPrice = (stock: StockGridItem) => {
  const source: 'INR' | 'USD' = stock.currency === '$' ? 'USD' : 'INR';
  // Always 2 decimals so cards never read "₹52,359.4" or "₹978" — stays
  // consistent for USD-sourced US stocks after INR conversion too.
  return formatPriceCentral(stock.price, source, { decimals: 2 });
};

const getChangeAmount = (stock: StockGridItem) => {
  if (typeof stock.changeAmount === 'number') return stock.changeAmount;
  const previousPrice = stock.change <= -100 ? 0 : stock.price / (1 + stock.change / 100);
  return stock.price - previousPrice;
};

export function StockCard({ stock, onClick }: { stock: StockGridItem; onClick: () => void }) {
  useActiveCurrency();

  // While a quote is still being fetched the incoming price is 0. Show the last
  // known price/change from localStorage instead, and "—" if we never had one.
  const quoteKey = `${stock.assetType === 'crypto' ? 'crypto' : 'stock'}:${stock.symbol}`;
  const live = Number.isFinite(stock.price) && stock.price > 0;
  const cached = live ? null : getLastQuote(quoteKey);
  if (live) {
    setLastQuote(quoteKey, {
      price: stock.price,
      change: stock.change,
      changeAmount: stock.changeAmount,
      currency: stock.currency === '$' ? 'USD' : 'INR',
    });
  }
  const resolved: StockGridItem = cached
    ? { ...stock, price: cached.price, change: cached.change, changeAmount: cached.changeAmount }
    : stock;
  const hasQuote = Number.isFinite(resolved.price) && resolved.price > 0;
  const changeAmount = getChangeAmount(resolved);


  return (
    <div className="relative min-w-0">
      <WatchlistStar symbol={stock.symbol} name={displayStockSymbol(stock.symbol)} crypto={stock.assetType === 'crypto'} />
      <Button variant="ghost" type="button" onClick={onClick}
        className="block h-auto min-h-[110px] w-full whitespace-normal rounded-3xl glass-surface p-4 text-left shadow-sm transition-all duration-200 hover:bg-card active:scale-[0.98]">

      <div className="mb-2 flex items-start gap-2.5 pr-7">
        {stock.assetType === 'crypto' ? (
          <CryptoLogo baseAsset={stock.baseAsset || stock.symbol.replace(/USDT$|USD$/i, '')} size={32} />
        ) : (
          <StockLogo symbol={stock.symbol} name={stock.name} size="sm" />
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate text-[12px] font-bold text-foreground">{stock.assetType === 'crypto' ? (stock.baseAsset || stock.symbol.replace(/USDT$|USD$/i, '')) : displayStockSymbol(stock.symbol)}</p>
          <p className="truncate text-[10px] font-medium text-muted-foreground">{stock.name}</p>
        </div>
      </div>
      <div className="flex items-end justify-between gap-2 min-w-0">
        <div className="min-w-0 flex-1">
          <p className="truncate text-[16px] font-bold text-foreground">{hasQuote ? formatPrice(resolved) : '—'}</p>
          {hasQuote ? (
            <p className={`mt-1 truncate text-[12px] font-semibold ${resolved.change >= 0 ? 'text-gain' : 'text-loss'}`}>
              {resolved.change >= 0 ? '+' : ''}{resolved.change.toFixed(2)}%
              {Number.isFinite(changeAmount) && Math.abs(changeAmount) > 0 && (
                <span className="ml-1 text-[10px] font-bold opacity-80">
                  ({changeAmount >= 0 ? '+' : ''}{formatPriceCentral(Math.abs(changeAmount), resolved.currency === '$' ? 'USD' : 'INR', { decimals: 2 })})
                </span>
              )}
            </p>
          ) : (
            <p className="mt-1 truncate text-[12px] font-semibold text-muted-foreground">—</p>
          )}
        </div>
        {stock.spark && stock.spark.length > 1 && (
          <Sparkline data={stock.spark} positive={stock.change >= 0} width={56} height={24} className="hidden md:block shrink-0 opacity-90" />
        )}
      </div>
      </Button>
    </div>
  );
}

function ViewMoreCard({ stocks, visibleCount, onClick }: { stocks: StockGridItem[]; visibleCount: number; onClick: () => void }) {
  const preview = stocks.slice(visibleCount, visibleCount + 5);

  return (
    <button
      type="button"
      onClick={onClick}
      className="min-h-[110px] rounded-3xl glass-surface p-4 text-left shadow-sm transition-all duration-200 hover:scale-[1.02] hover:shadow-md active:scale-[0.98]"
    >
      <div className="mb-4 flex h-9 items-center">
        {preview.map((stock, index) => (
          <div key={stock.symbol} className={index === 0 ? '' : '-ml-2'}>
            <StockLogo symbol={stock.symbol} name={stock.name} size="sm" />
          </div>
        ))}
      </div>
      <div className="flex items-center gap-1 text-[13px] font-semibold text-foreground">
        <span>View More</span>
        <ArrowRight className="h-3.5 w-3.5" />
      </div>
      <p className="mt-1 text-[10px] font-medium text-muted-foreground">Full list</p>
    </button>
  );
}

export default function StockGridSection({ title, subtitle, stocks, onStockClick, onViewMore }: StockGridSectionProps) {
  const previewStocks = stocks.slice(0, 3);
  const showViewMore = stocks.length > 3;

  if (stocks.length === 0) return null;

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between px-1">
        <div>
          <h2 className="text-[13px] font-semibold text-foreground">{title}</h2>
          {subtitle && <p className="text-[10px] font-medium text-muted-foreground">{subtitle}</p>}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        {previewStocks.map((stock) => (
          <StockCard key={stock.symbol} stock={stock} onClick={() => onStockClick(stock.symbol)} />
        ))}
        {showViewMore && <ViewMoreCard stocks={stocks} visibleCount={previewStocks.length} onClick={onViewMore} />}
      </div>
    </section>
  );
}