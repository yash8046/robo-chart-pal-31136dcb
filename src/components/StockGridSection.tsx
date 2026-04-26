import { useState } from 'react';
import { ArrowRight } from 'lucide-react';
import StockLogo from '@/components/StockLogo';
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from '@/components/ui/drawer';

export interface StockGridItem {
  symbol: string;
  name: string;
  price: number;
  change: number;
  currency?: '₹' | '$';
}

interface StockGridSectionProps {
  title: string;
  subtitle?: string;
  stocks: StockGridItem[];
  onStockClick: (symbol: string) => void;
}

const formatPrice = (stock: StockGridItem) => {
  const locale = stock.currency === '$' ? 'en-US' : 'en-IN';
  return `${stock.currency || '₹'}${stock.price.toLocaleString(locale, { maximumFractionDigits: stock.currency === '$' ? 1 : 2 })}`;
};

function StockCard({ stock, onClick }: { stock: StockGridItem; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="min-h-[110px] rounded-3xl glass-surface p-4 text-left shadow-sm transition-all duration-200 hover:scale-[1.02] hover:shadow-md active:scale-[0.98]"
    >
      <div className="mb-2 flex items-start gap-2.5">
        <StockLogo symbol={stock.symbol} name={stock.name} size="sm" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[12px] font-bold text-foreground">{stock.symbol}</p>
          <p className="truncate text-[10px] font-medium text-muted-foreground">{stock.name}</p>
        </div>
      </div>
      <p className="truncate text-[16px] font-bold text-foreground">{formatPrice(stock)}</p>
      <p className={`mt-1 truncate text-[12px] font-semibold ${stock.change >= 0 ? 'text-gain' : 'text-loss'}`}>
        {stock.change >= 0 ? '+' : ''}{stock.change.toFixed(2)}%
      </p>
    </button>
  );
}

function ViewMoreCard({ stocks, onClick }: { stocks: StockGridItem[]; onClick: () => void }) {
  const preview = stocks.slice(0, 5);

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

export default function StockGridSection({ title, subtitle, stocks, onStockClick }: StockGridSectionProps) {
  const [open, setOpen] = useState(false);
  const previewStocks = stocks.slice(0, 3);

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
        <ViewMoreCard stocks={stocks} onClick={() => setOpen(true)} />
      </div>

      <Drawer open={open} onOpenChange={setOpen}>
        <DrawerContent className="max-h-[82dvh] glass-card-strong border-border/30">
          <DrawerHeader className="text-left">
            <DrawerTitle className="text-foreground">{title}</DrawerTitle>
            <DrawerDescription>{subtitle || 'All stocks in this section'}</DrawerDescription>
          </DrawerHeader>
          {open && (
            <div className="space-y-2 overflow-y-auto px-4 pb-6">
              {stocks.map((stock) => (
                <StockCard key={stock.symbol} stock={stock} onClick={() => onStockClick(stock.symbol)} />
              ))}
            </div>
          )}
        </DrawerContent>
      </Drawer>
    </section>
  );
}