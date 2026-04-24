import { useTradingStore } from '@/stores/tradingStore';
import { TrendingUp, TrendingDown, ArrowUpRight, ArrowDownRight, FlaskConical } from 'lucide-react';
import { useIsMobile } from '@/hooks/use-mobile';
import AnimatedNumber from '@/components/AnimatedNumber';
import { useSipHoldingsLive } from '@/hooks/useSipLivePrices';

function formatINR(val: number) {
  return '₹' + val.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function formatCompact(val: number) {
  const abs = Math.abs(val);
  const sign = val < 0 ? '-' : '';
  if (abs >= 10000000) return `${sign}₹${(abs / 10000000).toFixed(2)}Cr`;
  if (abs >= 100000) return `${sign}₹${(abs / 100000).toFixed(2)}L`;
  if (abs >= 1000) return `${sign}₹${(abs / 1000).toFixed(1)}K`;
  return formatINR(val);
}

export default function PortfolioSummary() {
  const { balance, initialBalance, positions, trades } = useTradingStore();
  const isMobile = useIsMobile();
  const { totals: sipTotals } = useSipHoldingsLive();

  const unrealizedPnl = positions.reduce((sum, p) => sum + (p.currentPrice - p.entryPrice) * (p.instrumentType === 'option' ? (p.lotSize || p.option?.lotSize || 1) : 1) * p.quantity, 0);
  const realizedPnl = trades.reduce((sum, t) => sum + (t.pnl || 0), 0);
  // SIP holdings are also investments → include their live value & P&L in the overall portfolio.
  const totalPnl = unrealizedPnl + realizedPnl + sipTotals.pnl;
  const totalValue =
    balance +
    positions.reduce((sum, p) => sum + p.currentPrice * (p.instrumentType === 'option' ? (p.lotSize || p.option?.lotSize || 1) : 1) * p.quantity, 0) +
    sipTotals.currentValue;
  const returnPercent = ((totalValue - initialBalance) / initialBalance) * 100;

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-1.5 px-1">
        <FlaskConical className="w-3 h-3 text-warning/60" />
        <span className="text-[9px] text-warning/70 font-medium tracking-wide uppercase">Simulation · Virtual Money</span>
      </div>

      {/* Hero value */}
      <div className="px-1">
        <p className="text-[10px] text-muted-foreground/50 font-medium uppercase tracking-wider mb-0.5">Portfolio</p>
        <div className="flex items-baseline gap-2">
          <AnimatedNumber
            value={totalValue}
            format={formatCompact}
            className={`font-mono text-xl font-bold tracking-tight ${totalValue >= initialBalance ? 'text-foreground' : 'text-loss'}`}
          />
          <span className={`flex items-center gap-0.5 text-[11px] font-mono font-semibold ${returnPercent >= 0 ? 'text-gain' : 'text-loss'}`}>
            {returnPercent >= 0 ? <ArrowUpRight className="w-3 h-3" /> : <ArrowDownRight className="w-3 h-3" />}
            {returnPercent >= 0 ? '+' : ''}{returnPercent.toFixed(2)}%
          </span>
        </div>
      </div>

      {/* Metrics */}
      <div className="grid grid-cols-2 gap-2">
        <div className="glass-surface rounded-2xl p-3 space-y-0.5">
          <p className="text-[9px] text-muted-foreground/50 uppercase tracking-wider font-semibold">P&L</p>
          <AnimatedNumber
            value={totalPnl}
            format={v => `${v >= 0 ? '+' : ''}${formatCompact(Math.abs(v))}`}
            className={`font-mono text-sm font-bold ${totalPnl >= 0 ? 'text-gain' : 'text-loss'}`}
          />
        </div>
        <div className="glass-surface rounded-2xl p-3 space-y-0.5">
          <p className="text-[9px] text-muted-foreground/50 uppercase tracking-wider font-semibold">Total Trades</p>
          <p className="font-mono text-sm font-bold text-foreground/80">{trades.length}</p>
        </div>
      </div>
    </div>
  );
}
