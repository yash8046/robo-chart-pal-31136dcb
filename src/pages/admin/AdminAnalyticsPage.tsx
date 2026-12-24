import { useMemo, useState } from 'react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AdminError, AdminPageHeader, RefreshButton } from '@/components/admin/AdminPage';
import { useAdminList } from '@/components/admin/useAdminList';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';

type Daily = { day: string; dau: number; sessions: number; page_views: number; reward_claimers?: number };
type Kpis = {
  window_days: number; generated_at: string;
  totals: {
    events: number; page_views: number; sessions: number; dau: number; wau: number; mau: number;
    reward_claimers_today?: number; reward_claimers_window?: number;
    avg_session_ms: number; median_session_ms: number; avg_events_per_session: number; bounce_rate: number;
  };
  daily: Daily[];
  top_pages: { path: string; views: number; unique_users: number; avg_dwell_ms: number }[];
  top_events: { event_name: string; count: number; unique_users: number }[];
  platforms: { platform: string; sessions: number }[];
  age_groups?: { bucket: string; users: number }[];
  retention: { d1: number | null; d7: number | null };
};

const RANGES: [days: number, label: string][] = [[1, 'Today'], [7, '7 days'], [30, '30 days'], [90, '90 days']];
const SERIES = [['dau', 'Active users'], ['sessions', 'Sessions'], ['page_views', 'Page views'], ['reward_claimers', 'Reward claims']] as const;
const PLATFORM: Record<string, string> = { android: 'Android', ios: 'iOS', web: 'Website' };

const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });
const short = (n?: number | null) => (n == null ? '—' : compact.format(n));
const percent = (n?: number | null) => (n == null ? '—' : `${(n * 100).toFixed(1)}%`);
const time = (ms?: number | null) => {
  if (ms == null) return '—';
  const s = ms / 1000;
  return s < 60 ? `${Math.round(s)} s` : s < 3600 ? `${(s / 60).toFixed(1)} min` : `${(s / 3600).toFixed(1)} h`;
};
const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

