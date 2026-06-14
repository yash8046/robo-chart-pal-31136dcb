import { TrendingUp, TrendingDown, Wallet } from 'lucide-react';
import type { BotPortfolioContext } from '@/lib/algoBotContext';
import { getCachedUsdToInrRate, VIRTUAL_USD_INR_RATE } from '@/lib/exchangeRate';

export default function PortfolioHealthCard({ ctx }: { ctx: BotPortfolioContext }) {
  const score = computeHealthScore(ctx);
  const isUp = ctx.totalPnl >= 0;
  // Region-aware formatter. INR values are stored internally; convert to USD
  // for Global/US accounts using live FX for market values and the fixed peg
  // (1 USD = 100 INR) for cash so the virtual balance stays stable.
  const isUSD = ctx.region === 'US';
  const fmt = (n: number, kind: 'market' | 'cash' = 'market') => {
    if (!isUSD) return `₹${Math.round(n).toLocaleString('en-IN')}`;
    const rate = kind === 'cash' ? VIRTUAL_USD_INR_RATE : getCachedUsdToInrRate();
    const usd = n / rate;
    const sign = usd < 0 ? '-' : '';
    return `${sign}$${Math.round(Math.abs(usd)).toLocaleString('en-US')}`;
  };

  return (
    <div className="rounded-xl border border-border/60 bg-card/60 backdrop-blur p-3 space-y-3">
      <div className="flex items-center justify-between">
        <div className="text-xs uppercase tracking-wide text-muted-foreground">Portfolio Health</div>
        <div className="text-xs text-muted-foreground">AI Insight</div>
      </div>

      <div className="flex items-end gap-3">
        <div className="text-3xl font-semibold text-foreground">{score}</div>
        <div className="text-xs text-muted-foreground pb-1">/ 100</div>
        <div className="ml-auto text-xs">
          <span className={isUp ? 'text-emerald-500' : 'text-rose-500'}>
            {isUp ? <TrendingUp className="inline w-3 h-3 mr-0.5" /> : <TrendingDown className="inline w-3 h-3 mr-0.5" />}
            {ctx.totalPnlPct.toFixed(2)}%
          </span>
        </div>
      </div>

      <div className="h-1.5 rounded-full bg-muted overflow-hidden">
        <div
          className="h-full rounded-full transition-all"
          style={{
            width: `${score}%`,
            background: score >= 70
              ? 'linear-gradient(90deg, hsl(var(--primary)), #10b981)'
              : score >= 40
              ? 'linear-gradient(90deg, #f59e0b, hsl(var(--primary)))'
              : 'linear-gradient(90deg, #ef4444, #f59e0b)',
          }}
        />
      </div>

      <div className="grid grid-cols-2 gap-2 text-[11px]">
        <Stat label="Equity" value={fmt(ctx.equity)} />
        <Stat label="Cash" value={fmt(ctx.cash, 'cash')} icon={<Wallet className="w-3 h-3" />} />
        <Stat label="P&L" value={`${isUp ? '+' : ''}${fmt(ctx.totalPnl)}`} tone={isUp ? 'pos' : 'neg'} />
        <Stat label="Positions" value={`${ctx.positionCount}${ctx.sipCount ? ` (incl. ${ctx.sipCount} SIP)` : ''}`} />
        <Stat label="Top Holding" value={`${ctx.topHoldingPct.toFixed(0)}%`} />
        <Stat label="Region" value={ctx.region} />
        {ctx.sipCount > 0 && (
          <Stat label="SIP Value" value={fmt(ctx.sipCurrentValue)} />
        )}
      </div>
    </div>
  );
}

function Stat({ label, value, icon, tone }: { label: string; value: string; icon?: React.ReactNode; tone?: 'pos' | 'neg' }) {
  return (
    <div className="rounded-md bg-muted/40 px-2 py-1.5">
      <div className="text-[10px] text-muted-foreground flex items-center gap-1">{icon}{label}</div>
      <div className={`font-medium ${tone === 'pos' ? 'text-emerald-500' : tone === 'neg' ? 'text-rose-500' : 'text-foreground'}`}>{value}</div>
    </div>
  );
}

function computeHealthScore(ctx: BotPortfolioContext): number {
  let score = 70;
  if (ctx.totalPnlPct > 5) score += 10;
  else if (ctx.totalPnlPct < -10) score -= 20;
  else if (ctx.totalPnlPct < 0) score -= 8;
  if (ctx.topHoldingPct > 40) score -= 15;
  else if (ctx.topHoldingPct > 25) score -= 7;
  if (ctx.positionCount === 0) score -= 30;
  else if (ctx.positionCount >= 5) score += 8;
  if (ctx.equity > 0 && ctx.cash / ctx.equity < 0.05) score -= 8;
  return Math.max(0, Math.min(100, Math.round(score)));
}
