import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Users, UserPlus, Globe, TrendingUp, IndianRupee, Activity, Sparkles,
  RefreshCw, BarChart3, PieChart as PieIcon, MapPin,
} from 'lucide-react';
import {
  ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip,
  CartesianGrid, BarChart, Bar, PieChart, Pie, Cell, Legend,
} from 'recharts';

/* ──────────────────────────────── types ──────────────────────────────── */

type Slice = { label: string; count: number };
type Daily = { day: string; count: number };

type Stats = {
  overview: {
    total_users: number;
    new_24h: number; new_7d: number; new_30d: number;
    onboarded: number; onboarded_total: number;
    dau: number; wau: number; mau: number;
  };
  signups_daily: Daily[];
  by_country: Slice[];
  by_gender: Slice[];
  by_region: Slice[];
  by_currency: Slice[];
  by_theme: Slice[];
  by_timezone: Slice[];
  notification_markets: Slice[];
  trading: {
    total: number; last_24h: number; last_7d: number;
    by_market: Slice[]; top_symbols: Slice[]; daily: Daily[];
  };
  revenue: {
    lifetime_inr: number; mtd_inr: number; purchases_30d: number;
    active_subs: Slice[];
  };
  engagement: {
    avg_level: number; max_level: number;
    lvl_10_plus: number; lvl_50_plus: number;
  };
  credits: { outstanding: number };
  generated_at: string;
};

const PALETTE = [
  'hsl(172 66% 50%)', // primary teal
  'hsl(189 94% 55%)', // cyan
  'hsl(263 70% 60%)', // violet
  'hsl(31 95% 60%)',  // amber
  'hsl(340 82% 60%)', // pink
  'hsl(142 71% 45%)', // green
  'hsl(0 84% 60%)',   // red
  'hsl(217 91% 60%)', // blue
];

const fmtInt = (n: number) => (n ?? 0).toLocaleString('en-IN');
const fmtINR = (n: number) =>
  '₹' + Math.round(n ?? 0).toLocaleString('en-IN');

/* ──────────────────────────────── page ──────────────────────────────── */

