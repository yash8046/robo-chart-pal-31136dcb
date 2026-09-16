// Admin view of in-app account deletion requests (App Store requirement).
// Pending requests are purged automatically 30 days after they were made by
// the `purge-account-deletions` job; signing back in revokes the request.

import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Loader2, RefreshCcw, Trash2 } from 'lucide-react';
import { toast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';

type Status = 'pending' | 'cancelled' | 'completed' | 'all';

interface Row {
  id: string;
  user_id: string;
  email: string | null;
  display_name: string | null;
  reason: string | null;
  status: string;
  requested_at: string;
  scheduled_purge_at: string;
  cancelled_at: string | null;
  completed_at: string | null;
  platform: string | null;
  days_remaining: number;
}

const fmt = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';

export default function AdminDeletionsPage() {
  const [status, setStatus] = useState<Status>('pending');
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await (supabase as any).rpc('admin_list_deletion_requests', { _status: status });
    if (error) toast({ title: 'Failed to load', description: error.message, variant: 'destructive' });
    else setRows((data as Row[]) || []);
    setLoading(false);
  }, [status]);

  useEffect(() => { load(); }, [load]);

  const cancel = async (id: string) => {
    setBusyId(id);
    const { error } = await (supabase as any).rpc('admin_cancel_deletion_request', { _request_id: id, _reason: null });
    setBusyId(null);
    if (error) toast({ title: 'Failed', description: error.message, variant: 'destructive' });
    else { toast({ title: 'Request cancelled' }); load(); }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Account Deletions</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            In-app deletion requests. Data is permanently erased 30 days after the request; a user signing back in revokes it.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={load} disabled={loading}>
          <RefreshCcw className={cn('mr-2 h-4 w-4', loading && 'animate-spin')} /> Refresh
        </Button>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {(['pending', 'cancelled', 'completed', 'all'] as Status[]).map((s) => (
          <button
            key={s}
            onClick={() => setStatus(s)}
            className={cn(
              'rounded-full px-3 py-1.5 text-xs font-semibold capitalize transition-colors',
              status === s ? 'bg-primary/15 text-primary' : 'bg-muted/50 text-muted-foreground hover:text-foreground',
            )}
          >
            {s}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="flex items-center gap-2 p-6 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading requests…
        </div>
      ) : rows.length === 0 ? (
        <Card className="p-6 text-sm text-muted-foreground">No {status === 'all' ? '' : status} requests.</Card>
      ) : (
        <div className="space-y-2">
          {rows.map((r) => (
            <Card key={r.id} className="p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate text-sm font-semibold">{r.display_name || r.email || r.user_id}</span>
                    <Badge variant={r.status === 'pending' ? 'destructive' : 'secondary'} className="capitalize">{r.status}</Badge>
                    {r.platform && <Badge variant="outline" className="uppercase">{r.platform}</Badge>}
                    {r.status === 'pending' && (
                      <span className="text-xs text-muted-foreground">{r.days_remaining} day{r.days_remaining === 1 ? '' : 's'} left</span>
                    )}
                  </div>
                  <p className="mt-1 truncate text-xs text-muted-foreground">{r.email || '—'} · {r.user_id}</p>
                  <div className="mt-2 grid gap-x-6 gap-y-1 text-xs text-muted-foreground sm:grid-cols-2">
                    <span>Requested: <span className="text-foreground">{fmt(r.requested_at)}</span></span>
                    <span>Scheduled purge: <span className="text-foreground">{fmt(r.scheduled_purge_at)}</span></span>
                    {r.cancelled_at && <span>Cancelled: <span className="text-foreground">{fmt(r.cancelled_at)}</span></span>}
                    {r.completed_at && <span>Deleted: <span className="text-foreground">{fmt(r.completed_at)}</span></span>}
                  </div>
                  {r.reason && <p className="mt-2 text-xs text-muted-foreground">Reason: “{r.reason}”</p>}
                </div>

                {r.status === 'pending' && (
                  <Button size="sm" variant="outline" disabled={busyId === r.id} onClick={() => cancel(r.id)}>
                    {busyId === r.id ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Trash2 className="mr-2 h-4 w-4" />}
                    Revoke deletion
                  </Button>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
