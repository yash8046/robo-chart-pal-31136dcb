import { useNavigate } from 'react-router-dom';
import StockLogo from '@/components/StockLogo';
import { usePersonalization } from '@/hooks/usePersonalization';
import { type RecentlyViewedStock } from '@/lib/recentlyViewedStocks';

const formatPrice = (price: number) => price > 0 ? `₹${price.toLocaleString('en-IN', { maximumFractionDigits: 2 })}` : '—';

export function StockRowItem({ stock, onClick }: { stock: RecentlyViewedStock; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-w-max snap-start items-center gap-2 rounded-full bg-card px-3 py-2 text-left shadow-sm transition-transform duration-200 active:scale-[0.98]"
    >
      <StockLogo symbol={stock.symbol} name={stock.name} size="sm" />
      <span className="text-[12px] font-semibold text-foreground">{stock.symbol}</span>
      <span className="text-[12px] font-semibold text-foreground">{formatPrice(stock.price)}</span>
      <span className={`text-[12px] font-medium ${stock.changePercent >= 0 ? 'text-gain' : 'text-loss'}`}>
        {stock.changePercent >= 0 ? '+' : ''}{stock.changePercent.toFixed(2)}%
      </span>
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
      <div className="-mx-4 flex snap-x gap-2 overflow-x-auto px-4 pb-1 scrollbar-none [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {visibleItems.map((stock) => <StockRowItem key={stock.symbol} stock={stock} onClick={() => openStock(stock.symbol)} />)}
      </div>
    </section>
  );
}
