import { useTradingStore } from '@/stores/tradingStore';
import { useShallow } from 'zustand/react/shallow';
import { calculateAvailableCash } from '@/lib/portfolioMath';
import { TrendingUp, TrendingDown, ArrowUpRight, ArrowDownRight, FlaskConical } from 'lucide-react';
import { useIsMobile } from '@/hooks/use-mobile';
import AnimatedNumber from '@/components/AnimatedNumber';
import { useSipHoldingsLive } from '@/hooks/useSipLivePrices';
import { usePositionPriceRefresh } from '@/hooks/usePositionPriceRefresh';
import { formatCompactINR as formatCompact, formatCashINR } from '@/lib/exchangeRate';
import { useActiveCurrency } from '@/hooks/useActiveCurrency';

export default function PortfolioSummary() {
  const { positions, balance, lockedBalance, initialBalance, trades } = useTradingStore(useShallow((s) => ({ positions: s.positions, balance: s.balance, lockedBalance: s.lockedBalance, initialBalance: s.initialBalance, trades: s.trades })));
  const isMobile = useIsMobile();
  // STOCKS-ONLY summary (this component is only mounted on the Stocks tab in
  // Index.tsx — see https://lov.dev for the holdings bug context).
  //
  // BUG (was): also subscribed to useCryptoStore.positions and summed them
  // into investedAmount / totalValue. cryptoStore.positions starts empty
  // and is only populated when Portfolio.tsx runs loadCryptoDB(). That
  // turned this into a "depends-on-prior-navigation" view — open Stocks
  // directly → stock-only totals; visit Portfolio once → crypto baked into
  // the Stocks-tab summary forever after, because the Zustand module
  // singleton stays populated until reload.
  //
  // Fix: read ONLY useTradingStore and aggregate only stock SIP holdings
  // from useSipHoldingsLive. Crypto totals live on the Crypto tab and on
  // /portfolio where they belong.
  const { holdings: sipHoldings } = useSipHoldingsLive();
  usePositionPriceRefresh({ stocks: true, crypto: false });
  useActiveCurrency();

  const stockInvested = positions.reduce((sum, p) => sum + p.entryPrice * p.quantity, 0);
  const stockCurrent = positions.reduce((sum, p) => sum + p.currentPrice * p.quantity, 0);
  const stockSipHoldings = sipHoldings.filter((h) => h.asset_type === 'stock');
  const sipInvested = stockSipHoldings.reduce((s, h) => s + (h.total_invested || 0), 0);
  const sipCurrent = stockSipHoldings.reduce((s, h) => s + (h.currentValue || 0), 0);
  const investedAmount = stockInvested + sipInvested;
  const totalValue = stockCurrent + sipCurrent;
  const totalPnl = totalValue - investedAmount;
  const returnPercent = investedAmount > 0 ? (totalPnl / investedAmount) * 100 : 0;
  const availableCash = calculateAvailableCash(initialBalance, balance, trades, investedAmount);

  // ZeroStake-style Day's P&L — realized P&L from trades that completed today
  // (sells with a pnl) + unrealized change on currently open positions, taken
  // as (current - entry) * qty for intraday-opened positions, else 0 (we don't
  // store a prev-day close snapshot client-side). The unrealized term naturally
  // zero-clamps at IST midnight once positions carry forward.
  const istMidnightMs = (() => {
    const now = new Date();
    const utc = now.getTime();
    const istMs = utc + 5.5 * 3600 * 1000;
    const d = new Date(istMs);
    d.setUTCHours(0, 0, 0, 0);
    return d.getTime() - 5.5 * 3600 * 1000;
  })();
  const dayRealised = trades.reduce((acc, t) => {
    if (!t.timestamp || t.timestamp < istMidnightMs) return acc;
    return acc + (t.pnl ?? 0);
  }, 0);
  const dayUnrealised = positions.reduce((acc, p) => {
    const openedToday = typeof (p as unknown as { openedAt?: number }).openedAt === 'number'
      ? (p as unknown as { openedAt: number }).openedAt >= istMidnightMs
      : false;
    if (!openedToday) return acc;
    return acc + (p.currentPrice - p.entryPrice) * p.quantity;
  }, 0);
  const dayPnl = dayRealised + dayUnrealised;


  


  return (
    <div className="space-y-2">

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
        <div className="glass-surface rounded-2xl p-3 space-y-0.5">
          <p className="text-[9px] text-muted-foreground/50 uppercase tracking-wider font-semibold">Day's P&L</p>
          <AnimatedNumber
            value={dayPnl}
            format={v => `${v >= 0 ? '+' : '-'}${formatCompact(Math.abs(v))}`}
            className={`font-mono text-sm font-bold ${dayPnl >= 0 ? 'text-gain' : 'text-loss'}`}
          />
        </div>
      </div>
    </div>
  );
}
