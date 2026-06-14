import { useTradingStore } from '@/stores/tradingStore';
import { useCryptoStore } from '@/stores/cryptoStore';
import { calculateAvailableCash } from '@/lib/portfolioMath';
import { TrendingUp, TrendingDown, ArrowUpRight, ArrowDownRight, FlaskConical } from 'lucide-react';
import { useIsMobile } from '@/hooks/use-mobile';
import AnimatedNumber from '@/components/AnimatedNumber';
import { useSipHoldingsLive } from '@/hooks/useSipLivePrices';
import { usePositionPriceRefresh } from '@/hooks/usePositionPriceRefresh';
import { formatCompactINR as formatCompact, formatCashINR } from '@/lib/exchangeRate';
import { useActiveCurrency } from '@/hooks/useActiveCurrency';

export default function PortfolioSummary() {
  const { positions, balance, lockedBalance, initialBalance, trades } = useTradingStore();
  const { positions: cryptoPositions, trades: cryptoTrades } = useCryptoStore();
  const isMobile = useIsMobile();
  const { totals: sipTotals } = useSipHoldingsLive();
  usePositionPriceRefresh();
  useActiveCurrency();


  // Combined view — include stocks, crypto AND SIP holdings so "Holdings Value"
  // and "Invested" reflect the user's full simulated portfolio (region-agnostic).
  // Previously crypto was excluded from the visible totals, which made the
  // Invested card look smaller than the actual money put in (a large BTC entry
  // would be missing). All values are summed in INR and the formatter converts
  // to the user's active display currency (₹ for IN, $ for US).
  const stockInvested = positions.reduce((sum, p) => sum + p.entryPrice * p.quantity, 0);
  const stockCurrent = positions.reduce((sum, p) => sum + p.currentPrice * p.quantity, 0);
  const cryptoInvested = cryptoPositions.reduce((s, p) => s + p.entryPrice * p.quantity, 0);
  const cryptoCurrent = cryptoPositions.reduce((s, p) => s + p.currentPrice * p.quantity, 0);
  const sipInvested = sipTotals.invested;
  const sipCurrent = sipTotals.currentValue;
  const investedAmount = stockInvested + cryptoInvested + sipInvested;
  const totalValue = stockCurrent + cryptoCurrent + sipCurrent;
  const totalPnl = totalValue - investedAmount;
  const returnPercent = investedAmount > 0 ? (totalPnl / investedAmount) * 100 : 0;
  const allTrades = [...trades, ...cryptoTrades];
  const availableCash = calculateAvailableCash(initialBalance, balance, allTrades, investedAmount);
  


  return (
    <div className="space-y-2">
      <div className="flex items-center gap-1.5 px-1">
        <FlaskConical className="w-3 h-3 text-warning/60" />
        <span className="text-[9px] text-warning/70 font-medium tracking-wide uppercase">Simulation · Virtual Money</span>
      </div>

      {/* Hero value */}
      <div className="px-1">
        <p className="text-[10px] text-muted-foreground/50 font-medium uppercase tracking-wider mb-0.5">Holdings Value</p>
        <div className="flex items-baseline gap-2">
          <AnimatedNumber
            value={totalValue}
            format={formatCompact}
            className={`font-mono text-xl font-bold tracking-tight ${totalPnl >= 0 ? 'text-foreground' : 'text-loss'}`}
          />
          <span className={`flex items-center gap-0.5 text-[11px] font-mono font-semibold ${returnPercent >= 0 ? 'text-gain' : 'text-loss'}`}>
            {returnPercent >= 0 ? <ArrowUpRight className="w-3 h-3" /> : <ArrowDownRight className="w-3 h-3" />}
            {returnPercent >= 0 ? '+' : ''}{returnPercent.toFixed(2)}%
          </span>
        </div>
      </div>

      {/* Metrics — 2x2 grid */}
      <div className="grid grid-cols-2 gap-2">
        <div className="glass-surface rounded-2xl p-3 space-y-0.5">
          <p className="text-[9px] text-muted-foreground/50 uppercase tracking-wider font-semibold">P&L</p>
          <AnimatedNumber
            value={totalPnl}
            format={v => `${v >= 0 ? '+' : '-'}${formatCompact(Math.abs(v))}`}
            className={`font-mono text-sm font-bold ${totalPnl >= 0 ? 'text-gain' : 'text-loss'}`}
          />
        </div>
        <div className="glass-surface rounded-2xl p-3 space-y-0.5">
          <p className="text-[9px] text-muted-foreground/50 uppercase tracking-wider font-semibold leading-tight">Cash available</p>
          <AnimatedNumber
            value={availableCash}
            format={(v) => formatCashINR(v, { decimals: 0 })}
            className="font-mono text-sm font-bold text-foreground/80"
          />
        </div>
        <div className="glass-surface rounded-2xl p-3 space-y-0.5">
          <p className="text-[9px] text-muted-foreground/50 uppercase tracking-wider font-semibold">Locked</p>
          <AnimatedNumber
            value={lockedBalance}
            format={(v) => formatCashINR(v, { decimals: 0 })}
            className="font-mono text-sm font-bold text-warning/80"
          />
        </div>


      </div>
    </div>
  );
}
