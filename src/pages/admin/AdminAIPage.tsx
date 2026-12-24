import { useState } from 'react';
import { AdminError, AdminPageHeader, RefreshButton } from '@/components/admin/AdminPage';
import { useAdminList } from '@/components/admin/useAdminList';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';

type Summary = {
  totals: { calls: number; tokens: number; credits: number; errors: number; avg_latency_ms: number };
  by_function: { function_name: string; calls: number; tokens: number; errors: number }[];
  by_model: { model: string; calls: number; tokens: number }[];
};
type Call = { id: string; created_at: string; user_email: string | null; function_name: string; mode: string | null; status: string; total_tokens: number | null; credits_cost: number | null; latency_ms: number | null; error: string | null };

const RANGES: [days: number, label: string][] = [[1, '24 hours'], [7, '7 days'], [30, '30 days']];
const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });
const short = (n?: number | null) => (n == null ? '—' : compact.format(n));
const STATUS: Record<string, string> = { success: 'Worked', rate_limited: 'Limit reached' };

export default function AdminAIPage() {
  const [days, setDays] = useState(7);
  const [feature, setFeature] = useState<string | null>(null);
  const summary = useAdminList<Summary>('admin_ai_usage_summary', { _days: days });
  const calls = useAdminList<Call[]>('admin_recent_ai_usage', { _limit: 100, _function: feature });
  const refresh = () => { void summary.load(); void calls.load(); };

  const t = summary.data?.totals;
  const errorRate = t?.calls ? (t.errors / t.calls) * 100 : null;
  const tiles: [string, string, boolean?][] = [
    ['Calls', short(t?.calls)], ['Tokens', short(t?.tokens)], ['Credits used', short(t?.credits)],
    ['Not successful', errorRate == null ? '—' : `${errorRate.toFixed(1)}%`, (errorRate ?? 0) > 5],
    ['Average time', t?.calls ? `${(t.avg_latency_ms / 1000).toFixed(1)} s` : '—'],
  ];

  return (
    <div className="space-y-4">
      <AdminPageHeader title="AI usage" description="How often each AI feature runs, what it costs and how often it fails.">
        <div className="flex gap-1.5" role="group" aria-label="Period">
          {RANGES.map(([value, label]) => <Button key={value} size="sm" variant={days === value ? 'secondary' : 'outline'} aria-pressed={days === value} onClick={() => setDays(value)}>{label}</Button>)}
        </div>
        <RefreshButton onClick={refresh} loading={summary.loading || calls.loading} />
      </AdminPageHeader>
      <AdminError message={summary.error} onRetry={summary.load} />

      <div className={cn('grid grid-cols-2 gap-3 sm:grid-cols-5', summary.loading && 'opacity-60')} aria-busy={summary.loading}>
        {tiles.map(([label, value, bad]) => <Card key={label} className="border-border/50 bg-muted/30 p-3"><div className="text-xs text-muted-foreground">{label}</div><div className={cn('mt-1 text-lg font-semibold tabular-nums', bad && 'text-destructive')}>{value}</div></Card>)}
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Card className="border-border/50 bg-muted/30 p-4">
          <h2 className="mb-3 text-sm font-semibold">By feature</h2>
          {!summary.data?.by_function.length ? <None loading={summary.loading} /> : summary.data.by_function.map((f) => (
            <button key={f.function_name} type="button" aria-pressed={feature === f.function_name} onClick={() => setFeature(feature === f.function_name ? null : f.function_name)}
              className={cn('flex w-full items-center justify-between gap-3 rounded-md px-3 py-2 text-left text-xs', feature === f.function_name ? 'bg-primary/15 text-primary' : 'hover:bg-muted/40')}>
              <span className="min-w-0 break-words font-medium">{f.function_name}</span>
              <span className="shrink-0 text-right tabular-nums text-muted-foreground">{short(f.calls)} calls, {short(f.tokens)} tokens{f.errors > 0 && <span className="block text-destructive">{short(f.errors)} not successful</span>}</span>
            </button>
          ))}
        </Card>
        <Card className="border-border/50 bg-muted/30 p-4">
          <h2 className="mb-3 text-sm font-semibold">By model</h2>
          {!summary.data?.by_model.length ? <None loading={summary.loading} /> : summary.data.by_model.map((m) => (
            <div key={m.model} className="flex items-center justify-between gap-3 px-3 py-2 text-xs"><span className="min-w-0 break-words font-medium">{m.model}</span><span className="shrink-0 tabular-nums text-muted-foreground">{short(m.calls)} calls, {short(m.tokens)} tokens</span></div>
          ))}
        </Card>
      </div>

      <AdminError message={calls.error} onRetry={calls.load} />
      <Card className="overflow-hidden border-border/50 bg-muted/30" aria-busy={calls.loading}>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/50 px-4 py-3">
          <h2 className="text-sm font-semibold">Latest 100 calls{feature && ` of ${feature}`}</h2>
          {feature && <Button size="sm" variant="ghost" onClick={() => setFeature(null)}>Show all features</Button>}
        </div>
        {!calls.data?.length ? <None loading={calls.loading} /> : (
          <ul className={cn('divide-y divide-border/50', calls.loading && 'opacity-60')}>
            {calls.data.map((c) => (
              <li key={c.id} className="flex items-start justify-between gap-3 px-4 py-2.5 text-xs">
                <div className="min-w-0">
                  <div className="font-medium">{c.function_name}{c.mode && <span className="font-normal text-muted-foreground"> {c.mode}</span>}</div>
                  <div className="truncate text-muted-foreground">{new Date(c.created_at).toLocaleString('en-GB', { dateStyle: 'short', timeStyle: 'medium' })}, {c.user_email ?? 'no user'}</div>
                  {c.error && <div className="mt-0.5 break-words text-destructive">{c.error}</div>}
                </div>
                <div className="shrink-0 text-right">
                  <Badge variant="outline" className={cn('text-[10px] font-normal', c.status === 'success' ? 'border-gain/40 text-gain' : c.status === 'rate_limited' ? 'border-warning/40 text-warning' : 'border-destructive/40 text-destructive')}>{STATUS[c.status] ?? c.status.replace(/_/g, ' ')}</Badge>
                  <div className="mt-1 tabular-nums text-muted-foreground">{c.latency_ms == null ? '' : `${(c.latency_ms / 1000).toFixed(1)} s`}{c.total_tokens ? `, ${short(c.total_tokens)} tokens` : ''}{c.credits_cost ? `, ${c.credits_cost} credits` : ''}</div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

const None = ({ loading }: { loading: boolean }) => <p className="py-8 text-center text-sm text-muted-foreground">{loading ? 'Loading…' : 'No calls in this period.'}</p>;
