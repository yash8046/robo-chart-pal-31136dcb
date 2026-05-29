import { useTradingStore } from '@/stores/tradingStore';
import { TrendingUp, TrendingDown } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { formatMoneyINR } from '@/lib/exchangeRate';
import { useActiveCurrency } from '@/hooks/useActiveCurrency';

export default function TopPerformers() {
  const { watchlist, setSelectedSymbol } = useTradingStore();
  const navigate = useNavigate();

  const withPrices = watchlist.filter(w => w.price > 0);
  if (withPrices.length === 0) return null;

  const sorted = [...withPrices].sort((a, b) => b.changePercent - a.changePercent);
  const gainers = sorted.filter(s => s.changePercent > 0).slice(0, 5);
  const losers = [...sorted].reverse().filter(s => s.changePercent < 0).slice(0, 5);

  if (gainers.length === 0 && losers.length === 0) return null;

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
          <div className="flex gap-2 overflow-x-auto scrollbar-thin pb-1">
            {gainers.map(s => (
              <button
                key={s.symbol}
                onClick={() => navigate(`/stock/${s.symbol}`)}
                className="flex-shrink-0 bg-gain/5 hover:bg-gain/8 rounded-2xl px-3.5 py-2.5 min-w-[105px] text-left active:scale-95 transition-all duration-150"
              >
                <div className="font-mono text-[11px] font-bold text-foreground/90 truncate">{s.symbol}</div>
                <div className="font-mono text-[13px] font-bold text-foreground mt-0.5">₹{s.price.toLocaleString('en-IN', { maximumFractionDigits: 1 })}</div>
                <div className="font-mono text-[11px] font-semibold text-gain mt-0.5">+{s.changePercent.toFixed(2)}%</div>
              </button>
            ))}
          </div>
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
          <div className="flex gap-2 overflow-x-auto scrollbar-thin pb-1">
            {losers.map(s => (
              <button
                key={s.symbol}
                onClick={() => navigate(`/stock/${s.symbol}`)}
                className="flex-shrink-0 bg-loss/5 hover:bg-loss/8 rounded-2xl px-3.5 py-2.5 min-w-[105px] text-left active:scale-95 transition-all duration-150"
              >
                <div className="font-mono text-[11px] font-bold text-foreground/90 truncate">{s.symbol}</div>
                <div className="font-mono text-[13px] font-bold text-foreground mt-0.5">₹{s.price.toLocaleString('en-IN', { maximumFractionDigits: 1 })}</div>
                <div className="font-mono text-[11px] font-semibold text-loss mt-0.5">{s.changePercent.toFixed(2)}%</div>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}