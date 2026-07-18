import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Loader2, Brain, Activity, Zap, AlertTriangle, RefreshCcw } from 'lucide-react';
import { cn } from '@/lib/utils';
import { toast } from '@/hooks/use-toast';

interface Summary {
  totals: { calls: number; tokens: number; credits: number; errors: number; avg_latency_ms: number };
  by_function: Array<{ function_name: string; calls: number; tokens: number; credits: number; errors: number }>;
  by_model: Array<{ model: string; calls: number; tokens: number }>;
  by_day: Array<{ day: string; calls: number; tokens: number; credits: number }>;
  top_users: Array<{ user_id: string; calls: number; credits: number }>;
}
interface Row {
  id: string; created_at: string; user_id: string | null; user_email: string | null;
  function_name: string; model: string | null; mode: string | null; status: string;
  total_tokens: number | null; credits_cost: number | null; latency_ms: number | null; error: string | null;
}

const RANGES = [
  { label: '24h', days: 1 }, { label: '7d', days: 7 }, { label: '30d', days: 30 },
];

export default function AdminAIPage() {
  const [days, setDays] = useState(7);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [recent, setRecent] = useState<Row[]>([]);
  const [filter, setFilter] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    const [s, r] = await Promise.all([
      (supabase as any).rpc('admin_ai_usage_summary', { _days: days }),
      (supabase as any).rpc('admin_recent_ai_usage', { _limit: 100, _function: filter }),
    ]);
    if (s.error) toast({ title: 'Failed to load summary', description: s.error.message, variant: 'destructive' });
    else setSummary(s.data as Summary);
    if (r.error) toast({ title: 'Failed to load events', description: r.error.message, variant: 'destructive' });
    else setRecent((r.data as Row[]) || []);
    setLoading(false);
  };

  useEffect(() => { load(); }, [days, filter]);

  const t = summary?.totals;
  const errorRate = t && t.calls > 0 ? (t.errors / t.calls) * 100 : 0;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">AI Control Center</h1>
          <p className="mt-1 text-sm text-muted-foreground">Usage, cost, and reliability across every AI edge function.</p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex rounded-md border border-border/50 bg-muted/40 p-0.5">
            {RANGES.map((r) => (
              <button key={r.days} onClick={() => setDays(r.days)}
                className={cn('px-3 py-1 text-xs rounded-sm', days === r.days ? 'bg-primary/20 text-primary' : 'text-muted-foreground')}>{r.label}</button>
            ))}
          </div>
          <Button size="sm" variant="outline" onClick={load} disabled={loading}>
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCcw className="h-4 w-4" />}
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <Stat icon={<Activity className="h-4 w-4" />} label="Calls" value={t?.calls.toLocaleString('en-GB') ?? '—'} />
        <Stat icon={<Zap className="h-4 w-4" />} label="Tokens" value={fmtNum(t?.tokens)} />
        <Stat icon={<Brain className="h-4 w-4" />} label="Credits" value={fmtNum(t?.credits)} />
        <Stat icon={<AlertTriangle className="h-4 w-4" />} label="Error rate" value={`${errorRate.toFixed(1)}%`} accent={errorRate > 5 ? 'bg-destructive/15 text-destructive' : undefined} />
        <Stat icon={<Activity className="h-4 w-4" />} label="Avg latency" value={`${t?.avg_latency_ms ?? 0}ms`} />
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Card className="border-border/50 bg-muted/30 p-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold">By function</h2>
            {filter && <button onClick={() => setFilter(null)} className="text-xs text-primary">clear</button>}
          </div>
          <div className="space-y-1.5">
            {(summary?.by_function ?? []).map((f) => (
              <button key={f.function_name} onClick={() => setFilter(f.function_name === filter ? null : f.function_name)}
                className={cn('flex w-full items-center justify-between rounded-md px-3 py-2 text-left text-sm transition-colors',
                  filter === f.function_name ? 'bg-primary/15 text-primary' : 'hover:bg-muted/40')}>
                <span className="font-mono text-xs">{f.function_name}</span>
                <span className="flex items-center gap-3 text-xs text-muted-foreground">
                  <span>{f.calls.toLocaleString('en-GB')} calls</span>
                  <span>{fmtNum(f.tokens)} tok</span>
                  {f.errors > 0 && <Badge variant="outline" className="border-destructive/40 text-destructive">{f.errors} err</Badge>}
                </span>
              </button>
            ))}
            {(summary?.by_function?.length ?? 0) === 0 && <p className="py-6 text-center text-xs text-muted-foreground">No usage yet.</p>}
          </div>
        </Card>

        <Card className="border-border/50 bg-muted/30 p-4">
          <h2 className="mb-3 text-sm font-semibold">By model</h2>
          <div className="space-y-1.5">
            {(summary?.by_model ?? []).map((m) => (
              <div key={m.model} className="flex items-center justify-between rounded-md px-3 py-2 text-sm hover:bg-muted/40">
                <span className="font-mono text-xs">{m.model}</span>
                <span className="text-xs text-muted-foreground">{m.calls.toLocaleString('en-GB')} · {fmtNum(m.tokens)} tok</span>
              </div>
            ))}
            {(summary?.by_model?.length ?? 0) === 0 && <p className="py-6 text-center text-xs text-muted-foreground">No data.</p>}
          </div>
        </Card>
      </div>

      <Card className="overflow-hidden border-border/50 bg-muted/30">
        <div className="flex items-center justify-between border-b border-border/50 px-4 py-3">
          <h2 className="text-sm font-semibold">Recent calls {filter && <span className="text-xs text-muted-foreground">· {filter}</span>}</h2>
          <span className="text-xs text-muted-foreground">{recent.length} rows</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-muted/30 text-muted-foreground">
              <tr>
                <th className="px-3 py-2 text-left">Time</th>
                <th className="px-3 py-2 text-left">User</th>
                <th className="px-3 py-2 text-left">Function</th>
                <th className="px-3 py-2 text-left">Mode</th>
                <th className="px-3 py-2 text-right">Tokens</th>
                <th className="px-3 py-2 text-right">Cr</th>
                <th className="px-3 py-2 text-right">ms</th>
                <th className="px-3 py-2 text-left">Status</th>
              </tr>
            </thead>
            <tbody>
              {recent.map((r) => (
                <tr key={r.id} className="border-t border-border/50 hover:bg-muted/40">
                  <td className="px-3 py-1.5 text-muted-foreground">{new Date(r.created_at).toLocaleString('en-GB')}</td>
                  <td className="px-3 py-1.5 max-w-[180px] truncate" title={r.user_email || ''}>{r.user_email ?? '—'}</td>
                  <td className="px-3 py-1.5 font-mono">{r.function_name}</td>
                  <td className="px-3 py-1.5 text-muted-foreground">{r.mode ?? '—'}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{r.total_tokens ?? '—'}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{r.credits_cost ?? 0}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{r.latency_ms ?? '—'}</td>
                  <td className="px-3 py-1.5">
                    <Badge variant="outline" className={cn('h-4 px-1 text-[9px] uppercase',
                      r.status === 'success' ? 'border-emerald-500/40 text-emerald-400' :
                      r.status === 'rate_limited' ? 'border-amber-500/40 text-amber-400' :
                      'border-destructive/40 text-destructive')}>{r.status}</Badge>
                  </td>
                </tr>
              ))}
              {recent.length === 0 && (
                <tr><td colSpan={8} className="py-10 text-center text-muted-foreground">{loading ? 'Loading…' : 'No events.'}</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

function Stat({ icon, label, value, accent }: { icon: React.ReactNode; label: string; value: string; accent?: string }) {
  return (
    <Card className="border-border/50 bg-muted/30 p-3">
      <div className="flex items-center gap-2 text-xs text-muted-foreground">{icon}{label}</div>
      <div className={cn('mt-1.5 text-lg font-semibold tracking-tight', accent && 'rounded px-1', accent)}>{value}</div>
    </Card>
  );
}
function fmtNum(n?: number | null) {
  if (n == null) return '—';
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(1) + 'M';
  if (n >= 1_000) return (n / 1_000).toFixed(1) + 'k';
  return n.toString();
}
