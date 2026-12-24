import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { AdminError, AdminPageHeader, RefreshButton } from '@/components/admin/AdminPage';
import { useAdminList } from '@/components/admin/useAdminList';
import { Card } from '@/components/ui/card';
import { supabase } from '@/integrations/supabase/client';
import { errorMessage } from '@/lib/adminRequests';
import { cn } from '@/lib/utils';

type Active = { active_5m: number; active_1h: number; active_24h: number; total: number };
type Reach = { tokens: number; users: number; broadcasts_24h: number };
type Ai = { totals: { calls: number; tokens: number; errors: number; avg_latency_ms: number }; by_function: { function_name: string; calls: number; errors: number }[] };
type Run = { id: string; started_at: string; status: string; pending_count: number; filled_count: number; failed_count: number; error_count: number; error: string | null };
type Level = 'good' | 'warn' | 'bad' | 'unknown';

const REFRESH_MS = 60_000;
/** Order filling is scheduled every 5 minutes; a longer silence means it has stopped. */
const RUN_LATE_MIN = 15;
const AI_DAY = { _days: 1 };
const count = (n?: number | null) => (n == null ? '—' : n.toLocaleString('en-IN'));
const ago = (minutes: number) => (minutes < 1 ? 'just now' : minutes < 60 ? `${Math.floor(minutes)} min ago` : minutes < 1440 ? `${Math.floor(minutes / 60)} h ago` : `${Math.floor(minutes / 1440)} days ago`);

export default function AdminHealthPage() {
  const active = useAdminList<Active>('admin_active_users_stats');
  const reach = useAdminList<Reach>('admin_push_reach');
  const ai = useAdminList<Ai>('admin_ai_usage_summary', AI_DAY);
  const [runs, setRuns] = useState<Run[] | null>(null);
  const [runsError, setRunsError] = useState<string | null>(null);
  const [runsLoading, setRunsLoading] = useState(true);
  const [now, setNow] = useState(() => Date.now());

  const loadRuns = useCallback(async () => {
    setRunsLoading(true);
    const { data, error } = await supabase.from('order_execution_runs')
      .select('id,started_at,status,pending_count,filled_count,failed_count,error_count,error')
      .gte('started_at', new Date(Date.now() - 864e5).toISOString()).order('started_at', { ascending: false }).limit(500);
    if (error) setRunsError(errorMessage(error)); else { setRuns(data as Run[]); setRunsError(null); }
    setNow(Date.now());
    setRunsLoading(false);
  }, []);
  const { load: loadActive } = active; const { load: loadReach } = reach; const { load: loadAi } = ai;
  const refresh = useCallback(() => { void loadActive(); void loadReach(); void loadAi(); void loadRuns(); }, [loadActive, loadReach, loadAi, loadRuns]);
  useEffect(() => { void loadRuns(); }, [loadRuns]);
  useEffect(() => {
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') refresh(); }, REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [refresh]);

  const last = runs?.[0];
  const silent = last ? (now - Date.parse(last.started_at)) / 60_000 : Infinity;
  const withErrors = runs?.filter((r) => r.error_count > 0 || r.failed_count > 0 || r.status === 'failed').length ?? 0;
  const filled = runs?.reduce((sum, r) => sum + r.filled_count, 0) ?? 0;
  const t = ai.data?.totals;
  const aiRate = t?.calls ? (t.errors / t.calls) * 100 : 0;

  return (
    <div className="space-y-4">
      <AdminPageHeader title="System health" description="What ran in the last 24 hours. Updates every minute while this page is open.">
        <RefreshButton onClick={refresh} loading={active.loading || reach.loading || ai.loading || runsLoading} />
      </AdminPageHeader>
      <AdminError message={active.error ?? reach.error ?? ai.error ?? runsError} onRetry={refresh} />

      <div className="grid gap-3 sm:grid-cols-3">
        <Status title="Order filling" level={!runs ? 'unknown' : silent > RUN_LATE_MIN ? 'bad' : last?.status === 'failed' ? 'bad' : withErrors ? 'warn' : 'good'}
          value={!runs ? '—' : !last ? 'Did not run' : silent > RUN_LATE_MIN ? 'Stopped' : last.status === 'failed' ? 'Last run failed' : withErrors ? 'Runs with errors' : 'Works'}>
          {last ? `Last run ${ago(silent)}. ${count(filled)} orders filled. ${count(withErrors)} of ${count(runs?.length)} runs had errors.` : runs && 'No run in the last 24 hours.'}
          {withErrors > 0 && <> <Link to="/admin/diagnostics" className="text-primary hover:underline">See the orders</Link></>}
        </Status>
        <Status title="AI features" level={!t ? 'unknown' : aiRate > 10 ? 'bad' : aiRate > 0 ? 'warn' : 'good'} value={!t ? '—' : !t.calls ? 'Not used' : aiRate ? `${aiRate.toFixed(1)}% not successful` : 'Works'}>
          {t && (t.calls ? `${count(t.calls)} requests, ${(t.avg_latency_ms / 1000).toFixed(1)} s on average.` : 'No request in the last 24 hours.')}
        </Status>
        <Status title="Push notifications" level={!reach.data ? 'unknown' : reach.data.tokens ? 'good' : 'warn'} value={reach.data ? `${count(reach.data.users)} users` : '—'}>
          {reach.data && `${count(reach.data.tokens)} devices can receive them. ${count(reach.data.broadcasts_24h)} sent to everyone today.`}
        </Status>
      </div>

      <Card className="border-border/50 bg-muted/30 p-4">
        <h2 className="mb-3 text-sm font-semibold">Users in the app</h2>
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {([['Last 5 minutes', active.data?.active_5m], ['Last hour', active.data?.active_1h], ['Last 24 hours', active.data?.active_24h], ['All accounts', active.data?.total]] as const).map(([label, value]) => (
            <div key={label}><dt className="text-xs text-muted-foreground">{label}</dt><dd className="mt-0.5 text-xl font-semibold tabular-nums">{count(value)}</dd></div>
          ))}
        </dl>
      </Card>

      <Card className="border-border/50 bg-muted/30">
        <h2 className="px-4 pt-4 text-sm font-semibold">Latest order runs</h2>
        {!runs?.length ? <p className="p-8 text-center text-sm text-muted-foreground">{runsLoading ? 'Loading…' : runsError ? 'Could not load the runs.' : 'No run in the last 24 hours.'}</p> : (
          <ul className="mt-2 divide-y divide-border/50">
            {runs.slice(0, 10).map((r) => (
              <li key={r.id} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 px-4 py-2.5 text-xs">
                <span className="font-medium tabular-nums">{new Date(r.started_at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</span>
                <span className="text-muted-foreground">{r.pending_count} waiting, {r.filled_count} filled{r.failed_count > 0 && `, ${r.failed_count} failed`}{r.error_count > 0 && <span className="text-warning">, {r.error_count} without a price or with an error</span>}</span>
                {r.error && <span className="basis-full break-words text-destructive">{r.error}</span>}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

function Status({ title, value, level, children }: { title: string; value: string; level: Level; children?: ReactNode }) {
  return (
    <Card className="border-border/50 bg-muted/30 p-4">
      <h2 className="text-xs text-muted-foreground">{title}</h2>
      <p className={cn('mt-1 text-lg font-semibold', { good: 'text-gain', warn: 'text-warning', bad: 'text-destructive', unknown: '' }[level])}>{value}</p>
      <p className="mt-1 text-xs text-muted-foreground">{children}</p>
    </Card>
  );
}
