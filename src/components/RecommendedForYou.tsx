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
      className="aspect-square min-h-[88px] rounded-xl bg-card p-2 text-center transition-transform duration-100 active:scale-95"
    >
      <div className="mx-auto mb-1 flex justify-center">
        <StockLogo symbol={stock.symbol} name={stock.name} size="sm" />
      </div>
      <p className="truncate text-[11px] font-semibold text-foreground">{stock.symbol}</p>
      <p className="truncate text-[10px] font-semibold text-foreground">{formatPrice(stock.price)}</p>
      <p className={`truncate text-[10px] font-medium ${stock.changePercent >= 0 ? 'text-gain' : 'text-loss'}`}>
        {stock.changePercent >= 0 ? '+' : ''}{stock.changePercent.toFixed(2)}%
      </p>
    </button>
  );
}

export default function RecommendedForYou() {
  const navigate = useNavigate();
  const { recommendations } = usePersonalization();

  if (recommendations.length === 0) return null;

  return (
    <section className="space-y-2">
      <div className="px-1">
        <h2 className="text-[13px] font-medium text-foreground">Recommended for You</h2>
      </div>
      <div className="grid grid-cols-4 gap-2 sm:grid-cols-5 md:grid-cols-6">
        {recommendations.slice(0, 16).map((stock) => (
          <RecommendationCard key={stock.symbol} stock={stock} onClick={() => navigate(`/stock/${stock.symbol}`)} />
        ))}
      </div>
    </section>
  );
}
