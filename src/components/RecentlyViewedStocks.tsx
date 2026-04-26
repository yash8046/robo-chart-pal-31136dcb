import { useEffect, useState } from 'react';
import { ChevronRight, Clock } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import StockLogo from '@/components/StockLogo';
import { getRecentlyViewedStocks, type RecentlyViewedStock } from '@/lib/recentlyViewedStocks';
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from '@/components/ui/drawer';

export function RecentlyViewedItem({ stock, onClick }: { stock: RecentlyViewedStock; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="min-w-[82px] rounded-2xl glass-surface px-3 py-3 text-center transition-all duration-200 active:scale-[0.98] hover:bg-accent/60"
    >
      <div className="mx-auto mb-2 flex justify-center">
        <StockLogo symbol={stock.symbol} name={stock.name} size="md" />
      </div>
      <p className="truncate text-[11px] font-bold text-foreground">{stock.symbol}</p>
      <p className={`mt-1 font-mono text-[11px] font-bold ${stock.changePercent >= 0 ? 'text-gain' : 'text-loss'}`}>
        {stock.changePercent >= 0 ? '+' : ''}{stock.changePercent.toFixed(2)}%
      </p>
    </button>
  );
}

export default function RecentlyViewedStocks() {
  const navigate = useNavigate();
  const [items, setItems] = useState<RecentlyViewedStock[]>(() => getRecentlyViewedStocks());
  const [drawerOpen, setDrawerOpen] = useState(false);

  useEffect(() => {
    const refresh = () => setItems(getRecentlyViewedStocks());
    window.addEventListener('recently-viewed-stocks-updated', refresh);
    window.addEventListener('storage', refresh);
    return () => {
      window.removeEventListener('recently-viewed-stocks-updated', refresh);
      window.removeEventListener('storage', refresh);
    };
  }, []);

  if (items.length === 0) return null;

  const openStock = (symbol: string) => navigate(`/stock/${symbol}`);
  const visibleItems = items.slice(0, 5);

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
        <button
          type="button"
          onClick={() => setDrawerOpen(true)}
          className="min-w-[82px] rounded-2xl glass-surface px-3 py-3 text-center transition-all duration-200 active:scale-[0.98] hover:bg-accent/60"
        >
          <div className="mx-auto mb-2 flex h-10 w-10 items-center justify-center rounded-full bg-primary/10 text-primary">
            <ChevronRight className="h-5 w-5" />
          </div>
          <p className="text-[11px] font-bold text-foreground">View More</p>
        </button>
      </div>

      <Drawer open={drawerOpen} onOpenChange={setDrawerOpen}>
        <DrawerContent className="max-h-[82dvh] glass-card-strong border-border/30">
          <DrawerHeader className="text-left">
            <DrawerTitle className="text-foreground">Recently Viewed</DrawerTitle>
            <DrawerDescription>Last opened stocks on this device.</DrawerDescription>
          </DrawerHeader>
          <div className="px-4 pb-6 space-y-2 overflow-y-auto">
            {items.map((stock) => (
              <button
                key={stock.symbol}
                type="button"
                onClick={() => openStock(stock.symbol)}
                className="w-full flex items-center gap-3 rounded-2xl glass-surface p-3 text-left transition-all duration-200 hover:bg-accent/60 active:scale-[0.99]"
              >
                <StockLogo symbol={stock.symbol} name={stock.name} size="md" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-bold text-foreground">{stock.symbol}</p>
                  <p className="truncate text-[11px] text-muted-foreground">{stock.name}</p>
                </div>
                <p className={`font-mono text-xs font-bold ${stock.changePercent >= 0 ? 'text-gain' : 'text-loss'}`}>
                  {stock.changePercent >= 0 ? '+' : ''}{stock.changePercent.toFixed(2)}%
                </p>
              </button>
            ))}
          </div>
        </DrawerContent>
      </Drawer>
    </section>
  );
}
