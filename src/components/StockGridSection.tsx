import { ArrowRight } from 'lucide-react';
import StockLogo from '@/components/StockLogo';
import { displayStockSymbol } from '@/lib/displaySymbols';
import Sparkline from '@/components/Sparkline';
import { formatPrice as formatPriceCentral } from '@/lib/exchangeRate';
import { useActiveCurrency } from '@/hooks/useActiveCurrency';

export interface StockGridItem {
  symbol: string;
  name: string;
  price: number;
  change: number;
  changeAmount?: number;
  currency?: '₹' | '$';
  spark?: number[];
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
  return formatPriceCentral(stock.price, source, { decimals: source === 'USD' ? 1 : 2 });
};

const getChangeAmount = (stock: StockGridItem) => {
  if (typeof stock.changeAmount === 'number') return stock.changeAmount;
  const previousPrice = stock.change <= -100 ? 0 : stock.price / (1 + stock.change / 100);
  return stock.price - previousPrice;
};

export function StockCard({ stock, onClick }: { stock: StockGridItem; onClick: () => void }) {
  useActiveCurrency();
  const changeAmount = getChangeAmount(stock);

  return (
    <button
      type="button"
      onClick={onClick}
      className="min-h-[110px] rounded-3xl glass-surface p-4 text-left shadow-sm transition-all duration-200 hover:scale-[1.02] hover:shadow-md active:scale-[0.98]"
    >
      <div className="mb-2 flex items-start gap-2.5">
        <StockLogo symbol={stock.symbol} name={stock.name} size="sm" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[12px] font-bold text-foreground">{displayStockSymbol(stock.symbol)}</p>
          <p className="truncate text-[10px] font-medium text-muted-foreground">{stock.name}</p>
        </div>
      </div>
      <div className="flex items-end justify-between gap-2 min-w-0">
        <div className="min-w-0 flex-1">
          <p className="truncate text-[16px] font-bold text-foreground">{formatPrice(stock)}</p>
          <p className={`mt-1 truncate text-[12px] font-semibold ${stock.change >= 0 ? 'text-gain' : 'text-loss'}`}>
            {stock.change >= 0 ? '+' : ''}{stock.change.toFixed(2)}%
            {Number.isFinite(changeAmount) && Math.abs(changeAmount) > 0 && (
              <span className="ml-1 text-[10px] font-bold opacity-80">
                ({changeAmount >= 0 ? '+' : ''}{formatPriceCentral(Math.abs(changeAmount), stock.currency === '$' ? 'USD' : 'INR', { decimals: 2 })})
              </span>
            )}
          </p>
        </div>
        {stock.spark && stock.spark.length > 1 && (
          <Sparkline data={stock.spark} positive={stock.change >= 0} width={56} height={24} className="hidden md:block shrink-0 opacity-90" />
        )}
      </div>
    </button>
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

import AssetListRow from '@/components/AssetListRow';

export default function StockGridSection({ title, subtitle, stocks, onStockClick, onViewMore }: StockGridSectionProps) {
  const previewStocks = stocks.slice(0, 4);
  const showViewMore = stocks.length > 4;

  if (stocks.length === 0) return null;

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between px-1">
        <div>
          <h2 className="text-[13px] font-semibold text-foreground">{title}</h2>
          {subtitle && <p className="text-[10px] font-medium text-muted-foreground">{subtitle}</p>}
        </div>
        {showViewMore && (
          <button type="button" onClick={onViewMore} className="text-[11px] font-semibold text-primary active:opacity-70">
            View more →
          </button>
        )}
      </div>

      <div className="space-y-2">
        {previewStocks.map((stock) => (
          <AssetListRow
            key={stock.symbol}
            asset={{
              symbol: stock.symbol,
              name: stock.name,
              price: stock.price,
              changePercent: stock.change,
              currency: stock.currency,
              kind: 'stock',
            }}
            onClick={() => onStockClick(stock.symbol)}
          />
        ))}
      </div>
    </section>
  );
}
