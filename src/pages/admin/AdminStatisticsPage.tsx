import { useCallback, useEffect, useMemo, useState } from 'react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Users, UserPlus, Globe, IndianRupee, Activity, Sparkles,
  PieChart as PieIcon, MapPin, Flame, BarChart3, Trophy, TrendingDown, Clock,
  ChevronLeft, ChevronRight, Crown,
} from 'lucide-react';
import {
  ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip,
  CartesianGrid, BarChart, Bar, PieChart, Pie, Cell,
} from 'recharts';
import { cn } from '@/lib/utils';
import { Link } from 'react-router-dom';
import { AdminError, AdminPageHeader, RefreshButton } from '@/components/admin/AdminPage';
import { useAdminRole } from '@/hooks/useAdminRole';
import { adminRpc } from '@/lib/adminRequests';

/* ──────────────────────────────── types ──────────────────────────────── */

type Slice = { label: string; count: number };
type Daily = { day: string; count: number };

type Stats = {
  overview: {
    total_users: number;
    new_24h: number; new_7d: number; new_30d: number;
    onboarded: number; onboarded_total: number;
    dau: number; wau: number; mau: number;
    traders_24h?: number; traders_7d?: number; traders_30d?: number;
    dau_today?: number; new_today?: number; returning_today?: number;
    reward_claimers_today?: number; reward_claims_today?: number;
    stats_day?: string; stats_timezone?: string;
  };
  activity_daily?: {
    day: string; dau: number; new_users: number; returning_users: number;
    reward_claimers: number; reward_claims: number; sessions: number; trades: number;
  }[];
  activity_computed_at?: string | null;
  signups_daily: Daily[];
  by_country: Slice[];
  by_gender: Slice[];
  age_groups?: { bucket: string; users: number }[];
  age_total_users?: number;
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

const fmtInt = (n: number | null | undefined) => (n == null ? '—' : Math.round(Number(n)).toLocaleString('en-IN'));

/* ──────────────────────────────── page ──────────────────────────────── */

export default function AdminStatisticsPage() {
  // The leaderboards show names and emails; the database gives them to admins only.
  const showPeople = useAdminRole().has('admin');
  const [data, setData] = useState<Stats | null>(null);
  const [boards, setBoards] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [boardsErr, setBoardsErr] = useState<string | null>(null);
  const PAGE_SIZE = 10;
  const [pages, setPages] = useState<Record<string, number>>({
    most_active_app: 0, most_active: 0, top_symbols: 0, top_profit: 0, top_loss: 0, top_levels: 0, top_streaks: 0, recent_trades: 0,
  });
  const setPage = (k: string, n: number) => setPages(p => ({ ...p, [k]: Math.max(0, n) }));
  const paginate = <T,>(arr: T[], k: string): T[] => {
    const start = (pages[k] || 0) * PAGE_SIZE;
    return (arr || []).slice(start, start + PAGE_SIZE);
  };

  const load = useCallback(async () => {
    setLoading(true);
    const [main, people] = await Promise.allSettled([
      adminRpc<Stats>('admin_statistics_overview'),
      showPeople ? adminRpc('admin_trading_leaderboards') : Promise.resolve(null),
    ]);
    if (main.status === 'fulfilled') setData(main.value);
    if (people.status === 'fulfilled' && people.value) setBoards(people.value);
    setErr(main.status === 'rejected' ? main.reason.message : null);
    setBoardsErr(people.status === 'rejected' ? people.reason.message : null);
    setLoading(false);
  }, [showPeople]);
  useEffect(() => { void load(); }, [load]);

  const ageSlices = useMemo<Slice[]>(
    () => (data?.age_groups ?? []).map((r) => ({ label: r.bucket, count: r.users })),
    [data],
  );
  const ageTotal = useMemo(() => ageSlices.reduce((s, r) => s + (r.count || 0), 0), [ageSlices]);

  const onboardingRate = useMemo(() => {
    if (!data?.overview.onboarded_total) return null;
    return Math.round((data.overview.onboarded / data.overview.onboarded_total) * 100);
  }, [data]);

  return (
    <div className="space-y-6">
      <AdminPageHeader title="Statistics" description={data?.generated_at ? `Updated ${new Date(data.generated_at).toLocaleTimeString('en-GB')}` : 'Who uses the app, from where, and what they do'}>
        <RefreshButton onClick={load} loading={loading} />
      </AdminPageHeader>
      <AdminError message={err} onRetry={load} />

      {/* ───── KPI strip ───── */}
      <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <KpiCard icon={Users}     label="Total users"    value={fmtInt(data?.overview.total_users)} sub={`${fmtInt(data?.overview.new_7d)} new this week`} />
        <KpiCard icon={UserPlus}  label="New (24h)"      value={fmtInt(data?.overview.new_24h)}    sub={`${fmtInt(data?.overview.new_30d)} in last 30 days`} />
        <KpiCard icon={Activity}  label="Active: day, week, month" value={`${fmtInt(data?.overview.dau)} · ${fmtInt(data?.overview.wau)} · ${fmtInt(data?.overview.mau)}`} sub={`${fmtInt(data?.overview.traders_30d)} traded in 30 days`} />
        <KpiCard icon={Sparkles}  label="Onboarded"      value={onboardingRate == null ? '—' : `${onboardingRate}%`} sub={`${fmtInt(data?.overview.onboarded)} of ${fmtInt(data?.overview.onboarded_total)}`} />
      </section>


      {/* ───── Today: activity vs rewards (separate metrics) ───── */}
      <section className="space-y-3">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="text-sm font-semibold tracking-tight">
            Today, {data?.overview.stats_day ?? '—'}
            <span className="ml-2 text-[11px] font-normal text-muted-foreground">midnight to midnight, India time</span>
          </h2>
          {data?.activity_computed_at && (
            <span className="text-[11px] text-muted-foreground/70">
              counted at {new Date(data.activity_computed_at).toLocaleTimeString()}
            </span>
          )}
        </div>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
          <KpiCard icon={Activity} label="Active users (today)" value={fmtInt(data?.overview.dau_today)} sub="Used the app" />
          <KpiCard icon={UserPlus} label="New users (today)" value={fmtInt(data?.overview.new_today)} sub="First-time signups" />
          <KpiCard icon={Users} label="Returning (today)" value={fmtInt(data?.overview.returning_today)} sub="Active, signed up earlier" />
          <KpiCard icon={Flame} label="Reward claimers" value={fmtInt(data?.overview.reward_claimers_today)} sub="Unique users" />
          <KpiCard icon={Sparkles} label="Reward claims" value={fmtInt(data?.overview.reward_claims_today)} sub="Total claims" />
        </div>
      </section>

      {/* ───── Daily activity vs reward claims ───── */}
      <ChartCard title="Active users and reward claimers, last 30 days" icon={Activity}>
        {(data?.activity_daily?.length ?? 0) === 0 ? (
          <Empty>{loading ? 'Loading…' : 'No activity recorded yet'}</Empty>
        ) : (
          <div className="w-full" style={{ height: 240 }}>
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data?.activity_daily ?? []} margin={{ top: 10, right: 8, left: -16, bottom: 0 }}>
                <defs>
                  <linearGradient id="dauFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="hsl(189 94% 55%)" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="hsl(189 94% 55%)" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="hsl(var(--border))" strokeOpacity={0.3} vertical={false} />
                <XAxis dataKey="day" tick={{ fontSize: 10, fill: 'hsl(var(--muted-foreground))' }} tickFormatter={(d: string) => d.slice(5)} />
                <YAxis tick={{ fontSize: 10, fill: 'hsl(var(--muted-foreground))' }} allowDecimals={false} />
                <Tooltip contentStyle={tooltipStyle} cursor={{ stroke: 'hsl(var(--border))' }} />
                <Area type="monotone" dataKey="dau" name="Active users" stroke="hsl(189 94% 55%)" strokeWidth={2} fill="url(#dauFill)" />
                <Area type="monotone" dataKey="reward_claimers" name="Reward claimers" stroke="hsl(31 95% 60%)" strokeWidth={2} fill="none" />
                <Area type="monotone" dataKey="new_users" name="New users" stroke="hsl(172 66% 50%)" strokeWidth={2} fill="none" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}
      </ChartCard>

      {/* ───── Growth ───── */}
      <ChartCard title="Signups, last 30 days" icon={UserPlus}>
        <div className="w-full" style={{ height: 240 }}>
          <ResponsiveContainer width="100%" height="100%">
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
        </div>
      </ChartCard>

      {/* ───── Demographics row ───── */}
      <section className="grid gap-3 md:grid-cols-2">
        <ChartCard title="Users by country" icon={MapPin}>
          {(data?.by_country?.length ?? 0) === 0 ? (
            <Empty>{loading ? 'Loading…' : 'No country data yet'}</Empty>
          ) : (
            <div className="w-full" style={{ height: 260 }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data!.by_country} layout="vertical" margin={{ top: 4, right: 12, left: 0, bottom: 0 }}>
                  <CartesianGrid stroke="hsl(var(--border))" strokeOpacity={0.3} horizontal={false} />
                  <XAxis type="number" tick={{ fontSize: 10, fill: 'hsl(var(--muted-foreground))' }} allowDecimals={false} />
                  <YAxis dataKey="label" type="category" width={80} tick={{ fontSize: 10, fill: 'hsl(var(--foreground))' }} />
                  <Tooltip contentStyle={tooltipStyle} cursor={{ fill: 'hsl(var(--muted) / 0.4)' }} />
                  <Bar dataKey="count" radius={[0, 6, 6, 0]}>
                    {data!.by_country.map((_, i) => (
                      <Cell key={i} fill={PALETTE[i % PALETTE.length]} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </ChartCard>

        <ChartCard title="Gender split" icon={PieIcon}>
          <DonutChart slices={data?.by_gender ?? []} />
        </ChartCard>
      </section>

      {/* ───── Age groups ───── */}
      <section className="grid gap-3">
        <ChartCard title="Users by age group" icon={Users}>
          <div className="grid gap-4 md:grid-cols-2 items-center">
            <DonutChart slices={ageSlices} />
            <div className="space-y-2">
              {ageSlices.length === 0 ? (
                <p className="text-xs text-muted-foreground">No profile age data yet.</p>
              ) : ageSlices.map((s, i) => {
                const pct = ageTotal ? s.count / ageTotal : 0;
                return (
                  <div key={s.label} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="flex items-center gap-2 text-muted-foreground">
                        <span className="w-2 h-2 rounded-full" style={{ background: PALETTE[i % PALETTE.length] }} />
                        {s.label}
                      </span>
                      <span className="tabular-nums text-foreground">
                        {fmtInt(s.count)} <span className="text-muted-foreground">({(pct * 100).toFixed(1)}%)</span>
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-muted overflow-hidden">
                      <div className="h-full rounded-full" style={{ width: `${Math.max(2, pct * 100)}%`, background: PALETTE[i % PALETTE.length] }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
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



      {/* ───── Money ───── */}
      <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <KpiCard icon={IndianRupee} label="Revenue this month" value={data ? `₹${fmtInt(data.revenue.mtd_inr)}` : '—'} sub={data ? `₹${fmtInt(data.revenue.lifetime_inr)} all time` : undefined} />
        <KpiCard icon={IndianRupee} label="Purchases in 30 days" value={fmtInt(data?.revenue.purchases_30d)} />
        <KpiCard icon={Crown} label="Average level" value={data ? String(data.engagement.avg_level) : '—'} sub={`${fmtInt(data?.engagement.lvl_10_plus)} users at level 10 or higher`} />
        <KpiCard icon={Sparkles} label="Credits held by users" value={fmtInt(data?.credits.outstanding)} />
      </section>

      {showPeople && <>
      <AdminError message={boardsErr} onRetry={load} />
      {/* ───── Trading leaderboards ───── */}
      <section className="grid gap-3 md:grid-cols-2">
        <LeaderCard
          title="Most active users (30d)" icon={Activity} accent="text-primary" empty={boardsErr ? 'Could not load.' : boards ? 'No activity yet.' : 'Loading…'}
          page={pages.most_active_app} pageSize={PAGE_SIZE} total={(boards?.most_active_app || []).length}
          onPageChange={(n) => setPage('most_active_app', n)}
        >
          {paginate(boards?.most_active_app || [], 'most_active_app').map((r: any, i: number) => (
            <LeaderRow
              key={r.user_id}
              userId={r.user_id}
              email={r.email}
              rank={pages.most_active_app * PAGE_SIZE + i + 1}
              name={r.full_name || r.email || String(r.user_id).slice(0, 8)}
              sub={`Lvl ${r.level} · ${fmtInt(r.xp)} XP`}
              value={`${r.active_days} active days`}
              hint={`${r.sessions} sessions · ${fmtInt(r.events)} events`}
            />
          ))}
        </LeaderCard>

        <LeaderCard
          title="Most active traders (30d)" icon={Flame} accent="text-warning" empty={boardsErr ? 'Could not load.' : boards ? 'No trades yet.' : 'Loading…'}
          page={pages.most_active} pageSize={PAGE_SIZE} total={(boards?.most_active || []).length}
          onPageChange={(n) => setPage('most_active', n)}
        >
          {paginate(boards?.most_active || [], 'most_active').map((r: any, i: number) => (
            <LeaderRow
              key={r.user_id}
              userId={r.user_id}
              email={r.email}
              rank={pages.most_active * PAGE_SIZE + i + 1}
              name={r.full_name || r.email || r.user_id.slice(0, 8)}
              sub={r.email}
              value={`${r.trade_count} trades`}
              hint={`PnL ₹${fmtInt(r.pnl_30d)}`}
              hintTone={Number(r.pnl_30d) >= 0 ? 'pos' : 'neg'}
            />
          ))}
        </LeaderCard>

        <LeaderCard
          title="Most traded symbols (30d)" icon={BarChart3} accent="text-primary" empty={boardsErr ? 'Could not load.' : boards ? 'No symbol data.' : 'Loading…'}
          page={pages.top_symbols} pageSize={PAGE_SIZE} total={(boards?.top_symbols || []).length}
          onPageChange={(n) => setPage('top_symbols', n)}
        >
          {paginate(boards?.top_symbols || [], 'top_symbols').map((r: any, i: number) => (
            <LeaderRow
              key={`${r.symbol}-${r.market}`}
              rank={pages.top_symbols * PAGE_SIZE + i + 1}
              name={r.symbol}
              sub={`${r.market || 'mkt'} · ${r.user_count} users`}
              value={`${r.trade_count} trades`}
              hint={`Vol ₹${fmtInt(r.volume_inr)}`}
            />
          ))}
        </LeaderCard>

        <LeaderCard
          title="Largest profits" icon={Trophy} accent="text-gain" empty={boardsErr ? 'Could not load.' : boards ? 'No profitable users yet.' : 'Loading…'}
          page={pages.top_profit} pageSize={PAGE_SIZE} total={(boards?.top_profit || []).length}
          onPageChange={(n) => setPage('top_profit', n)}
        >
          {paginate(boards?.top_profit || [], 'top_profit').map((r: any, i: number) => (
            <LeaderRow
              key={r.user_id}
              userId={r.user_id}
              email={r.email}
              rank={pages.top_profit * PAGE_SIZE + i + 1}
              name={r.full_name || r.email || r.user_id.slice(0, 8)}
              sub={r.email}
              value={`+₹${fmtInt(r.total_pnl)}`}
              valueTone="pos"
              hint={`${r.closed_trades} closed`}
            />
          ))}
        </LeaderCard>

        <LeaderCard
          title="Largest losses" icon={TrendingDown} accent="text-loss" empty={boardsErr ? 'Could not load.' : boards ? 'No losses recorded.' : 'Loading…'}
          page={pages.top_loss} pageSize={PAGE_SIZE} total={(boards?.top_loss || []).length}
          onPageChange={(n) => setPage('top_loss', n)}
        >
          {paginate(boards?.top_loss || [], 'top_loss').map((r: any, i: number) => (
            <LeaderRow
              key={r.user_id}
              userId={r.user_id}
              email={r.email}
              rank={pages.top_loss * PAGE_SIZE + i + 1}
              name={r.full_name || r.email || r.user_id.slice(0, 8)}
              sub={r.email}
              value={`-₹${fmtInt(Math.abs(Number(r.total_pnl)))}`}
              valueTone="neg"
              hint={`${r.closed_trades} closed`}
            />
          ))}
        </LeaderCard>

        <LeaderCard
          title="Highest levels" icon={Crown} accent="text-warning" empty={boardsErr ? 'Could not load.' : boards ? 'No leveled users yet.' : 'Loading…'}
          page={pages.top_levels} pageSize={PAGE_SIZE} total={(boards?.top_levels || []).length}
          onPageChange={(n) => setPage('top_levels', n)}
        >
          {paginate(boards?.top_levels || [], 'top_levels').map((r: any, i: number) => (
            <LeaderRow
              key={r.user_id}
              userId={r.user_id}
              email={r.email}
              rank={pages.top_levels * PAGE_SIZE + i + 1}
              name={r.full_name || r.email || r.user_id.slice(0, 8)}
              sub={r.email || r.tag}
              value={`Lv ${r.level}`}
              hint={`${fmtInt(r.xp)} XP · ${r.tag || ''}`}
            />
          ))}
        </LeaderCard>

        <LeaderCard
          title="Longest current streaks" icon={Flame} accent="text-warning" empty={boardsErr ? 'Could not load.' : boards ? 'No active streaks yet.' : 'Loading…'}
          page={pages.top_streaks} pageSize={PAGE_SIZE} total={(boards?.top_streaks || []).length}
          onPageChange={(n) => setPage('top_streaks', n)}
        >
          {paginate(boards?.top_streaks || [], 'top_streaks').map((r: any, i: number) => (
            <LeaderRow
              key={r.user_id}
              userId={r.user_id}
              email={r.email}
              rank={pages.top_streaks * PAGE_SIZE + i + 1}
              name={r.full_name || r.email || r.user_id.slice(0, 8)}
              sub={r.email}
              value={`${r.current_streak} days`}
              valueTone="pos"
              hint={`Best ${r.longest_streak} days, last ${r.last_login_date}`}
            />
          ))}
        </LeaderCard>
      </section>

      {/* ───── Recent trades ───── */}
      <Card className="overflow-hidden border-border/50 bg-muted/30 p-4">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <Clock className="h-4 w-4 text-muted-foreground" />
          <h3 className="text-sm font-semibold tracking-tight">Recent Trades</h3>
          <span className="ml-auto text-xs text-muted-foreground">{(boards?.recent_trades || []).length} trades</span>
        </div>
        {/* Mobile: premium trade cards */}
        <div className="md:hidden space-y-2.5">
          {(boards?.recent_trades || []).length === 0 ? (
            <div className="py-6 text-center text-sm text-muted-foreground">{boardsErr ? 'Could not load.' : boards ? 'No trades yet.' : 'Loading…'}</div>
          ) : paginate(boards?.recent_trades || [], 'recent_trades').map((t: any) => {
            const isLong = t.side === 'buy';
            // Realized P&L only applies to closing (sell) trades. Buys open a position → always show "—".
            const pnl = isLong || t.realized_pnl == null ? null : Number(t.realized_pnl);
            const sideLabel = isLong ? 'Buy' : 'Sell';
            return (
              <div
                key={t.id}
                className={cn(
                  'relative rounded-2xl border border-border/50 bg-[hsl(var(--card))]/60 p-3.5 pl-4 overflow-hidden',
                )}
              >
                <span className={cn('absolute left-0 top-0 bottom-0 w-1', isLong ? 'bg-emerald-500' : 'bg-rose-500')} />
                {/* Top row: user + market */}
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <UserLink trade={t} className="block truncate text-[13px] font-semibold leading-tight hover:underline" />
                    <div className="truncate text-[11px] text-muted-foreground/80">{t.email}</div>
                  </div>
                  <span className="shrink-0 text-[10px] uppercase tracking-wider text-muted-foreground">{t.market}</span>
                </div>
                {/* Symbol + side + qty */}
                <div className="mt-2.5 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-mono text-[15px] font-bold tracking-tight">{t.symbol}</span>
                    <Badge variant="outline" className={cn('uppercase text-[10px] px-1.5 py-0', isLong ? 'border-emerald-500/40 text-gain bg-emerald-500/5' : 'border-rose-500/40 text-loss bg-rose-500/5')}>
                      {sideLabel}
                    </Badge>
                  </div>
                  <span className="text-[11px] text-muted-foreground tabular-nums">Qty {Number(t.quantity).toLocaleString('en-IN')}</span>
                </div>
                {/* PnL prominent */}
                <div className={cn(
                  'mt-2 font-mono text-[18px] font-bold tabular-nums',
                  pnl === null && 'text-muted-foreground',
                  pnl !== null && pnl > 0 && 'text-gain',
                  pnl !== null && pnl < 0 && 'text-loss',
                )}>{pnl === null ? '—' : `${pnl >= 0 ? '+' : ''}₹${fmtInt(pnl)}`}</div>
                {/* Bottom: entry + when */}
                <div className="mt-2 flex items-center justify-between border-t border-border/50 pt-2 text-[11px]">
                  <span className="text-muted-foreground">Entry <span className="text-foreground/80 font-medium tabular-nums">{t.currency === 'INR' ? '₹' : ''}{Number(t.price).toLocaleString('en-IN', { maximumFractionDigits: 2 })}</span></span>
                  <span className="text-muted-foreground tabular-nums">{timeAgo(t.created_at)}</span>
                </div>
              </div>
            );
          })}
        </div>

        {/* Desktop: table */}
        <div className="hidden md:block -mx-4 overflow-x-auto px-4">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="text-xs uppercase tracking-wide text-muted-foreground">
              <tr className="border-b border-border/50">
                <th className="px-2 py-2 text-left font-medium">User</th>
                <th className="px-2 py-2 text-left font-medium">Symbol</th>
                <th className="px-2 py-2 text-left font-medium">Side</th>
                <th className="px-2 py-2 text-right font-medium">Qty</th>
                <th className="px-2 py-2 text-right font-medium">Price</th>
                <th className="px-2 py-2 text-right font-medium">P&amp;L</th>
                <th className="px-2 py-2 text-right font-medium">When</th>
              </tr>
            </thead>
            <tbody>
              {(boards?.recent_trades || []).length === 0 ? (
                <tr><td colSpan={7} className="px-2 py-6 text-center text-muted-foreground">{boardsErr ? 'Could not load.' : boards ? 'No trades yet.' : 'Loading…'}</td></tr>
              ) : paginate(boards?.recent_trades || [], 'recent_trades').map((t: any) => {
                // Realized P&L only applies to closing (sell) trades. Buys open a position → always show "—".
                const pnl = t.side === 'buy' || t.realized_pnl == null ? null : Number(t.realized_pnl);
                return (
                  <tr key={t.id} className="border-b border-border/50 last:border-0">
                    <td className="px-2 py-2">
                      <UserLink trade={t} className="block truncate font-medium hover:underline" />
                      <div className="truncate text-xs text-muted-foreground">{t.email}</div>
                    </td>
                    <td className="px-2 py-2">
                      <div className="font-medium">{t.symbol}</div>
                      <div className="text-xs text-muted-foreground">{t.market}</div>
                    </td>
                    <td className="px-2 py-2">
                      <Badge variant="outline" className={cn('uppercase', t.side === 'buy' ? 'border-emerald-500/30 text-gain' : 'border-rose-500/30 text-loss')}>
                        {t.side === 'buy' ? 'Buy' : 'Sell'}
                      </Badge>
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums">{Number(t.quantity).toLocaleString('en-IN')}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{t.currency === 'INR' ? '₹' : ''}{Number(t.price).toLocaleString('en-IN', { maximumFractionDigits: 2 })}</td>
                    <td className={cn(
                      'px-2 py-2 text-right tabular-nums',
                      pnl === null && 'text-muted-foreground',
                      pnl !== null && pnl > 0 && 'text-gain',
                      pnl !== null && pnl < 0 && 'text-loss',
                    )}>{pnl === null ? '—' : `${pnl >= 0 ? '+' : ''}₹${fmtInt(pnl)}`}</td>
                    <td className="px-2 py-2 text-right text-xs text-muted-foreground">{timeAgo(t.created_at)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <Pager
          page={pages.recent_trades}
          pageSize={PAGE_SIZE}
          total={(boards?.recent_trades || []).length}
          onPageChange={(n) => setPage('recent_trades', n)}
        />
      </Card>
      </>}
    </div>
  );
}

function Pager({ page, pageSize, total, onPageChange }: { page: number; pageSize: number; total: number; onPageChange: (n: number) => void }) {
  if (!total || total <= pageSize) return null;
  const totalPages = Math.ceil(total / pageSize);
  const start = page * pageSize + 1;
  const end = Math.min(total, (page + 1) * pageSize);
  return (
    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border/50 pt-3">
      <span className="text-xs text-muted-foreground">{start}–{end} of {total}</span>
      <div className="flex items-center gap-1">
        <Button variant="outline" size="sm" disabled={page === 0} onClick={() => onPageChange(page - 1)}>
          <ChevronLeft className="h-3.5 w-3.5" /> Prev
        </Button>
        <span className="px-2 text-xs text-muted-foreground tabular-nums">{page + 1} / {totalPages}</span>
        <Button variant="outline" size="sm" disabled={page >= totalPages - 1} onClick={() => onPageChange(page + 1)}>
          Next <ChevronRight className="h-3.5 w-3.5" />
        </Button>
      </div>
    </div>
  );
}

function timeAgo(iso: string) {
  if (!iso) return '—';
  const diff = Date.now() - new Date(iso).getTime();
  const s = Math.floor(diff / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h`;
  const d = Math.floor(h / 24);
  return `${d}d`;
}

function LeaderCard({ title, icon: Icon, accent, empty, children, page, pageSize, total, onPageChange }: any) {
  const arr = Array.isArray(children) ? children : [children];
  const hasItems = arr.filter(Boolean).length > 0;
  return (
    <Card className="overflow-hidden border-border/50 bg-muted/30 p-4">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Icon className={cn('h-4 w-4', accent)} />
        <h3 className="text-sm font-semibold tracking-tight">{title}</h3>
        {typeof total === 'number' && total > 0 && (
          <span className="ml-auto text-xs text-muted-foreground">{total} total</span>
        )}
      </div>
      {hasItems ? <div className="space-y-1">{children}</div> : <div className="py-6 text-center text-xs text-muted-foreground">{empty}</div>}
      {typeof page === 'number' && typeof pageSize === 'number' && typeof total === 'number' && (
        <Pager page={page} pageSize={pageSize} total={total} onPageChange={onPageChange} />
      )}
    </Card>
  );
}

function UserLink({ trade, className }: { trade: { user_id?: string | null; email?: string | null; full_name?: string | null }; className: string }) {
  const href = userDetailHref(trade.user_id, trade.email);
  const name = trade.full_name || trade.email || (trade.user_id || '').slice(0, 8);
  return href ? <Link to={href} className={className}>{name}</Link> : <span className={className}>{name}</span>;
}

function userDetailHref(userId?: string | null, email?: string | null) {
  if (!userId) return null;
  const p = new URLSearchParams({ user: userId });
  if (email) p.set('q', email);
  return `/admin/users?${p.toString()}`;
}

function LeaderRow({ rank, name, sub, value, valueTone, hint, hintTone, userId, email }: any) {
  const toneClass = (t?: string) => t === 'pos' ? 'text-gain' : t === 'neg' ? 'text-loss' : 'text-foreground';
  const href = userDetailHref(userId, email ?? (typeof sub === 'string' && sub.includes('@') ? sub : null));
  const rowClass = 'flex items-center gap-2 rounded-md px-1.5 py-2 hover:bg-muted/40';
  const content = (
    <>
      <div className={cn(
        'grid h-7 w-7 shrink-0 place-items-center rounded-full text-xs font-bold',
        rank === 1 ? 'bg-amber-500/20 text-warning'
        : rank === 2 ? 'bg-slate-400/20 text-slate-300'
        : rank === 3 ? 'bg-orange-700/20 text-warning'
        : 'bg-muted/40 text-muted-foreground',
      )}>{rank}</div>
      <div className="min-w-0 flex-1 overflow-hidden">
        <div className="truncate text-sm font-medium">{name}</div>
        {sub && <div className="truncate text-xs text-muted-foreground">{sub}</div>}
      </div>
      <div className="shrink-0 max-w-[44%] overflow-hidden text-right">
        <div className={cn('truncate text-sm font-semibold tabular-nums', toneClass(valueTone))}>{value}</div>
        {hint && <div className={cn('truncate text-[10px] tabular-nums', toneClass(hintTone) === 'text-foreground' ? 'text-muted-foreground' : toneClass(hintTone))}>{hint}</div>}
      </div>
    </>
  );
  return href ? <Link to={href} className={rowClass}>{content}</Link> : <div className={rowClass}>{content}</div>;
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
    <Card className="min-w-0 overflow-hidden p-3 sm:p-4">
      <div className="mb-3 flex items-center gap-2">
        <Icon className="h-4 w-4 text-primary" />
        <h3 className="text-sm font-semibold">{title}</h3>
      </div>
      <div className="min-w-0 w-full">{children}</div>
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
    <div className="flex flex-col items-center gap-3 sm:flex-row">
      <div className="w-full sm:w-[55%]" style={{ height: 200 }}>
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={data} dataKey="count" nameKey="label" innerRadius={45} outerRadius={75} paddingAngle={2}>
              {data.map((_, i) => <Cell key={i} fill={PALETTE[i % PALETTE.length]} stroke="hsl(var(--background))" strokeWidth={2} />)}
            </Pie>
            <Tooltip contentStyle={tooltipStyle} />
          </PieChart>
        </ResponsiveContainer>
      </div>
      <ul className="w-full flex-1 space-y-1.5 text-xs sm:w-auto">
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
