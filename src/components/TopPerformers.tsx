import { useTradingStore } from '@/stores/tradingStore';
import { TrendingUp, TrendingDown } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useActiveCurrency } from '@/hooks/useActiveCurrency';
import { StockCard, type StockGridItem } from '@/components/StockGridSection';

export default function TopPerformers() {
  const { watchlist } = useTradingStore();
  const navigate = useNavigate();
  useActiveCurrency();

  const withPrices = watchlist.filter(w => w.price > 0);
  if (withPrices.length === 0) return null;

  const sorted = [...withPrices].sort((a, b) => b.changePercent - a.changePercent);
  const gainers = sorted.filter(s => s.changePercent > 0).slice(0, 5);
  const losers = [...sorted].reverse().filter(s => s.changePercent < 0).slice(0, 5);

  if (gainers.length === 0 && losers.length === 0) return null;

  const toItem = (s: typeof withPrices[number]): StockGridItem => ({
    symbol: s.symbol,
    name: s.name,
    price: s.price,
    change: s.changePercent,
    currency: s.type === 'crypto' ? '$' : '₹',
  });

  const Row = ({ items }: { items: typeof withPrices }) => (
    <div className="flex gap-3 overflow-x-auto scrollbar-thin pb-1 -mx-1 px-1">
      {items.map(s => (
        <div key={s.symbol} className="w-[46%] flex-shrink-0">
          <StockCard stock={toItem(s)} onClick={() => navigate(`/stock/${s.symbol}`)} />
        </div>
      ))}
    </div>
  );

  return (
    <div className="space-y-3">
      {gainers.length > 0 && (
        <div>
          <div className="flex items-center justify-between px-1 mb-2">
            <div className="flex items-center gap-1.5">
              <TrendingUp className="w-3.5 h-3.5 text-gain/70" />
              <span className="text-[12px] font-semibold text-foreground/80">Watchlist Gainers</span>
            </div>
            <span className="text-[9px] text-muted-foreground/40 font-mono">Your Picks</span>
          </div>
          <Row items={gainers} />
        </div>
      )}
      {losers.length > 0 && (
        <div>
          <div className="flex items-center justify-between px-1 mb-2">
            <div className="flex items-center gap-1.5">
              <TrendingDown className="w-3.5 h-3.5 text-loss/70" />
              <span className="text-[12px] font-semibold text-foreground/80">Watchlist Losers</span>
            </div>
            <span className="text-[9px] text-muted-foreground/40 font-mono">Your Picks</span>
          </div>
          <Row items={losers} />
        </div>
      )}
    </div>
  );
}
