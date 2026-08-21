import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Users, Activity, MousePointerClick, Clock, TrendingUp,
  RefreshCw, BarChart3, Eye, Repeat, Smartphone, Gift,
} from 'lucide-react';
import {
  ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip,
  CartesianGrid, BarChart, Bar, PieChart as RPieChart, Pie, Cell,
} from 'recharts';
import { cn } from '@/lib/utils';

const COLORS = ['hsl(var(--primary))', 'hsl(var(--accent))', 'hsl(var(--gain))', 'hsl(var(--warning))', 'hsl(var(--loss))', '#a78bfa', '#22d3ee', '#f472b6'];

type DailyRow = { day: string; dau: number; sessions: number; page_views: number; events: number; reward_claimers?: number };
type PageRow  = { path: string; views: number; unique_users: number; avg_dwell_ms: number };
type EventRow = { event_name: string; count: number; unique_users: number };
type PlatRow  = { platform: string; sessions: number };
type AgeRow   = { bucket: string; users: number };

type Kpis = {
  window_days: number;
  generated_at: string;
  totals: {
    events: number; page_views: number; sessions: number; unique_users: number;
    dau: number; wau: number; mau: number;
    reward_claimers_today?: number;
    reward_claimers_window?: number;
    reward_claims_window?: number;
    avg_session_ms: number; median_session_ms: number;
    avg_events_per_session: number;
    bounce_rate: number;
  };
  daily: DailyRow[];
  top_pages: PageRow[];
  top_events: EventRow[];
  platforms: PlatRow[];
  age_groups?: AgeRow[];
  age_total_users?: number;
  retention: { d1: number; d7: number };
};


function fmtMs(ms: number): string {
  if (!ms || ms < 1000) return `${Math.round(ms || 0)}ms`;
  const s = ms / 1000;
  if (s < 60) return `${s.toFixed(1)}s`;
  const m = s / 60;
  if (m < 60) return `${m.toFixed(1)}m`;
  return `${(m / 60).toFixed(1)}h`;
}
function fmtNum(n: number): string {
  if (n == null || isNaN(n)) return '0';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(Math.round(n));
}
function fmtPct(p: number): string { return `${(p * 100).toFixed(1)}%`; }

function KpiCard({ icon: Icon, label, value, sub, accent }: {
  icon: any; label: string; value: string; sub?: string; accent?: string;
}) {
  return (
    <Card className="p-4 bg-card/60 backdrop-blur border-border">
      <div className="flex items-start justify-between mb-2">
        <span className="text-[11px] uppercase tracking-wider text-muted-foreground font-medium">{label}</span>
        <Icon className={cn('w-4 h-4', accent || 'text-primary')} />
      </div>
      <div className="text-2xl font-bold text-foreground tabular-nums">{value}</div>
      {sub && <div className="text-[11px] text-muted-foreground mt-1">{sub}</div>}
    </Card>
  );
}

