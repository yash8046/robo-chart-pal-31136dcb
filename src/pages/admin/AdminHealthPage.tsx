import { useEffect, useState, useCallback } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { RefreshCw, Activity, Database, Zap, Bell, AlertCircle, CheckCircle2, Users } from 'lucide-react';
import { cn } from '@/lib/utils';

interface FnUsage {
  function_name: string;
  total: number;
  success: number;
  errors: number;
  avg_latency: number;
}

interface RunSummary {
  id: string;
  started_at: string;
  finished_at: string | null;
  status: string;
  pending_count: number;
  triggered_count: number;
  filled_count: number;
  failed_count: number;
  error_count: number;
  source: string;
  error: string | null;
}

const since24h = () => new Date(Date.now() - 24 * 3600 * 1000).toISOString();

export default function AdminHealthPage() {
  const [loading, setLoading] = useState(true);
  const [fnUsage, setFnUsage] = useState<FnUsage[]>([]);
  const [runs, setRuns] = useState<RunSummary[]>([]);
  const [broadcastCount, setBroadcastCount] = useState(0);
  const [tokenCount, setTokenCount] = useState(0);
  const [aiTotals, setAiTotals] = useState({ total: 0, errors: 0, tokens: 0 });
  const [cronTotals, setCronTotals] = useState({ total: 0, filled: 0, errors: 0 });
  const [activeUsers, setActiveUsers] = useState<{ active_5m: number; active_1h: number; active_24h: number; total: number } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);


  const load = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const cutoff = since24h();

      const [aiRes, runRes, runs24hRes, bcRes, tokRes, activeRes] = await Promise.all([
        supabase
          .from('ai_usage')
          .select('function_name,status,latency_ms,total_tokens')
          .gte('created_at', cutoff)
          .limit(2000),
        supabase
          .from('order_execution_runs')
          .select('id,started_at,finished_at,status,pending_count,triggered_count,filled_count,failed_count,error_count,source,error')
          .order('started_at', { ascending: false })
          .limit(10),
        supabase
          .from('order_execution_runs')
          .select('id,status,error_count,filled_count,triggered_count', { count: 'exact' })
          .gte('started_at', cutoff)
          .limit(5000),
        supabase
          .from('broadcast_notifications')
          .select('id', { count: 'exact', head: true })
          .gte('created_at', cutoff),
        supabase
          .from('device_tokens')
          .select('id', { count: 'exact', head: true }),
        (supabase as any).rpc('admin_active_users_stats'),
      ]);


      if (aiRes.error) throw aiRes.error;
      if (runRes.error) throw runRes.error;

      // Aggregate ai_usage by function
      const map = new Map<string, FnUsage>();
      let total = 0, errors = 0, tokens = 0;
      for (const r of (aiRes.data || [])) {
        const fn = r.function_name || 'unknown';
        const cur = map.get(fn) || { function_name: fn, total: 0, success: 0, errors: 0, avg_latency: 0 };
        cur.total += 1;
        if (r.status === 'success') cur.success += 1;
        else cur.errors += 1;
        cur.avg_latency += r.latency_ms || 0;
        map.set(fn, cur);
        total += 1;
        if (r.status !== 'success') errors += 1;
        tokens += r.total_tokens || 0;
      }
      const aggregated = Array.from(map.values())
        .map((f) => ({ ...f, avg_latency: f.total ? Math.round(f.avg_latency / f.total) : 0 }))
        .sort((a, b) => b.total - a.total);

      setFnUsage(aggregated);
      setAiTotals({ total, errors, tokens });
      setRuns((runRes.data as RunSummary[]) || []);

      // Aggregate cron edge function activity from order_execution_runs (real backend work)
      const cronRows = (runs24hRes.data as Array<{ status: string; error_count: number; filled_count: number }>) || [];
      const cronTotal = runs24hRes.count ?? cronRows.length;
      const cronFilled = cronRows.reduce((sum, r) => sum + (r.filled_count || 0), 0);
      const cronErrors = cronRows.reduce(
        (sum, r) => sum + (r.error_count || 0) + (r.status === 'failed' ? 1 : 0),
        0,
      );
      setCronTotals({ total: cronTotal, filled: cronFilled, errors: cronErrors });

      setBroadcastCount(bcRes.count || 0);
      setTokenCount(tokRes.count || 0);
      if (!activeRes?.error && activeRes?.data) {
        setActiveUsers(activeRes.data as any);
      }
      setUpdatedAt(new Date());

    } catch (e: any) {
      setErrorMsg(e?.message || 'Failed to load health metrics');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(load, 30_000);
    return () => clearInterval(t);
  }, [load]);

  const dbHealthy = !errorMsg;
  const edgeErrorRate = aiTotals.total > 0 ? (aiTotals.errors / aiTotals.total) * 100 : 0;
  const edgeHealthy = edgeErrorRate < 10;
  const lastRun = runs[0];
  const ordersHealthy = !lastRun || lastRun.status !== 'failed';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">System Health</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Live operational metrics · last 24h{updatedAt ? ` · updated ${updatedAt.toLocaleTimeString()}` : ''}
          </p>
        </div>
        <Button onClick={load} variant="outline" size="sm" disabled={loading}>
          <RefreshCw className={cn('h-4 w-4', loading && 'animate-spin')} /> Refresh
        </Button>
      </div>

      {errorMsg && (
        <Card className="border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">
          <div className="flex items-center gap-2"><AlertCircle className="h-4 w-4" />{errorMsg}</div>
        </Card>
      )}

      {/* Active users (realtime) */}
      <Card className="p-4">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-primary" />
            <h2 className="text-sm font-semibold">Active Users</h2>
            <span className="inline-flex items-center gap-1 text-[10px] text-emerald-500">
              <span className="relative flex h-1.5 w-1.5">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-500 opacity-75" />
                <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-emerald-500" />
              </span>
              live · 30s
            </span>
          </div>
          <Badge variant="outline" className="text-xs">
            {(activeUsers?.total ?? 0).toLocaleString('en-GB')} total
          </Badge>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <ActiveStat label="Right now (5m)" value={activeUsers?.active_5m ?? 0} tone="green" />
          <ActiveStat label="Last hour" value={activeUsers?.active_1h ?? 0} tone="blue" />
          <ActiveStat label="Last 24 hours" value={activeUsers?.active_24h ?? 0} tone="violet" />
        </div>
        <p className="mt-3 text-[11px] text-muted-foreground">
          Counts unique accounts whose last sign-in falls within each window.
        </p>
      </Card>

      {/* Top status grid */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatusCard
          icon={Database}
          title="Database"
          value={dbHealthy ? 'Operational' : 'Degraded'}
          healthy={dbHealthy}
          sub={`${tokenCount.toLocaleString('en-GB')} push tokens registered`}
        />
        <StatusCard
          icon={Zap}
          title="Edge Functions (Cron)"
          value={`${cronTotals.total.toLocaleString('en-GB')} runs`}
          healthy={cronTotals.errors === 0}
          sub={`${cronTotals.filled} orders filled · ${cronTotals.errors} errors`}
        />
        <StatusCard
          icon={Activity}
          title="AI Gateway"
          value={aiTotals.total === 0 ? 'Idle' : `${edgeErrorRate.toFixed(1)}% errors`}
          healthy={edgeHealthy}
          sub={`${aiTotals.total.toLocaleString('en-GB')} calls · ${aiTotals.tokens.toLocaleString('en-GB')} tokens`}
        />

        <StatusCard
          icon={Bell}
          title="Push Broadcasts"
          value={`${broadcastCount} sent`}
          healthy={true}
          sub="Last 24 hours"
        />
      </div>

      {/* AI function breakdown (Lovable AI gateway only) */}
      <Card className="p-4">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-semibold">AI Function Activity (24h)</h2>
          <Badge variant="outline" className="text-xs">{fnUsage.length} active</Badge>
        </div>
        {fnUsage.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            No AI calls in the last 24 hours. Scheduled edge function activity (limit orders, notifications, etc.) is shown above and in the runs list below.
          </p>

        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-border text-left text-muted-foreground">
                  <th className="py-2 pr-4 font-medium">Function</th>
                  <th className="py-2 pr-4 font-medium">Calls</th>
                  <th className="py-2 pr-4 font-medium">Success</th>
                  <th className="py-2 pr-4 font-medium">Errors</th>
                  <th className="py-2 pr-4 font-medium">Error %</th>
                  <th className="py-2 pr-4 font-medium">Avg ms</th>
                </tr>
              </thead>
              <tbody>
                {fnUsage.map((f) => {
                  const errPct = f.total ? (f.errors / f.total) * 100 : 0;
                  return (
                    <tr key={f.function_name} className="border-b border-border/50 last:border-0">
                      <td className="py-2 pr-4 font-mono text-foreground">{f.function_name}</td>
                      <td className="py-2 pr-4">{f.total}</td>
                      <td className="py-2 pr-4 text-emerald-500">{f.success}</td>
                      <td className={cn('py-2 pr-4', f.errors > 0 ? 'text-destructive' : 'text-muted-foreground')}>{f.errors}</td>
                      <td className={cn('py-2 pr-4', errPct > 10 ? 'text-destructive' : errPct > 0 ? 'text-amber-500' : 'text-muted-foreground')}>
                        {errPct.toFixed(1)}%
                      </td>
                      <td className="py-2 pr-4 text-muted-foreground">{f.avg_latency}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Recent order execution runs */}
      <Card className="p-4">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-semibold">Recent Order Execution Runs</h2>
          <Badge variant="outline" className="text-xs">last 10</Badge>
        </div>
        {runs.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">No execution runs recorded yet.</p>
        ) : (
          <div className="space-y-2">
            {runs.map((r) => {
              const ok = r.status === 'success' || r.status === 'completed';
              return (
                <div key={r.id} className="flex flex-wrap items-center gap-3 rounded-md border border-border bg-muted/20 p-3 text-xs">
                  {ok ? <CheckCircle2 className="h-4 w-4 text-emerald-500" /> : <AlertCircle className="h-4 w-4 text-amber-500" />}
                  <div className="flex-1">
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-foreground">{new Date(r.started_at).toLocaleString('en-GB')}</span>
                      <Badge variant="outline" className="h-4 px-1.5 text-[10px]">{r.source}</Badge>
                      <Badge variant="outline" className={cn('h-4 px-1.5 text-[10px]', ok ? 'text-emerald-500' : 'text-amber-500')}>{r.status}</Badge>
                    </div>
                    <div className="mt-1 text-muted-foreground">
                      pending {r.pending_count} · triggered {r.triggered_count} · filled {r.filled_count} · failed {r.failed_count} · errors {r.error_count}
                    </div>
                    {r.error && <div className="mt-1 truncate text-destructive">{r.error}</div>}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>
    </div>
  );
}

function StatusCard({ icon: Icon, title, value, healthy, sub }: {
  icon: any; title: string; value: string; healthy: boolean; sub: string;
}) {
  return (
    <Card className="p-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Icon className="h-3.5 w-3.5" /> {title}
        </div>
        <span className={cn('h-2 w-2 rounded-full', healthy ? 'bg-emerald-500' : 'bg-amber-500')} />
      </div>
      <div className={cn('mt-2 text-lg font-semibold capitalize', healthy ? 'text-foreground' : 'text-amber-500')}>{value}</div>
      <div className="mt-1 text-xs text-muted-foreground">{sub}</div>
    </Card>
  );
}

function ActiveStat({ label, value, tone }: { label: string; value: number; tone: 'green' | 'blue' | 'violet' }) {
  const toneClass =
    tone === 'green' ? 'text-emerald-500' : tone === 'blue' ? 'text-sky-500' : 'text-violet-500';
  return (
    <div className="rounded-md border border-border bg-muted/20 p-3">
      <div className="text-[11px] uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className={cn('mt-1 text-2xl font-semibold tabular-nums', toneClass)}>
        {value.toLocaleString('en-GB')}
      </div>
    </div>
  );
}
