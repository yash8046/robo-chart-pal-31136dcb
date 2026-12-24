// Accounts whose owner asked for deletion in the app. The daily
// purge-account-deletions job removes them 30 days after the request; signing
// back in cancels it. The request row goes away with the account.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AdminError, AdminPageHeader, RefreshButton } from '@/components/admin/AdminPage';
import { useConfirm } from '@/components/admin/useConfirm';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { toast } from '@/hooks/use-toast';
import { useAdminRole } from '@/hooks/useAdminRole';
import { adminRpc, errorMessage } from '@/lib/adminRequests';

type Status = 'pending' | 'cancelled';
type Row = {
  id: string; user_id: string; email: string | null; display_name: string | null; reason: string | null; status: string;
  requested_at: string; scheduled_purge_at: string; cancelled_at: string | null; platform: string | null; days_remaining: number;
};
const PLATFORM: Record<string, string> = { android: 'Android', ios: 'iOS', web: 'website' };
const dateTime = (iso: string) => new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });

export default function AdminDeletionsPage() {
  const { has } = useAdminRole();
  const { confirm, dialog } = useConfirm();
  const [status, setStatus] = useState<Status>('pending');
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const latest = useRef(0);

  const load = useCallback(async () => {
    const request = ++latest.current;
    setLoading(true);
    try {
      const data = await adminRpc<Row[] | null>('admin_list_deletion_requests', { _status: status });
      if (request !== latest.current) return;
      setRows(data ?? []);
      setError(null);
    } catch (e) {
      if (request !== latest.current) return;
      setRows([]);
      setError(errorMessage(e));
    }
    setLoading(false);
  }, [status]);
  useEffect(() => { void load(); }, [load]);

  const keep = async (row: Row) => {
    const reason = await confirm({
      title: 'Keep this account?', confirmLabel: 'Keep account',
      description: `${row.email ?? 'This user'} asked for deletion. Only stop it when the user told you they changed their mind.`,
      input: { label: 'Reason for the audit log', placeholder: 'For example: user wrote to support on 3 March' },
    });
    if (reason === null) return;
    setBusy(true);
    try {
      const changed = await adminRpc<boolean>('admin_cancel_deletion_request', { _request_id: row.id, _reason: reason || null });
      if (!changed) throw new Error('This request is no longer waiting. The list has been refreshed.');
      toast({ title: 'Account kept', description: row.email ?? undefined });
    } catch (e) { toast({ title: 'Deletion not stopped', description: errorMessage(e), variant: 'destructive' }); }
    setBusy(false);
    void load();
  };

  return (
    <div className="space-y-4">
      <AdminPageHeader title="Account deletions" description="Users who asked to delete their account. It is erased 30 days later unless they sign in again."><RefreshButton onClick={load} loading={loading} /></AdminPageHeader>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter by status">
        {(['pending', 'cancelled'] as const).map((s) => <Button key={s} size="sm" variant={status === s ? 'secondary' : 'outline'} aria-pressed={status === s} onClick={() => setStatus(s)}>{s === 'pending' ? 'Waiting' : 'Stopped'}</Button>)}
      </div>
      <AdminError message={error} onRetry={load} />
      {!error && rows.length === 0 && <Card className="border-border/50 bg-muted/30 p-10 text-center text-sm text-muted-foreground">{loading ? 'Loading…' : status === 'pending' ? 'No account is waiting for deletion.' : 'No deletion was stopped.'}</Card>}
      {rows.map((r) => (
        <Card key={r.id} className="border-border/50 bg-muted/30 p-4" aria-busy={loading}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <Link to={`/admin/users?user=${r.user_id}&q=${encodeURIComponent(r.email ?? '')}`} className="break-words text-sm font-semibold hover:text-primary">{r.display_name || r.email || r.user_id}</Link>
              {r.display_name && r.email && <p className="break-all text-xs text-muted-foreground">{r.email}</p>}
              <p className="mt-2 text-xs text-muted-foreground">Asked {dateTime(r.requested_at)}{r.platform && ` on ${PLATFORM[r.platform.toLowerCase()] ?? r.platform}`}. {r.status === 'pending' ? `Erased on ${dateTime(r.scheduled_purge_at)}.` : r.cancelled_at && `Stopped ${dateTime(r.cancelled_at)}.`}</p>
              {r.reason && <p className="mt-2 text-sm">{r.reason}</p>}
            </div>
            {r.status === 'pending' && (
              <div className="flex flex-col items-end gap-2">
                <Badge variant="outline" className={r.days_remaining <= 3 ? 'border-destructive/40 text-destructive' : undefined}>{r.days_remaining === 0 ? 'Next run' : `${r.days_remaining} ${r.days_remaining === 1 ? 'day' : 'days'} left`}</Badge>
                {has('admin') && <Button size="sm" variant="outline" disabled={busy} onClick={() => keep(r)}>Keep account</Button>}
              </div>
            )}
          </div>
        </Card>
      ))}
      <p className="text-xs text-muted-foreground">Finished deletions leave this list together with the account. The audit log keeps a record of each one.</p>
      {dialog}
    </div>
  );
}