export default function AdminAnalyticsPage() {
  const [days, setDays] = useState<number>(30);
  const [data, setData] = useState<Kpis | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  const load = async () => {
    setLoading(true); setErr(null);
    try {
      const { data, error } = await (supabase as any).rpc('admin_analytics_kpis', { p_days: days });
      if (error) throw error;
      setData(data as Kpis);
    } catch (e: any) {
      setErr(e?.message || 'Failed to load analytics');
    } finally { setLoading(false); }
  };

  useEffect(() => { load(); /* eslint-disable-next-line */ }, [days]);

  const dailyChart = useMemo(() => (data?.daily || []).map((d) => ({
    day: new Date(d.day).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
    DAU: d.dau, Sessions: d.sessions, 'Page Views': d.page_views, Events: d.events,
    'Reward Claims': d.reward_claimers ?? 0,
  })), [data]);

  const ageGroups = useMemo(() => {
    const rows = data?.age_groups || [];
    const total = rows.reduce((s, r) => s + (r.users || 0), 0) || 0;
    return rows.map((r) => ({ ...r, pct: total ? r.users / total : 0 }));
  }, [data]);
  const ageTotal = useMemo(() => ageGroups.reduce((s, r) => s + r.users, 0), [ageGroups]);


  return (
    <div className="p-4 sm:p-6 space-y-6 max-w-[1400px] mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-foreground flex items-center gap-2">
            <BarChart3 className="w-6 h-6 text-primary" />
            Product Analytics
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Engagement, retention and behavior — last <strong>{days}</strong> days.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex rounded-lg border border-border overflow-hidden">
            {[1, 7, 30, 90].map((d) => (
              <button
                key={d}
                onClick={() => setDays(d)}
                className={cn(
                  'px-3 py-1.5 text-xs font-medium transition-colors',
                  days === d ? 'bg-primary text-primary-foreground' : 'bg-card hover:bg-muted text-muted-foreground'
                )}
              >{d}d</button>
            ))}
          </div>
          <Button variant="outline" size="sm" onClick={load} disabled={loading}>
            <RefreshCw className={cn('w-3.5 h-3.5 mr-1.5', loading && 'animate-spin')} />
            Refresh
          </Button>
        </div>
      </div>

      {err && (
        <Card className="p-4 border-destructive/40 bg-destructive/5 text-destructive text-sm">{err}</Card>
      )}

      {!data && loading && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {Array.from({ length: 8 }).map((_, i) => (
            <Card key={i} className="p-4 h-24 animate-pulse bg-muted/40" />
          ))}
        </div>
      )}

      {data && (
        <>
          {/* Top KPI row */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <KpiCard icon={Users} label="DAU" value={fmtNum(data.totals.dau)} sub="Opened / used the app today" />
            <KpiCard icon={Users} label="WAU" value={fmtNum(data.totals.wau)} sub="7-day active users" />
            <KpiCard icon={Users} label="MAU" value={fmtNum(data.totals.mau)} sub="30-day active users" />
            <KpiCard icon={Gift} label="Reward Claimers" value={fmtNum(data.totals.reward_claimers_today ?? 0)} sub="Claimed daily reward today" accent="text-warning" />

            <KpiCard icon={TrendingUp} label="Stickiness" value={data.totals.mau ? fmtPct(data.totals.dau / data.totals.mau) : '0%'} sub="DAU / MAU" accent="text-gain" />
            <KpiCard icon={Activity} label="Sessions" value={fmtNum(data.totals.sessions)} sub={`${fmtNum(data.totals.avg_events_per_session)} events / session`} />
            <KpiCard icon={Eye} label="Page Views" value={fmtNum(data.totals.page_views)} sub={`${fmtNum(data.totals.events)} total events`} />
            <KpiCard icon={Clock} label="Avg Session" value={fmtMs(data.totals.avg_session_ms)} sub={`Median ${fmtMs(data.totals.median_session_ms)}`} accent="text-accent" />
            <KpiCard icon={MousePointerClick} label="Bounce Rate" value={fmtPct(data.totals.bounce_rate)} sub="Single-page sessions" accent="text-warning" />
            <KpiCard icon={Gift} label={`Claimers (${days}d)`} value={fmtNum(data.totals.reward_claimers_window ?? 0)} sub="Unique reward claimers in window" accent="text-warning" />
          </div>

          {/* Retention */}
          <div className="grid grid-cols-2 gap-3">
            <KpiCard icon={Repeat} label="D1 Retention" value={fmtPct(data.retention.d1)} sub="Users active next day" accent="text-gain" />
            <KpiCard icon={Repeat} label="D7 Retention" value={fmtPct(data.retention.d7)} sub="Users active after 7 days" accent="text-gain" />
          </div>

          {/* Age groups */}
          <Card className="p-4 bg-card/60 backdrop-blur border-border">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-semibold text-foreground flex items-center gap-2">
                <Users className="w-4 h-4 text-primary" /> Users by age group
              </h2>
              <Badge variant="outline" className="text-[10px]">{fmtNum(ageTotal)} profiles</Badge>
            </div>
            {!ageGroups.length ? (
              <div className="text-sm text-muted-foreground py-6 text-center">No profile age data yet.</div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-center">
                <ResponsiveContainer width="100%" height={220}>
                  <RPieChart>
                    <Pie data={ageGroups} dataKey="users" nameKey="bucket" innerRadius={45} outerRadius={80} paddingAngle={2}>
                      {ageGroups.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
                    </Pie>
                    <Tooltip contentStyle={{ background: 'hsl(var(--card))', border: '1px solid hsl(var(--border))', borderRadius: 8, fontSize: 12 }} />
                  </RPieChart>
                </ResponsiveContainer>
                <div className="space-y-2">
                  {ageGroups.map((r, i) => (
                    <div key={r.bucket} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="flex items-center gap-2 text-muted-foreground">
                          <span className="w-2 h-2 rounded-full" style={{ background: COLORS[i % COLORS.length] }} />
                          {r.bucket}
                        </span>
                        <span className="tabular-nums text-foreground">
                          {fmtNum(r.users)} <span className="text-muted-foreground">({fmtPct(r.pct)})</span>
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-muted overflow-hidden">
                        <div className="h-full rounded-full" style={{ width: `${Math.max(2, r.pct * 100)}%`, background: COLORS[i % COLORS.length] }} />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </Card>


          {/* Time series */}
          <Card className="p-4 bg-card/60 backdrop-blur border-border">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-semibold text-foreground">Activity over time</h2>
              <Badge variant="outline" className="text-[10px]">{dailyChart.length} days</Badge>
            </div>
            <ResponsiveContainer width="100%" height={280}>
              <AreaChart data={dailyChart}>
                <defs>
                  <linearGradient id="gDau" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="hsl(var(--primary))" stopOpacity={0.4} />
                    <stop offset="100%" stopColor="hsl(var(--primary))" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="gSes" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="hsl(var(--accent))" stopOpacity={0.4} />
                    <stop offset="100%" stopColor="hsl(var(--accent))" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                <XAxis dataKey="day" stroke="hsl(var(--muted-foreground))" fontSize={11} />
                <YAxis stroke="hsl(var(--muted-foreground))" fontSize={11} />
                <Tooltip contentStyle={{ background: 'hsl(var(--card))', border: '1px solid hsl(var(--border))', borderRadius: 8, fontSize: 12 }} />
                <Area type="monotone" dataKey="DAU" stroke="hsl(var(--primary))" fill="url(#gDau)" strokeWidth={2} />
                <Area type="monotone" dataKey="Sessions" stroke="hsl(var(--accent))" fill="url(#gSes)" strokeWidth={2} />
                <Area type="monotone" dataKey="Page Views" stroke="hsl(var(--gain))" fillOpacity={0} strokeWidth={2} />
                <Area type="monotone" dataKey="Reward Claims" stroke="hsl(var(--warning))" fillOpacity={0} strokeWidth={2} strokeDasharray="4 3" />
              </AreaChart>
            </ResponsiveContainer>
          </Card>

          {/* Top pages + Platforms */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
            <Card className="p-4 bg-card/60 backdrop-blur border-border lg:col-span-2">
              <h2 className="text-sm font-semibold text-foreground mb-3 flex items-center gap-2">
                <Eye className="w-4 h-4 text-primary" /> Top Pages
              </h2>
              {(!data.top_pages.length) ? (
                <div className="text-sm text-muted-foreground py-6 text-center">No page views yet.</div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-[11px] uppercase tracking-wider text-muted-foreground border-b border-border">
                        <th className="text-left py-2 font-medium">Path</th>
                        <th className="text-right py-2 font-medium">Views</th>
                        <th className="text-right py-2 font-medium">Users</th>
                        <th className="text-right py-2 font-medium">Avg Time</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.top_pages.map((p, i) => (
                        <tr key={i} className="border-b border-border/40 hover:bg-muted/30">
                          <td className="py-2 font-mono text-xs text-foreground truncate max-w-[260px]">{p.path || '/'}</td>
                          <td className="py-2 text-right tabular-nums text-foreground">{fmtNum(p.views)}</td>
                          <td className="py-2 text-right tabular-nums text-muted-foreground">{fmtNum(p.unique_users)}</td>
                          <td className="py-2 text-right tabular-nums text-accent">{fmtMs(p.avg_dwell_ms)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>

            <Card className="p-4 bg-card/60 backdrop-blur border-border">
              <h2 className="text-sm font-semibold text-foreground mb-3 flex items-center gap-2">
                <Smartphone className="w-4 h-4 text-primary" /> Platforms
              </h2>
              {(!data.platforms.length) ? (
                <div className="text-sm text-muted-foreground py-6 text-center">No data.</div>
              ) : (
                <ResponsiveContainer width="100%" height={220}>
                  <RPieChart>
                    <Pie
                      data={data.platforms}
                      dataKey="sessions"
                      nameKey="platform"
                      innerRadius={45}
                      outerRadius={80}
                      paddingAngle={2}
                    >
                      {data.platforms.map((_, i) => (
                        <Cell key={i} fill={COLORS[i % COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip contentStyle={{ background: 'hsl(var(--card))', border: '1px solid hsl(var(--border))', borderRadius: 8, fontSize: 12 }} />
                  </RPieChart>
                </ResponsiveContainer>
              )}
              <div className="space-y-1 mt-2">
                {data.platforms.map((p, i) => (
                  <div key={i} className="flex items-center justify-between text-xs">
                    <span className="flex items-center gap-2 text-muted-foreground">
                      <span className="w-2 h-2 rounded-full" style={{ background: COLORS[i % COLORS.length] }} />
                      {p.platform}
                    </span>
                    <span className="tabular-nums text-foreground">{fmtNum(p.sessions)}</span>
                  </div>
                ))}
              </div>
            </Card>
          </div>

          {/* Top events */}
          <Card className="p-4 bg-card/60 backdrop-blur border-border">
            <h2 className="text-sm font-semibold text-foreground mb-3 flex items-center gap-2">
              <MousePointerClick className="w-4 h-4 text-primary" /> Top Events
            </h2>
            {(!data.top_events.length) ? (
              <div className="text-sm text-muted-foreground py-6 text-center">
                No custom events tracked yet. Call <code className="text-xs">trackEvent('name', {})</code> from anywhere in the app.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height={Math.max(220, data.top_events.length * 28)}>
                <BarChart data={data.top_events} layout="vertical" margin={{ left: 100 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                  <XAxis type="number" stroke="hsl(var(--muted-foreground))" fontSize={11} />
                  <YAxis dataKey="event_name" type="category" stroke="hsl(var(--muted-foreground))" fontSize={11} width={140} />
                  <Tooltip contentStyle={{ background: 'hsl(var(--card))', border: '1px solid hsl(var(--border))', borderRadius: 8, fontSize: 12 }} />
                  <Bar dataKey="count" fill="hsl(var(--primary))" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </Card>

          <p className="text-[11px] text-muted-foreground text-center">
            Generated {new Date(data.generated_at).toLocaleString('en-GB')} · Window {data.window_days}d
          </p>
        </>
      )}
    </div>
  );
}