export default function AdminAnalyticsPage() {
  const [days, setDays] = useState(30);
  const [series, setSeries] = useState<typeof SERIES[number][0]>('dau');
  const { data, loading, error, load } = useAdminList<Kpis>('admin_analytics_kpis', { p_days: days });
  const daily = useMemo(() => data?.daily.map((d) => ({ day: day(d.day), value: d[series] ?? 0 })) ?? [], [data, series]);
  const label = SERIES.find(([key]) => key === series)![1];

  const t = data?.totals;
  const tiles: [label: string, value: string, hint?: string][] = [
    ['Active today', short(t?.dau)], ['Active in 7 days', short(t?.wau)], ['Active in 30 days', short(t?.mau)],
    ['Come back daily', t?.mau ? percent(t.dau / t.mau) : '—', 'Today compared with 30 days'],
    ['Return next day', percent(data?.retention.d1)], ['Return after 7 days', percent(data?.retention.d7)],
    ['Sessions', short(t?.sessions), t && `${short(t.avg_events_per_session)} actions each`],
    ['Page views', short(t?.page_views)],
    ['Time per session', time(t?.avg_session_ms), t && `Half are under ${time(t.median_session_ms)}`],
    ['Left after one page', percent(t?.bounce_rate)],
    ['Claimed a reward today', short(t?.reward_claimers_today)], ['Claimed in this period', short(t?.reward_claimers_window)],
  ];

  return (
    <div className="space-y-4">
      <AdminPageHeader title="Analytics" description="How people use the app and whether they come back.">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Period">
          {RANGES.map(([value, text]) => <Button key={value} size="sm" variant={days === value ? 'secondary' : 'outline'} aria-pressed={days === value} onClick={() => setDays(value)}>{text}</Button>)}
        </div>
        <RefreshButton onClick={load} loading={loading} />
      </AdminPageHeader>
      <AdminError message={error} onRetry={load} />

      <div className={cn('space-y-4', loading && 'opacity-60')} aria-busy={loading}>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {tiles.map(([name, value, hint]) => <Card key={name} className="border-border/50 bg-muted/30 p-3"><div className="text-xs text-muted-foreground">{name}</div><div className="mt-1 text-xl font-semibold tabular-nums">{value}</div>{hint && <div className="text-[11px] text-muted-foreground">{hint}</div>}</Card>)}
        </div>

        {data && <>
          <Card className="border-border/50 bg-muted/30 p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold">{label} per day</h2>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="What the chart shows">
                {SERIES.map(([key, text]) => <Button key={key} size="sm" variant={series === key ? 'secondary' : 'ghost'} aria-pressed={series === key} onClick={() => setSeries(key)}>{text}</Button>)}
              </div>
            </div>
            <ResponsiveContainer width="100%" height={260}>
              <AreaChart data={daily} margin={{ left: -16, right: 8 }}>
                <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
                <XAxis dataKey="day" stroke="hsl(var(--muted-foreground))" fontSize={11} tickLine={false} axisLine={false} minTickGap={24} />
                <YAxis stroke="hsl(var(--muted-foreground))" fontSize={11} tickLine={false} axisLine={false} allowDecimals={false} tickFormatter={(v: number) => compact.format(v)} />
                <Tooltip formatter={(v: number) => [v.toLocaleString('en-IN'), label]} contentStyle={{ background: 'hsl(var(--card))', border: '1px solid hsl(var(--border))', borderRadius: 8, fontSize: 12 }} />
                <Area type="monotone" dataKey="value" stroke="hsl(var(--primary))" fill="hsl(var(--primary))" fillOpacity={0.12} strokeWidth={2} isAnimationActive={false} />
              </AreaChart>
            </ResponsiveContainer>
          </Card>

          <div className="grid gap-4 md:grid-cols-2">
            <Bars title="Sessions by platform" empty="No sessions in this period." rows={data.platforms.map((p) => ({ name: PLATFORM[p.platform] ?? p.platform, value: p.sessions }))} />
            <Bars title="Users by age" empty="Nobody gave an age yet." rows={(data.age_groups ?? []).map((a) => ({ name: a.bucket, value: a.users }))} />
            <Bars title="Most opened pages" empty="No page views in this period." rows={data.top_pages.map((p) => ({ name: p.path || '/', value: p.views, hint: `${short(p.unique_users)} users, ${time(p.avg_dwell_ms)} each` }))} />
            <Bars title="Most common actions" empty="No other actions recorded in this period." rows={data.top_events.map((e) => ({ name: e.event_name.replace(/_/g, ' '), value: e.count, hint: `${short(e.unique_users)} users` }))} />
          </div>
          <p className="text-xs text-muted-foreground">Updated {new Date(data.generated_at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}</p>
        </>}
      </div>
    </div>
  );
}

function Bars({ title, rows, empty }: { title: string; empty: string; rows: { name: string; value: number; hint?: string }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <Card className="border-border/50 bg-muted/30 p-4">
      <h2 className="mb-3 text-sm font-semibold">{title}</h2>
      {rows.length === 0 ? <p className="py-6 text-center text-sm text-muted-foreground">{empty}</p> : (
        <ul className="space-y-3">
          {rows.map((r) => (
            <li key={r.name} className="text-xs">
              <div className="flex justify-between gap-3"><span className="min-w-0 break-words">{r.name}{r.hint && <span className="ml-2 text-muted-foreground">{r.hint}</span>}</span><span className="shrink-0 font-medium tabular-nums">{r.value.toLocaleString('en-IN')}</span></div>
              <div className="mt-1 h-1.5 rounded-full bg-muted/60"><div className="h-full rounded-full bg-primary" style={{ width: `${(r.value / max) * 100}%` }} /></div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
