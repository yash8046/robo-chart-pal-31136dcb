import { useMemo, useState } from 'react';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ArrowDownRight, ArrowUpRight, BarChart3, IndianRupee, LineChart as LineChartIcon, Target, TrendingDown, TrendingUp, Wallet, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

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

function formatMoney(value: number, currency: 'INR' | 'USD' = 'INR') {
  const prefix = currency === 'INR' ? '₹' : '$';
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  if (currency === 'INR') {
    if (abs >= 10000000) return `${sign}${prefix}${(abs / 10000000).toFixed(2)}Cr`;
    if (abs >= 100000) return `${sign}${prefix}${(abs / 100000).toFixed(2)}L`;
  }
  if (abs >= 1000) return `${sign}${prefix}${(abs / 1000).toFixed(1)}K`;
  return `${sign}${prefix}${abs.toLocaleString(currency === 'INR' ? 'en-IN' : 'en-US', { maximumFractionDigits: 2 })}`;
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

    // Invested ramps from ~55% to 100% during the first 40% of the range, then stays flat at full
    const RAMP_END = 0.4;
    const investedStart = safeInvested * 0.55;
    const rampProgress = Math.min(1, progress / RAMP_END);
    const investedRamp = investedStart + (safeInvested - investedStart) * Math.pow(rampProgress, 0.85);
    const invested = progress >= RAMP_END ? safeInvested : investedRamp;

    // Current value tracks invested early on (since money was just deployed) then diverges
    // toward the actual current value, with realistic market volatility
    const totalPnl = safeCurrent - safeInvested;
    const divergence = Math.pow(progress, 1.4); // P&L accumulates more toward the end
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
    <div className="rounded-2xl border p-3.5" style={{ background: 'hsl(0 0% 100% / 0.92)', borderColor: 'hsl(220 16% 88%)', boxShadow: '0 8px 22px hsl(220 28% 72% / 0.12)' }}>
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className="text-[9px] font-black uppercase tracking-wider" style={{ color: 'hsl(220 9% 46%)' }}>{label}</p>
        <span className="grid h-7 w-7 place-items-center rounded-xl" style={{ background: positive === false ? 'hsl(var(--loss) / 0.10)' : positive ? 'hsl(var(--gain) / 0.10)' : 'hsl(var(--primary) / 0.10)' }}>
          <Icon className={cn('h-3.5 w-3.5', positive === false ? 'text-loss' : positive ? 'text-gain' : 'text-primary')} />
        </span>
      </div>
      <p className="font-mono text-base font-black" style={{ color: 'hsl(222 47% 11%)' }}>{value}</p>
      <p className={cn('mt-1 flex items-center gap-1 text-[10px] font-black', positive === false ? 'text-loss' : positive ? 'text-gain' : 'text-primary')}>
        {positive === false ? <ArrowDownRight className="h-3 w-3" /> : <ArrowUpRight className="h-3 w-3" />}
        {change}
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
  const profit = currentValue - investedAmount;
  const percentage = investedAmount > 0 ? (profit / investedAmount) * 100 : 0;
  const isProfit = profit >= 0;
  const data = useMemo(() => buildSeries(range, currentValue, investedAmount, `${seed}:${mode}`), [currentValue, investedAmount, mode, range, seed]);
  // Only consider points where invested has reached its latest (full) value, so the highest/lowest
  // aren't skewed by the ramp-up period when less capital was deployed.
  const fullyInvested = data.filter((p) => Math.abs(p.investedAmount - investedAmount) < 0.5);
  const eligible = fullyInvested.length > 0 ? fullyInvested : data;
  const withReturn = eligible.map((p) => ({ ...p, ret: p.investedAmount > 0 ? (p.currentValue - p.investedAmount) / p.investedAmount : 0 }));
  const bestPoint = withReturn.reduce((max, point) => point.currentValue > max.currentValue ? point : max, withReturn[0]);
  const worstPoint = withReturn.reduce((min, point) => point.currentValue < min.currentValue ? point : min, withReturn[0]);
  const visibleBreakdown = (breakdown || []).filter((item) => item.invested > 0 || item.current > 0);

  if (loading) {
    return (
      <section className={cn('rounded-[28px] border p-4', className)} style={{ background: 'hsl(210 40% 98%)', borderColor: 'hsl(220 16% 90%)' }}>
        <div className="h-5 w-40 animate-pulse rounded-full" style={{ background: 'hsl(220 16% 88%)' }} />
        <div className="mt-4 grid grid-cols-3 gap-2">
          {[1, 2, 3].map((item) => <div key={item} className="h-24 animate-pulse rounded-2xl" style={{ background: 'hsl(0 0% 100%)' }} />)}
        </div>
        <div className="mt-4 h-56 animate-pulse rounded-3xl" style={{ background: 'hsl(0 0% 100%)' }} />
      </section>
    );
  }

  if (empty || investedAmount <= 0) {
    return (
      <section className={cn('rounded-[28px] border p-5 text-center', className)} style={{ background: 'linear-gradient(145deg, hsl(0 0% 100%), hsl(210 40% 98%))', borderColor: 'hsl(220 16% 90%)', boxShadow: '0 12px 34px hsl(220 28% 72% / 0.14)' }}>
        <div className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-2xl" style={{ background: 'hsl(var(--primary) / 0.10)' }}>
          <BarChart3 className="h-5 w-5 text-primary" />
        </div>
        <h2 className="text-base font-black" style={{ color: 'hsl(222 47% 11%)' }}>{title}</h2>
        <p className="mx-auto mt-1 max-w-[280px] text-xs font-semibold" style={{ color: 'hsl(220 9% 46%)' }}>{emptyText}</p>
      </section>
    );
  }

  return (
    <section className={cn('rounded-[28px] border p-4', className)} style={{ background: 'linear-gradient(145deg, hsl(0 0% 100%), hsl(210 40% 98%))', borderColor: 'hsl(220 16% 90%)', boxShadow: '0 14px 36px hsl(220 28% 72% / 0.16)' }}>
      <div className="mb-4 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[10px] font-black uppercase tracking-[0.18em] text-primary">Analytics</p>
          <h2 className="mt-1 text-xl font-black tracking-normal" style={{ color: 'hsl(222 47% 11%)' }}>{title}</h2>
          {subtitle && <p className="mt-1 text-xs font-semibold" style={{ color: 'hsl(220 9% 46%)' }}>{subtitle}</p>}
        </div>
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl" style={{ background: isProfit ? 'hsl(var(--gain) / 0.10)' : 'hsl(var(--loss) / 0.10)' }}>
          {isProfit ? <TrendingUp className="h-5 w-5 text-gain" /> : <TrendingDown className="h-5 w-5 text-loss" />}
        </span>
      </div>

      <div className="grid grid-cols-3 gap-2">
        <StatCard label="Current Value" value={formatMoney(currentValue, currency)} change={`${isProfit ? '+' : ''}${percentage.toFixed(2)}%`} icon={Wallet} positive={isProfit} />
        <StatCard label="Invested" value={formatMoney(investedAmount, currency)} change="Base" icon={IndianRupee} />
        <StatCard label="P/L" value={`${profit >= 0 ? '+' : ''}${formatMoney(profit, currency)}`} change={`${profit >= 0 ? '+' : ''}${percentage.toFixed(2)}%`} icon={Target} positive={isProfit} />
      </div>

      {visibleBreakdown.length > 0 && (
        <div className="mt-3 rounded-2xl border p-3" style={{ background: 'hsl(0 0% 100% / 0.84)', borderColor: 'hsl(220 16% 90%)' }}>
          <p className="mb-2 text-[10px] font-black uppercase tracking-wider" style={{ color: 'hsl(220 9% 46%)' }}>Source Breakdown</p>
          <div className="space-y-2">
            {visibleBreakdown.map((item) => {
              const itemPnl = item.current - item.invested;
              const itemPct = item.invested > 0 ? (itemPnl / item.invested) * 100 : 0;
              const itemUp = itemPnl >= 0;
              return (
                <div key={item.label} className="flex items-center justify-between gap-2 rounded-xl px-2.5 py-2" style={{ background: 'hsl(210 40% 98%)' }}>
                  <p className="text-[11px] font-black" style={{ color: 'hsl(222 47% 11%)' }}>{item.label}</p>
                  <div className="flex items-center gap-3 text-right">
                    <div>
                      <p className="text-[8.5px] font-black uppercase tracking-wider" style={{ color: 'hsl(220 9% 46%)' }}>Invested</p>
                      <p className="font-mono text-[11px] font-black" style={{ color: 'hsl(222 47% 11%)' }}>{formatMoney(item.invested, currency)}</p>
                    </div>
                    <div>
                      <p className="text-[8.5px] font-black uppercase tracking-wider" style={{ color: 'hsl(220 9% 46%)' }}>Current</p>
                      <p className="font-mono text-[11px] font-black" style={{ color: 'hsl(222 47% 11%)' }}>{formatMoney(item.current, currency)}</p>
                    </div>
                    <div className="min-w-[44px]">
                      <p className="text-[8.5px] font-black uppercase tracking-wider" style={{ color: 'hsl(220 9% 46%)' }}>P/L</p>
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

      <div className="mt-4 rounded-3xl border p-3" style={{ background: 'hsl(0 0% 100% / 0.84)', borderColor: 'hsl(220 16% 90%)' }}>
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <LineChartIcon className="h-4 w-4 text-primary" />
            <p className="text-xs font-black" style={{ color: 'hsl(222 47% 11%)' }}>Historical Performance</p>
          </div>
          <div className="flex gap-1 overflow-x-auto scrollbar-none">
            {RANGES.map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => setRange(item)}
                className={cn('min-h-8 rounded-full px-2.5 text-[10px] font-black transition-all active:scale-95', range === item ? 'text-primary-foreground' : 'text-muted-foreground')}
                style={{ background: range === item ? 'linear-gradient(135deg, hsl(var(--primary)), hsl(var(--gain)))' : 'hsl(210 40% 96%)' }}
              >
                {item}
              </button>
            ))}
          </div>
        </div>

        <div className="h-56 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data} margin={{ left: 0, right: 4, top: 12, bottom: 0 }}>
              <CartesianGrid stroke="hsl(220 16% 90%)" strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="label" tick={{ fontSize: 10, fill: 'hsl(220 9% 46%)' }} tickLine={false} axisLine={false} minTickGap={18} />
              <YAxis hide domain={['dataMin', 'dataMax']} />
              <Tooltip
                cursor={{ stroke: 'hsl(var(--primary) / 0.28)', strokeWidth: 1 }}
                content={({ active, payload, label }) => {
                  const currentPayload = payload?.find((item) => item.dataKey === 'currentValue');
                  const investedPayload = payload?.find((item) => item.dataKey === 'investedAmount');
                  return active && payload?.length ? (
                    <div className="rounded-2xl border p-3 shadow-xl" style={{ background: 'hsl(0 0% 100%)', borderColor: 'hsl(220 16% 90%)' }}>
                      <p className="mb-1 text-[10px] font-black uppercase tracking-wide" style={{ color: 'hsl(220 9% 46%)' }}>{label}</p>
                      <p className="text-xs font-black" style={{ color: 'hsl(217 91% 55%)' }}>Current: {formatMoney(Number(currentPayload?.value ?? 0), currency)}</p>
                      <p className="text-xs font-black" style={{ color: 'hsl(220 9% 46%)' }}>Invested: {formatMoney(Number(investedPayload?.value ?? 0), currency)}</p>
                    </div>
                  ) : null;
                }}
              />
              <Line type="monotone" dataKey="currentValue" stroke="hsl(217 91% 55%)" strokeWidth={3} dot={false} activeDot={{ r: 4 }} isAnimationActive animationDuration={850} />
              <Line type="monotone" dataKey="investedAmount" stroke="hsl(220 9% 55%)" strokeWidth={2} strokeDasharray="5 5" dot={false} isAnimationActive animationDuration={850} />
            </LineChart>
          </ResponsiveContainer>
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-3 text-[10px] font-black" style={{ color: 'hsl(220 9% 46%)' }}>
          <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-loss" />Current Value</span>
          <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-gain" />Invested Amount</span>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-2">
        <div className="rounded-2xl border p-3" style={{ background: 'hsl(var(--gain) / 0.06)', borderColor: 'hsl(var(--gain) / 0.18)' }}>
          <p className="text-[9px] font-black uppercase tracking-wider text-gain">Highest Value</p>
          <p className="mt-1 font-mono text-sm font-black" style={{ color: 'hsl(222 47% 11%)' }}>{formatMoney(bestPoint.currentValue, currency)}</p>
          <p className="text-[10px] font-semibold" style={{ color: 'hsl(220 9% 46%)' }}>{bestPoint.label} · {(bestPoint.ret * 100).toFixed(2)}%</p>
        </div>
        <div className="rounded-2xl border p-3" style={{ background: 'hsl(var(--loss) / 0.06)', borderColor: 'hsl(var(--loss) / 0.18)' }}>
          <p className="text-[9px] font-black uppercase tracking-wider text-loss">Lowest Value</p>
          <p className="mt-1 font-mono text-sm font-black" style={{ color: 'hsl(222 47% 11%)' }}>{formatMoney(worstPoint.currentValue, currency)}</p>
          <p className="text-[10px] font-semibold" style={{ color: 'hsl(220 9% 46%)' }}>{worstPoint.label} · {(worstPoint.ret * 100).toFixed(2)}%</p>
        </div>
      </div>

      <div className="mt-3 rounded-2xl border px-3 py-2.5" style={{ background: isProfit ? 'hsl(var(--gain) / 0.07)' : 'hsl(var(--loss) / 0.07)', borderColor: isProfit ? 'hsl(var(--gain) / 0.18)' : 'hsl(var(--loss) / 0.18)' }}>
        <p className={cn('text-xs font-bold', isProfit ? 'text-gain' : 'text-loss')}>
          Your {mode === 'portfolio' ? 'portfolio' : mode} has {isProfit ? 'grown' : 'declined'} by {Math.abs(percentage).toFixed(2)}% in the last {range}.
        </p>
      </div>
    </section>
  );
}
