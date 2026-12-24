import type { ReactNode } from 'react';
import { AdminError, AdminPageHeader, RefreshButton } from '@/components/admin/AdminPage';
import { describeSchedule } from '@/components/admin/cronSchedule';
import { useAdminList } from '@/components/admin/useAdminList';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';

type Problem = { error?: string };
type Diagnostics = {
  generated_at: string;
  orders: Record<string, number | string | null>;
  cron_jobs: ({ jobid: number; jobname: string; schedule: string; active: boolean } & Problem)[];
  cron_recent_runs: ({ jobid: number; status: string; return_message: string; start_time: string } & Problem)[];
  http_recent: ({ status_code: number | null; created: string; timed_out: boolean | null; error_msg: string | null; content: string } & Problem)[];
  duplicate_tokens: ({ token_prefix: string; users: number; platforms: string[] } & Problem)[];
};
type Waiting = { symbol: string; orders: number; users: number; oldest: string; problem: string | null };

const STATES = [['pending', 'Waiting'], ['open', 'Active'], ['executing', 'Being filled'], ['filled', 'Filled'], ['failed', 'Failed']] as const;
const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export default function AdminDiagnosticsPage() {
  const waiting = useAdminList<Waiting[]>('admin_waiting_orders');
  const { data, loading, error, load } = useAdminList<Diagnostics>('get_order_system_diagnostics');
  const refresh = () => { void waiting.load(); void load(); };
  const failedJobs = data?.cron_recent_runs.filter((r) => r.error || r.status === 'failed');
  // Scheduled calls stop listening after a few seconds while the job keeps running, so a missing answer is no failure.
  const failedCalls = data?.http_recent.filter((r) => r.error || (r.status_code ?? 0) >= 400);

  return (
    <div className="space-y-4">
      <AdminPageHeader title="Order diagnostics" description="Practice orders that wait for their price, and problems while filling them.">
        <RefreshButton onClick={refresh} loading={loading || waiting.loading} />
      </AdminPageHeader>
      <AdminError message={waiting.error ?? error} onRetry={refresh} />

      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {STATES.map(([key, label]) => <Card key={key} className="border-border/50 bg-muted/30 p-3"><dt className="text-xs text-muted-foreground">{label}</dt><dd className="mt-1 text-xl font-semibold tabular-nums">{data?.orders[key]?.toLocaleString('en-IN') ?? '—'}</dd></Card>)}
      </dl>

      <Section title="Waiting orders" rows={waiting.data} loading={waiting.loading} empty="No order is waiting.">
        {(w) => <Row key={w.symbol} title={w.symbol} bad={!!w.problem} detail={w.problem ? `Cannot be filled: ${w.problem}` : 'Waits for its price'} side={`${w.orders} ${w.orders === 1 ? 'order' : 'orders'}, ${w.users} ${w.users === 1 ? 'user' : 'users'}, since ${when(w.oldest)}`} />}
      </Section>
      <Section title="Order jobs" rows={data?.cron_jobs} loading={loading} empty="No order job is scheduled.">
        {(j) => <Row key={j.jobid ?? j.error} title={j.jobname ?? 'Could not read the jobs'} bad={!!j.error || !j.active} detail={j.error ?? describeSchedule(j.schedule)} side={j.error ? '' : j.active ? 'On' : 'Off'} />}
      </Section>
      <Section title="Failed job starts in the last day" rows={failedJobs} loading={loading} empty="None.">
        {(r) => <Row key={r.start_time ?? r.error} title={r.start_time ? when(r.start_time) : 'Could not read the runs'} bad detail={r.error ?? r.return_message} />}
      </Section>
      <Section title="Failed server calls in the last 6 hours" rows={failedCalls} loading={loading} empty="None among the latest 20 calls.">
        {(r) => <Row key={`${r.created}${r.content}`} title={r.created ? when(r.created) : 'Could not read the calls'} bad detail={r.error ?? (r.error_msg || r.content)} side={r.status_code ? `Error ${r.status_code}` : ''} />}
      </Section>
      <Section title="Devices linked to several accounts" rows={data?.duplicate_tokens} loading={loading} empty="None.">
        {(d) => <Row key={d.token_prefix ?? d.error} title={d.error ? 'Could not read the devices' : `Device ${d.token_prefix}…`} bad detail={d.error ?? `Notifications for ${d.users} accounts arrive on this device.`} side={d.platforms?.join(', ')} />}
      </Section>
    </div>
  );
}

function Section<T>({ title, rows, loading, empty, children }: { title: string; rows: T[] | null | undefined; loading: boolean; empty: string; children: (row: T) => ReactNode }) {
  return (
    <Card className="border-border/50 bg-muted/30">
      <h2 className="px-4 pt-4 text-sm font-semibold">{title}</h2>
      {rows?.length ? <ul className="mt-2 divide-y divide-border/50">{rows.map(children)}</ul> : <p className="px-4 pb-4 pt-2 text-sm text-muted-foreground">{rows ? empty : loading ? 'Loading…' : 'Not available.'}</p>}
    </Card>
  );
}

function Row({ title, detail, side, bad }: { title: string; detail?: string | null; side?: string; bad?: boolean }) {
  return (
    <li className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 px-4 py-2.5 text-xs">
      <span className="text-sm font-medium">{title}</span>
      {side && <span className="text-muted-foreground">{side}</span>}
      {detail && <span className={cn('basis-full break-words', bad ? 'text-warning' : 'text-muted-foreground')}>{detail}</span>}
    </li>
  );
}
