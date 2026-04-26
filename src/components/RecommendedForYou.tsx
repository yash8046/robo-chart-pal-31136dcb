import { Sparkles } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import StockLogo from '@/components/StockLogo';
import { usePersonalization } from '@/hooks/usePersonalization';
import { type RecommendationStock } from '@/lib/recentlyViewedStocks';

const formatPrice = (price: number) => `₹${price.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

function RecommendationCard({ stock, onClick }: { stock: RecommendationStock; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="min-w-[156px] rounded-2xl glass-surface p-3 text-left transition-all duration-200 hover:bg-accent/60 active:scale-[0.98]"
    >
      <div className="mb-3 flex items-center gap-2">
        <StockLogo symbol={stock.symbol} name={stock.name} size="sm" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs font-semibold text-foreground">{stock.symbol}</p>
          <p className="truncate text-[10px] text-muted-foreground">{stock.sector}</p>
        </div>
      </div>
      <div className="flex items-end justify-between gap-2">
        <p className="text-[12px] font-semibold text-foreground">{formatPrice(stock.price)}</p>
        <p className={`text-[11px] font-semibold ${stock.changePercent >= 0 ? 'text-gain' : 'text-loss'}`}>
          {stock.changePercent >= 0 ? '+' : ''}{stock.changePercent.toFixed(2)}%
        </p>
      </div>
      <div className="mt-3 rounded-full bg-primary/10 px-2 py-1">
        <p className="truncate text-[10px] font-medium text-primary">{stock.reason}</p>
      </div>
    </button>
  );
}

export default function RecommendedForYou() {
  const navigate = useNavigate();
  const { recommendations } = usePersonalization();

  if (recommendations.length === 0) return null;

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between px-1">
        <div className="flex items-center gap-1.5">
          <Sparkles className="h-3.5 w-3.5 text-primary" />
          <h2 className="text-[13px] font-semibold text-foreground">Recommended for You</h2>
        </div>
        <span className="text-[10px] font-medium text-muted-foreground">Based on your activity</span>
      </div>
      <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-thin">
        {recommendations.map((stock) => (
          <RecommendationCard key={stock.symbol} stock={stock} onClick={() => navigate(`/stock/${stock.symbol}`)} />
        ))}
      </div>
    </section>
  );
}
