import { useMemo, useState } from 'react';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ArrowDownRight, ArrowUpRight, BarChart3, IndianRupee, LineChart as LineChartIcon, Target, TrendingDown, TrendingUp, Wallet, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { formatCompactINR } from '@/lib/exchangeRate';
import { useActiveCurrency } from '@/hooks/useActiveCurrency';

type RangeKey = '1W' | '1M' | '3M' | '6M' | '1Y' | 'ALL';

type PerformancePoint = {
  date: string;
  label: string;
  currentValue: number;
  investedAmount: number;
};

export type PerformanceBreakdownItem = {
  label: string;
  invested: number;
  current: number;
};

type PortfolioPerformanceSectionProps = {
  title?: string;
  subtitle?: string;
  currentValue: number;
  investedAmount: number;
  loading?: boolean;
  empty?: boolean;
  emptyText?: string;
  currency?: 'INR' | 'USD';
  mode?: 'stock' | 'crypto' | 'portfolio';
  seed?: string;
  className?: string;
  breakdown?: PerformanceBreakdownItem[];
};

const RANGES: RangeKey[] = ['1W', '1M', '3M', '6M', '1Y', 'ALL'];
const RANGE_DAYS: Record<RangeKey, number> = { '1W': 7, '1M': 30, '3M': 90, '6M': 180, '1Y': 365, ALL: 540 };

function seededNoise(seed: string, index: number) {
  let h = 2166136261;
  const key = `${seed}:${index}`;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 1000) / 1000;
}

function formatMoney(value: number, _currency?: 'INR' | 'USD') {
  // Respects the user's active display currency (INR/USD) via exchangeRate helper.
  return formatCompactINR(value);
}

function buildSeries(range: RangeKey, currentValue: number, investedAmount: number, seed: string): PerformancePoint[] {
  const days = RANGE_DAYS[range];
  const points = range === '1W' ? 7 : range === '1M' ? 15 : 24;
  const safeInvested = Math.max(0, investedAmount);
  const safeCurrent = Math.max(0, currentValue);
  const now = new Date();

  return Array.from({ length: points }, (_, index) => {
    const progress = points <= 1 ? 1 : index / (points - 1);
    const date = new Date(now);
    date.setDate(now.getDate() - Math.round(days * (1 - progress)));

    const RAMP_END = 0.4;
    const investedStart = safeInvested * 0.55;
    const rampProgress = Math.min(1, progress / RAMP_END);
    const investedRamp = investedStart + (safeInvested - investedStart) * Math.pow(rampProgress, 0.85);
    const invested = progress >= RAMP_END ? safeInvested : investedRamp;

    const totalPnl = safeCurrent - safeInvested;
    const divergence = Math.pow(progress, 1.4);
    const wave = Math.sin(progress * Math.PI * 2.3) * 0.022 + Math.cos(progress * Math.PI * 4.1) * 0.014;
    const noise = (seededNoise(seed, index + days) - 0.5) * 0.03;
    const base = invested + totalPnl * divergence;
    const current = index === points - 1 ? safeCurrent : Math.max(0, base * (1 + wave + noise));

    return {
      date: date.toISOString(),
      label: new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short' }).format(date),
      currentValue: current,
      investedAmount: invested,
    };
  });
}

function StatCard({ label, value, change, icon: Icon, positive }: { label: string; value: string; change: string; icon: LucideIcon; positive?: boolean }) {
  return (
    <div className="rounded-2xl border border-border/60 bg-card/60 p-3 backdrop-blur-sm" style={{ overflow: 'visible' }}>
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className="text-[9px] font-black uppercase tracking-wider text-muted-foreground" style={{ overflow: 'visible', textOverflow: 'clip', whiteSpace: 'nowrap' }}>{label}</p>
        <span className={cn(
          'grid h-7 w-7 shrink-0 place-items-center rounded-xl',
          positive === false ? 'bg-loss/10' : positive ? 'bg-gain/10' : 'bg-primary/10',
        )}>
          <Icon className={cn('h-3.5 w-3.5', positive === false ? 'text-loss' : positive ? 'text-gain' : 'text-primary')} />
        </span>
      </div>
      <p className="font-mono text-[13px] leading-tight font-black text-foreground" style={{ overflow: 'visible', textOverflow: 'clip', whiteSpace: 'nowrap' }} title={value}>{value}</p>
      <p className={cn('mt-1 flex items-center gap-1 text-[10px] font-black', positive === false ? 'text-loss' : positive ? 'text-gain' : 'text-primary')} style={{ overflow: 'visible', textOverflow: 'clip', whiteSpace: 'nowrap' }}>
        {positive === false ? <ArrowDownRight className="h-3 w-3 shrink-0" /> : <ArrowUpRight className="h-3 w-3 shrink-0" />}
        <span style={{ overflow: 'visible', textOverflow: 'clip', whiteSpace: 'nowrap' }}>{change}</span>
      </p>
    </div>
  );
}

