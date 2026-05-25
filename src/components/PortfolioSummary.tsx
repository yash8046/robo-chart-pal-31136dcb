import { useTradingStore } from '@/stores/tradingStore';
import { useCryptoStore } from '@/stores/cryptoStore';
import { calculateAvailableCash } from '@/lib/portfolioMath';
import { TrendingUp, TrendingDown, ArrowUpRight, ArrowDownRight, FlaskConical } from 'lucide-react';
import { useIsMobile } from '@/hooks/use-mobile';
import AnimatedNumber from '@/components/AnimatedNumber';
import { useSipHoldingsLive } from '@/hooks/useSipLivePrices';
import { usePositionPriceRefresh } from '@/hooks/usePositionPriceRefresh';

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
  const { positions, balance, lockedBalance, initialBalance, trades } = useTradingStore();
  const { positions: cryptoPositions, trades: cryptoTrades } = useCryptoStore();
  const isMobile = useIsMobile();
  const { totals: sipTotals } = useSipHoldingsLive();
  usePositionPriceRefresh();

  // Stock holdings page shows only stock values (combined values are on Portfolio page)
  const stockInvested = positions.reduce((sum, p) => sum + p.entryPrice * p.quantity, 0);
  const stockCurrent = positions.reduce((sum, p) => sum + p.currentPrice * p.quantity, 0);
  const stockSipInvested = sipTotals.invested;
  const stockSipCurrent = sipTotals.currentValue;
  const investedAmount = stockInvested + stockSipInvested;
  const totalValue = stockCurrent + stockSipCurrent;
  const totalPnl = totalValue - investedAmount;
  const returnPercent = investedAmount > 0 ? (totalPnl / investedAmount) * 100 : 0;
  // Cash calculation still needs total invested (stocks + crypto) for accuracy
  const cryptoInvested = cryptoPositions.reduce((s, p) => s + p.entryPrice * p.quantity, 0);
  const totalInvestedAll = investedAmount + cryptoInvested;
  const allTrades = [...trades, ...cryptoTrades];
  const availableCash = calculateAvailableCash(initialBalance, balance, allTrades, totalInvestedAll);
  // SIP charges are already included in allTrades (mode='sip' rows include charges
  // from paper_trades or sip_transactions.metadata), so no extra sipTotals.charges add.
  const totalChargesPaid = allTrades.reduce((s, t: any) => s + (Number(t.charges) || 0), 0);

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
            format={formatCompact}
            className="font-mono text-sm font-bold text-foreground/80"
          />
        </div>
        <div className="glass-surface rounded-2xl p-3 space-y-0.5">
          <p className="text-[9px] text-muted-foreground/50 uppercase tracking-wider font-semibold">Locked</p>
          <AnimatedNumber
            value={lockedBalance}
            format={formatCompact}
            className="font-mono text-sm font-bold text-warning/80"
          />
        </div>
        <div className="glass-surface rounded-2xl p-3 space-y-0.5">
          <p className="text-[9px] text-muted-foreground/50 uppercase tracking-wider font-semibold leading-tight">Charges paid</p>
          <AnimatedNumber
            value={totalChargesPaid}
            format={formatCompact}
            className="font-mono text-sm font-bold text-muted-foreground"
          />
        </div>
      </div>
    </div>
  );
}