export default function AdminStatisticsPage() {
  const [data, setData] = useState<Stats | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  const load = async () => {
    setLoading(true); setErr(null);
    const { data, error } = await (supabase as any).rpc('admin_statistics_overview');
    if (error) setErr(error.message);
    else setData(data as Stats);
    setLoading(false);
  };
  useEffect(() => { load(); }, []);

  const onboardingRate = useMemo(() => {
    if (!data?.overview.onboarded_total) return 0;
    return Math.round((data.overview.onboarded / data.overview.onboarded_total) * 100);
  }, [data]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Statistics</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Product analytics: users, demographics, geography, activity, revenue.
            {data?.generated_at && (
              <span className="ml-2 text-[11px] text-muted-foreground/60">
                · refreshed {new Date(data.generated_at).toLocaleTimeString()}
              </span>
            )}
          </p>
        </div>
        <Button size="sm" variant="outline" onClick={load} disabled={loading}>
          <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </Button>
      </div>

      {err && (
        <Card className="p-4 border-destructive/40 bg-destructive/5 text-sm text-destructive">
          {err}
        </Card>
      )}

      {/* ───── KPI strip ───── */}
      <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <KpiCard icon={Users}     label="Total users"    value={fmtInt(data?.overview.total_users ?? 0)} sub={`${fmtInt(data?.overview.new_7d ?? 0)} new this week`} />
        <KpiCard icon={UserPlus}  label="New (24h)"      value={fmtInt(data?.overview.new_24h ?? 0)}    sub={`${fmtInt(data?.overview.new_30d ?? 0)} in last 30 days`} />
        <KpiCard icon={Activity}  label="DAU / WAU / MAU" value={`${fmtInt(data?.overview.dau ?? 0)} · ${fmtInt(data?.overview.wau ?? 0)} · ${fmtInt(data?.overview.mau ?? 0)}`} sub="Active traders" />
        <KpiCard icon={Sparkles}  label="Onboarded"      value={`${onboardingRate}%`} sub={`${fmtInt(data?.overview.onboarded ?? 0)} of ${fmtInt(data?.overview.onboarded_total ?? 0)}`} />
      </section>

      <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <KpiCard icon={TrendingUp}  label="Trades total"   value={fmtInt(data?.trading.total ?? 0)}    sub={`${fmtInt(data?.trading.last_24h ?? 0)} in 24h`} />
        <KpiCard icon={BarChart3}   label="Trades · 7d"    value={fmtInt(data?.trading.last_7d ?? 0)} sub="paper trades" />
        <KpiCard icon={IndianRupee} label="Revenue (life)" value={fmtINR(data?.revenue.lifetime_inr ?? 0)} sub={`${fmtINR(data?.revenue.mtd_inr ?? 0)} this month`} />
        <KpiCard icon={Sparkles}    label="Avg level"      value={fmtInt(data?.engagement.avg_level ?? 0)} sub={`max ${fmtInt(data?.engagement.max_level ?? 0)} · ${fmtInt(data?.engagement.lvl_10_plus ?? 0)} ≥ L10`} />
      </section>

      {/* ───── Growth ───── */}
      <ChartCard title="Signups · last 30 days" icon={UserPlus}>
        <ResponsiveContainer width="100%" height={240}>
          <AreaChart data={data?.signups_daily ?? []} margin={{ top: 10, right: 8, left: -16, bottom: 0 }}>
            <defs>
              <linearGradient id="signupFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="hsl(172 66% 50%)" stopOpacity={0.35} />
                <stop offset="95%" stopColor="hsl(172 66% 50%)" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid stroke="hsl(var(--border))" strokeOpacity={0.3} vertical={false} />
            <XAxis dataKey="day" tick={{ fontSize: 10, fill: 'hsl(var(--muted-foreground))' }} tickFormatter={(d) => d.slice(5)} />
            <YAxis tick={{ fontSize: 10, fill: 'hsl(var(--muted-foreground))' }} allowDecimals={false} />
            <Tooltip contentStyle={tooltipStyle} cursor={{ stroke: 'hsl(var(--border))' }} />
            <Area type="monotone" dataKey="count" stroke="hsl(172 66% 50%)" strokeWidth={2} fill="url(#signupFill)" />
          </AreaChart>
        </ResponsiveContainer>
      </ChartCard>

      {/* ───── Demographics row ───── */}
      <section className="grid gap-3 md:grid-cols-2">
        <ChartCard title="Users by country" icon={MapPin}>
          {(data?.by_country?.length ?? 0) === 0 ? (
            <Empty>No country data yet</Empty>
          ) : (
            <ResponsiveContainer width="100%" height={260}>
              <BarChart data={data!.by_country} layout="vertical" margin={{ top: 4, right: 12, left: 8, bottom: 0 }}>
                <CartesianGrid stroke="hsl(var(--border))" strokeOpacity={0.3} horizontal={false} />
                <XAxis type="number" tick={{ fontSize: 10, fill: 'hsl(var(--muted-foreground))' }} allowDecimals={false} />
                <YAxis dataKey="label" type="category" width={110} tick={{ fontSize: 11, fill: 'hsl(var(--foreground))' }} />
                <Tooltip contentStyle={tooltipStyle} cursor={{ fill: 'hsl(var(--muted) / 0.4)' }} />
                <Bar dataKey="count" radius={[0, 6, 6, 0]}>
                  {data!.by_country.map((_, i) => (
                    <Cell key={i} fill={PALETTE[i % PALETTE.length]} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          )}
        </ChartCard>

        <ChartCard title="Gender split" icon={PieIcon}>
          <DonutChart slices={data?.by_gender ?? []} />
        </ChartCard>
      </section>

      <section className="grid gap-3 md:grid-cols-3">
        <ChartCard title="Account region" icon={Globe}>
          <DonutChart slices={data?.by_region ?? []} />
        </ChartCard>
        <ChartCard title="Display currency" icon={IndianRupee}>
          <DonutChart slices={data?.by_currency ?? []} />
        </ChartCard>
        <ChartCard title="Theme preference" icon={Sparkles}>
          <DonutChart slices={data?.by_theme ?? []} />
        </ChartCard>
      </section>

      {/* ───── Notification interest & timezones ───── */}
      <section className="grid gap-3 md:grid-cols-2">
        <ChartCard title="Notification market interest" icon={Activity}>
          <SimpleBars slices={data?.notification_markets ?? []} valueLabel="users" />
        </ChartCard>
        <ChartCard title="Top timezones" icon={Globe}>
          <SimpleBars slices={data?.by_timezone ?? []} valueLabel="users" max={10} />
        </ChartCard>
      </section>

      {/* ───── Trading ───── */}
      <ChartCard title="Trades · last 30 days" icon={TrendingUp}>
        <ResponsiveContainer width="100%" height={220}>
          <BarChart data={data?.trading.daily ?? []} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
            <CartesianGrid stroke="hsl(var(--border))" strokeOpacity={0.3} vertical={false} />
            <XAxis dataKey="day" tick={{ fontSize: 10, fill: 'hsl(var(--muted-foreground))' }} tickFormatter={(d) => d.slice(5)} />
            <YAxis tick={{ fontSize: 10, fill: 'hsl(var(--muted-foreground))' }} allowDecimals={false} />
            <Tooltip contentStyle={tooltipStyle} cursor={{ fill: 'hsl(var(--muted) / 0.4)' }} />
            <Bar dataKey="count" fill="hsl(189 94% 55%)" radius={[4, 4, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </ChartCard>

      <section className="grid gap-3 md:grid-cols-2">
        <ChartCard title="Trades by market" icon={BarChart3}>
          <DonutChart slices={data?.trading.by_market ?? []} />
        </ChartCard>
        <ChartCard title="Top traded symbols · 30d" icon={TrendingUp}>
          <SimpleBars slices={data?.trading.top_symbols ?? []} valueLabel="trades" max={10} />
        </ChartCard>
      </section>

      {/* ───── Subscriptions ───── */}
      <ChartCard title="Active subscriptions by plan" icon={IndianRupee}>
        {(data?.revenue.active_subs?.length ?? 0) === 0 ? (
          <Empty>No active subscriptions</Empty>
        ) : (
          <SimpleBars slices={data!.revenue.active_subs} valueLabel="subs" />
        )}
      </ChartCard>
    </div>
  );
}

/* ──────────────────────────────── building blocks ──────────────────────────────── */

const tooltipStyle: React.CSSProperties = {
  background: 'hsl(var(--card))',
  border: '1px solid hsl(var(--border))',
  borderRadius: 10,
  fontSize: 12,
  color: 'hsl(var(--foreground))',
};

function KpiCard({
  icon: Icon, label, value, sub,
}: { icon: any; label: string; value: string; sub?: string }) {
  return (
    <Card className="p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">{label}</p>
          <p className="mt-1.5 text-xl font-semibold tracking-tight truncate">{value}</p>
          {sub && <p className="mt-1 text-[11px] text-muted-foreground truncate">{sub}</p>}
        </div>
        <div className="grid h-8 w-8 shrink-0 place-items-center rounded-md bg-primary/10 text-primary">
          <Icon className="h-4 w-4" />
        </div>
      </div>
    </Card>
  );
}

function ChartCard({
  title, icon: Icon, children,
}: { title: string; icon: any; children: React.ReactNode }) {
  return (
    <Card className="p-4">
      <div className="mb-3 flex items-center gap-2">
        <Icon className="h-4 w-4 text-primary" />
        <h3 className="text-sm font-semibold">{title}</h3>
      </div>
      {children}
    </Card>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid h-[180px] place-items-center text-xs text-muted-foreground">
      {children}
    </div>
  );
}

function DonutChart({ slices }: { slices: Slice[] }) {
  const data = (slices || []).filter(s => s.count > 0);
  if (data.length === 0) return <Empty>No data yet</Empty>;
  const total = data.reduce((a, b) => a + b.count, 0);
  return (
    <div className="flex items-center gap-3">
      <ResponsiveContainer width="55%" height={200}>
        <PieChart>
          <Pie data={data} dataKey="count" nameKey="label" innerRadius={45} outerRadius={75} paddingAngle={2}>
            {data.map((_, i) => <Cell key={i} fill={PALETTE[i % PALETTE.length]} stroke="hsl(var(--background))" strokeWidth={2} />)}
          </Pie>
          <Tooltip contentStyle={tooltipStyle} />
        </PieChart>
      </ResponsiveContainer>
      <ul className="flex-1 space-y-1.5 text-xs">
        {data.map((s, i) => (
          <li key={s.label} className="flex items-center gap-2">
            <span className="h-2 w-2 shrink-0 rounded-sm" style={{ background: PALETTE[i % PALETTE.length] }} />
            <span className="flex-1 truncate text-foreground/85">{s.label}</span>
            <span className="font-mono tabular-nums text-muted-foreground">
              {fmtInt(s.count)} <span className="opacity-60">· {Math.round((s.count / total) * 100)}%</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function SimpleBars({
  slices, valueLabel = 'count', max,
}: { slices: Slice[]; valueLabel?: string; max?: number }) {
  const data = (slices || []).slice(0, max ?? 50);
  if (data.length === 0) return <Empty>No data yet</Empty>;
  const peak = Math.max(...data.map(s => s.count), 1);
  return (
    <ul className="space-y-2">
      {data.map((s, i) => {
        const pct = (s.count / peak) * 100;
        return (
          <li key={s.label + i}>
            <div className="mb-1 flex items-center justify-between text-[11px]">
              <span className="truncate font-medium text-foreground/85">{s.label}</span>
              <Badge variant="outline" className="h-4 px-1.5 text-[10px] font-mono">
                {fmtInt(s.count)} {valueLabel}
              </Badge>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted/40">
              <div
                className="h-full rounded-full"
                style={{ width: `${pct}%`, background: PALETTE[i % PALETTE.length] }}
              />
            </div>
          </li>
        );
      })}
    </ul>
  );
}