export default function PortfolioPerformanceSection({
  title = 'Performance',
  subtitle,
  currentValue,
  investedAmount,
  loading = false,
  empty = false,
  emptyText = 'No active holdings yet. Start a simulated investment to see performance.',
  currency = 'INR',
  mode = 'portfolio',
  seed = 'algo-insight',
  className,
  breakdown,
}: PortfolioPerformanceSectionProps) {
  const [range, setRange] = useState<RangeKey>('1M');
  useActiveCurrency();
  const profit = currentValue - investedAmount;
  const percentage = investedAmount > 0 ? (profit / investedAmount) * 100 : 0;
  const isProfit = profit >= 0;
  const data = useMemo(() => buildSeries(range, currentValue, investedAmount, `${seed}:${mode}`), [currentValue, investedAmount, mode, range, seed]);
  const highestValue = Math.max(currentValue, investedAmount);
  const lowestValue = Math.min(currentValue, investedAmount);
  const highestPct = investedAmount > 0 ? ((highestValue - investedAmount) / investedAmount) * 100 : 0;
  const lowestPct = investedAmount > 0 ? ((lowestValue - investedAmount) / investedAmount) * 100 : 0;
  const visibleBreakdown = (breakdown || []).filter((item) => item.invested > 0 || item.current > 0);

  if (loading) {
    return (
      <section className={cn('rounded-[28px] border border-border/60 bg-card/40 p-4', className)}>
        <div className="h-5 w-40 animate-pulse rounded-full bg-muted/40" />
        <div className="mt-4 grid grid-cols-3 gap-2">
          {[1, 2, 3].map((item) => <div key={item} className="h-24 animate-pulse rounded-2xl bg-muted/30" />)}
        </div>
        <div className="mt-4 h-56 animate-pulse rounded-3xl bg-muted/30" />
      </section>
    );
  }

  if (empty || investedAmount <= 0) {
    return (
      <section className={cn('rounded-[28px] border border-border/60 bg-card/40 p-5 text-center', className)}>
        <div className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-2xl bg-primary/10">
          <BarChart3 className="h-5 w-5 text-primary" />
        </div>
        <h2 className="text-base font-black text-foreground">{title}</h2>
        <p className="mx-auto mt-1 max-w-[280px] text-xs font-semibold text-muted-foreground">{emptyText}</p>
      </section>
    );
  }

  return (
    <section className={cn('rounded-[28px] border border-border/60 bg-card/40 p-4 backdrop-blur-sm', className)}>
      <div className="mb-4 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[10px] font-black uppercase tracking-[0.18em] text-primary">Analytics</p>
          <h2 className="mt-1 text-xl font-black tracking-normal text-foreground">{title}</h2>
          {subtitle && <p className="mt-1 text-xs font-semibold text-muted-foreground">{subtitle}</p>}
        </div>
        <span className={cn('grid h-11 w-11 shrink-0 place-items-center rounded-2xl', isProfit ? 'bg-gain/10' : 'bg-loss/10')}>
          {isProfit ? <TrendingUp className="h-5 w-5 text-gain" /> : <TrendingDown className="h-5 w-5 text-loss" />}
        </span>
      </div>

      <div className="grid grid-cols-3 gap-2" style={{ overflow: 'visible' }}>
        <StatCard label="Current Value" value={formatMoney(currentValue, currency)} change={`${isProfit ? '+' : ''}${percentage.toFixed(2)}%`} icon={Wallet} positive={isProfit} />
        <StatCard label="Invested" value={formatMoney(investedAmount, currency)} change="Base" icon={IndianRupee} />
        <StatCard label="P/L" value={`${profit >= 0 ? '+' : ''}${formatMoney(profit, currency)}`} change={`${profit >= 0 ? '+' : ''}${percentage.toFixed(2)}%`} icon={Target} positive={isProfit} />
      </div>

      {visibleBreakdown.length > 0 && (
        <div className="mt-3 rounded-2xl border border-border/60 bg-card/50 p-3">
          <p className="mb-2 text-[10px] font-black uppercase tracking-wider text-muted-foreground">Source Breakdown</p>
          <div className="space-y-2">
            {visibleBreakdown.map((item) => {
              const itemPnl = item.current - item.invested;
              const itemPct = item.invested > 0 ? (itemPnl / item.invested) * 100 : 0;
              const itemUp = itemPnl >= 0;
              return (
                <div key={item.label} className="flex items-center justify-between gap-2 rounded-xl bg-muted/30 px-2.5 py-2">
                  <p className="text-[11px] font-black text-foreground">{item.label}</p>
                  <div className="flex items-center gap-3 text-right">
                    <div>
                      <p className="text-[8.5px] font-black uppercase tracking-wider text-muted-foreground">Invested</p>
                      <p className="font-mono text-[11px] font-black text-foreground">{formatMoney(item.invested, currency)}</p>
                    </div>
                    <div>
                      <p className="text-[8.5px] font-black uppercase tracking-wider text-muted-foreground">Current</p>
                      <p className="font-mono text-[11px] font-black text-foreground">{formatMoney(item.current, currency)}</p>
                    </div>
                    <div className="min-w-[44px]">
                      <p className="text-[8.5px] font-black uppercase tracking-wider text-muted-foreground">P/L</p>
                      <p className={cn('font-mono text-[11px] font-black', itemUp ? 'text-gain' : 'text-loss')}>
                        {itemUp ? '+' : ''}{itemPct.toFixed(1)}%
                      </p>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="mt-4 rounded-3xl border border-border/60 bg-card/50 p-3">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <LineChartIcon className="h-4 w-4 text-primary" />
            <p className="text-xs font-black text-foreground">Historical Performance</p>
          </div>
          <div className="flex gap-1 overflow-x-auto scrollbar-none">
            {RANGES.map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => setRange(item)}
                className={cn(
                  'min-h-8 rounded-full px-2.5 text-[10px] font-black transition-all active:scale-95',
                  range === item ? 'bg-primary text-primary-foreground' : 'bg-muted/40 text-muted-foreground',
                )}
              >
                {item}
              </button>
            ))}
          </div>
        </div>

        <div className="h-56 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data} margin={{ left: 0, right: 4, top: 12, bottom: 0 }}>
              <CartesianGrid stroke="hsl(var(--border))" strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="label" tick={{ fontSize: 10, fill: 'hsl(var(--muted-foreground))' }} tickLine={false} axisLine={false} minTickGap={18} />
              <YAxis hide domain={['dataMin', 'dataMax']} />
              <Tooltip
                cursor={{ stroke: 'hsl(var(--primary) / 0.28)', strokeWidth: 1 }}
                content={({ active, payload, label }) => {
                  const currentPayload = payload?.find((item) => item.dataKey === 'currentValue');
                  const investedPayload = payload?.find((item) => item.dataKey === 'investedAmount');
                  return active && payload?.length ? (
                    <div className="rounded-2xl border border-border bg-popover p-3 shadow-xl">
                      <p className="mb-1 text-[10px] font-black uppercase tracking-wide text-muted-foreground">{label}</p>
                      <p className="text-xs font-black text-primary">Current: {formatMoney(Number(currentPayload?.value ?? 0), currency)}</p>
                      <p className="text-xs font-black text-muted-foreground">Invested: {formatMoney(Number(investedPayload?.value ?? 0), currency)}</p>
                    </div>
                  ) : null;
                }}
              />
              <Line type="monotone" dataKey="currentValue" stroke="hsl(var(--primary))" strokeWidth={3} dot={false} activeDot={{ r: 4 }} isAnimationActive animationDuration={850} />
              <Line type="monotone" dataKey="investedAmount" stroke="hsl(var(--muted-foreground))" strokeWidth={2} strokeDasharray="5 5" dot={false} isAnimationActive animationDuration={850} />
            </LineChart>
          </ResponsiveContainer>
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-3 text-[10px] font-black text-muted-foreground">
          <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-primary" />Current Value</span>
          <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-muted-foreground" />Invested Amount</span>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-2" style={{ overflow: 'visible' }}>
        <div className="rounded-2xl border border-gain/20 bg-gain/5 p-3" style={{ overflow: 'visible' }}>
          <p className="text-[9px] font-black uppercase tracking-wider text-gain">Highest Value</p>
          <p className="mt-1 font-mono text-sm font-black text-foreground" style={{ overflow: 'visible', textOverflow: 'clip', whiteSpace: 'nowrap' }}>{formatMoney(highestValue, currency)}</p>
          <p className="text-[10px] font-semibold text-muted-foreground">{highestPct >= 0 ? '+' : ''}{highestPct.toFixed(2)}% vs invested</p>
        </div>
        <div className="rounded-2xl border border-loss/20 bg-loss/5 p-3" style={{ overflow: 'visible' }}>
          <p className="text-[9px] font-black uppercase tracking-wider text-loss">Lowest Value</p>
          <p className="mt-1 font-mono text-sm font-black text-foreground" style={{ overflow: 'visible', textOverflow: 'clip', whiteSpace: 'nowrap' }}>{formatMoney(lowestValue, currency)}</p>
          <p className="text-[10px] font-semibold text-muted-foreground">{lowestPct >= 0 ? '+' : ''}{lowestPct.toFixed(2)}% vs invested</p>
        </div>
      </div>

      <div className={cn('mt-3 rounded-2xl border px-3 py-2.5', isProfit ? 'border-gain/20 bg-gain/5' : 'border-loss/20 bg-loss/5')}>
        <p className={cn('text-xs font-bold', isProfit ? 'text-gain' : 'text-loss')}>
          Your {mode === 'portfolio' ? 'portfolio' : mode} has {isProfit ? 'grown' : 'declined'} by {Math.abs(percentage).toFixed(2)}% in the last {range}.
        </p>
      </div>
    </section>
  );
}
