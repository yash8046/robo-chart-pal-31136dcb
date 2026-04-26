import { ChevronRight, Clock } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import StockLogo from '@/components/StockLogo';
import { usePersonalization } from '@/hooks/usePersonalization';
import { type RecentlyViewedStock } from '@/lib/recentlyViewedStocks';
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from '@/components/ui/drawer';
import { useState } from 'react';

const formatPrice = (price: number) => price > 0 ? `₹${price.toLocaleString('en-IN', { maximumFractionDigits: 2 })}` : '—';

export function RecentlyViewedItem({ stock, onClick }: { stock: RecentlyViewedStock; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="min-w-[118px] rounded-2xl glass-surface px-3 py-3 text-left transition-all duration-200 active:scale-[0.98] hover:bg-accent/60"
    >
      <div className="mb-2 flex items-center gap-2">
        <StockLogo symbol={stock.symbol} name={stock.name} size="sm" />
        <div className="min-w-0">
          <p className="truncate text-xs font-semibold text-foreground">{stock.symbol}</p>
          <p className="truncate text-[10px] text-muted-foreground">{stock.sector}</p>
        </div>
      </div>
      <p className="text-[11px] font-medium text-foreground">{formatPrice(stock.price)}</p>
      <div className="mt-1 flex items-center justify-between gap-2">
        <p className={`text-[11px] font-semibold ${stock.changePercent >= 0 ? 'text-gain' : 'text-loss'}`}>
          {stock.changePercent >= 0 ? '+' : ''}{stock.changePercent.toFixed(2)}%
        </p>
        <span className="text-[10px] font-medium text-muted-foreground">×{stock.viewCount}</span>
      </div>
    </button>
  );
}

export default function RecentlyViewedStocks() {
  const navigate = useNavigate();
  const { recentlyViewed } = usePersonalization();
  const [drawerOpen, setDrawerOpen] = useState(false);

  if (recentlyViewed.length === 0) return null;

  const openStock = (symbol: string) => navigate(`/stock/${symbol}`);
  const visibleItems = recentlyViewed.slice(0, 5);

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between px-1">
        <div className="flex items-center gap-1.5">
          <Clock className="h-3.5 w-3.5 text-primary" />
          <h2 className="text-[13px] font-semibold text-foreground">Recently Viewed</h2>
        </div>
      </div>
      <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-thin">
        {visibleItems.map((stock) => <RecentlyViewedItem key={stock.symbol} stock={stock} onClick={() => openStock(stock.symbol)} />)}
        {recentlyViewed.length > 5 && (
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className="min-w-[92px] rounded-2xl glass-surface px-3 py-3 text-center transition-all duration-200 active:scale-[0.98] hover:bg-accent/60"
          >
            <div className="mx-auto mb-2 flex h-10 w-10 items-center justify-center rounded-full bg-primary/10 text-primary">
              <ChevronRight className="h-5 w-5" />
            </div>
            <p className="text-[11px] font-semibold text-foreground">View More</p>
          </button>
        )}
      </div>

      <Drawer open={drawerOpen} onOpenChange={setDrawerOpen}>
        <DrawerContent className="max-h-[82dvh] glass-card-strong border-border/30">
          <DrawerHeader className="text-left">
            <DrawerTitle className="text-foreground">Recently Viewed</DrawerTitle>
            <DrawerDescription>Ranked by recency, activity, and movement.</DrawerDescription>
          </DrawerHeader>
          <div className="px-4 pb-6 space-y-2 overflow-y-auto">
            {recentlyViewed.map((stock) => (
              <button
                key={stock.symbol}
                type="button"
                onClick={() => openStock(stock.symbol)}
                className="w-full flex items-center gap-3 rounded-2xl glass-surface p-3 text-left transition-all duration-200 hover:bg-accent/60 active:scale-[0.99]"
              >
                <StockLogo symbol={stock.symbol} name={stock.name} size="md" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-foreground">{stock.symbol}</p>
                  <p className="truncate text-[11px] text-muted-foreground">{stock.name} · {stock.sector}</p>
                </div>
                <div className="text-right">
                  <p className="text-xs font-semibold text-foreground">{formatPrice(stock.price)}</p>
                  <p className={`text-xs font-semibold ${stock.changePercent >= 0 ? 'text-gain' : 'text-loss'}`}>
                    {stock.changePercent >= 0 ? '+' : ''}{stock.changePercent.toFixed(2)}%
                  </p>
                </div>
              </button>
            ))}
          </div>
        </DrawerContent>
      </Drawer>
    </section>
  );
}
