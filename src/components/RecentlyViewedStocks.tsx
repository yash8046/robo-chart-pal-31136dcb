import { useNavigate } from 'react-router-dom';
import StockLogo from '@/components/StockLogo';
import { usePersonalization } from '@/hooks/usePersonalization';
import { type RecentlyViewedStock } from '@/lib/recentlyViewedStocks';
import { displayStockSymbol } from '@/lib/displaySymbols';

const formatPrice = (price: number) => price > 0 ? `₹${price.toLocaleString('en-IN', { maximumFractionDigits: 2 })}` : '—';

export function RecentlyViewedItem({ stock, onClick }: { stock: RecentlyViewedStock; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="h-[88px] w-[82px] flex-shrink-0 rounded-xl bg-card p-2 text-center transition-transform duration-100 active:scale-95"
    >
      <div className="mx-auto mb-1 flex justify-center">
        <StockLogo symbol={stock.symbol} name={stock.name} size="sm" />
      </div>
      <p className="truncate text-[11px] font-semibold text-foreground">{displayStockSymbol(stock.symbol)}</p>
      <p className="truncate text-[10px] font-semibold text-foreground">{formatPrice(stock.price)}</p>
      <p className={`truncate text-[10px] font-medium ${stock.changePercent >= 0 ? 'text-gain' : 'text-loss'}`}>
        {stock.changePercent >= 0 ? '+' : ''}{stock.changePercent.toFixed(2)}%
      </p>
    </button>
  );
}

export default function RecentlyViewedStocks() {
  const navigate = useNavigate();
  const { recentlyViewed } = usePersonalization();

  if (recentlyViewed.length === 0) return null;

  const openStock = (symbol: string) => navigate(`/stock/${symbol}`);
  const visibleItems = recentlyViewed.slice(0, 6);

  return (
    <section className="space-y-2">
      <div className="px-1">
        <h2 className="text-[13px] font-medium text-foreground">Recently Viewed</h2>
      </div>
      <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-thin">
        {visibleItems.map((stock) => <RecentlyViewedItem key={stock.symbol} stock={stock} onClick={() => openStock(stock.symbol)} />)}
      </div>
    </section>
  );
}
