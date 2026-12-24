import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { AdminError, AdminPageHeader, RefreshButton } from '@/components/admin/AdminPage';
import { useAdminList } from '@/components/admin/useAdminList';
import { useConfirm } from '@/components/admin/useConfirm';
import MarginAudit from '@/components/tools/MarginAudit';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { toast } from '@/hooks/use-toast';
import { useAdminRole } from '@/hooks/useAdminRole';
import { adminFunction, adminRpc, errorMessage } from '@/lib/adminRequests';

type AuditRow = { id: string; created_at: string; actor_email: string | null; action: string; target_type: string | null; target_id: string | null; metadata: Record<string, unknown> | null };
type ReportRow = { id: string; created_at: string; reporter_email: string | null; target_user_id: string | null; target_email: string | null; category: string; reason: string; status: string; resolution_notes: string | null };
type BanRow = { user_id: string; email: string | null; banned_at: string; expires_at: string | null; reason: string | null; banned_by_email: string | null };

const dateTime = (iso: string) => new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
const words = (text: string) => text.replace(/[._]/g, ' ');
const Empty = ({ children }: { children: string }) => <p className="p-10 text-center text-sm text-muted-foreground">{children}</p>;

export default function AdminSecurityPage() {
  const { has } = useAdminRole();
  const [params, setParams] = useSearchParams();
  // Moderators and support work with reports and suspensions; the logs are for admins.
  const tabs = [
    ...(has('admin') ? [['audit', 'Audit log']] : []),
    ['reports', 'Abuse reports'], ['bans', 'Suspensions'],
    ...(has('admin') ? [['margin', 'Margin changes']] : []),
  ];
  const wanted = params.get('tab');
  const tab = tabs.some(([key]) => key === wanted) ? wanted! : tabs[0][0];
  return (
    <div className="space-y-4">
      <AdminPageHeader title="Security" description="What the team changed, what users reported, and who is suspended." />
      <Tabs value={tab} onValueChange={(value) => setParams({ tab: value }, { replace: true })}>
        <TabsList>{tabs.map(([key, label]) => <TabsTrigger key={key} value={key}>{label}</TabsTrigger>)}</TabsList>
        <TabsContent value="audit"><AuditLog /></TabsContent>
        <TabsContent value="reports"><Reports /></TabsContent>
        <TabsContent value="bans"><Suspensions /></TabsContent>
        <TabsContent value="margin"><Card className="border-border/50 bg-muted/30 p-4"><MarginAudit /></Card></TabsContent>
      </Tabs>
    </div>
  );
}

const AUDIT_PAGE = 50;
function AuditLog() {
  const [action, setAction] = useState('');
  const [page, setPage] = useState(0);
  const actions = useAdminList<string[]>('admin_audit_actions');
  const { data, loading, error, load } = useAdminList<{ rows: AuditRow[]; total: number }>('admin_list_audit_logs', { _limit: AUDIT_PAGE, _offset: page * AUDIT_PAGE, _action: action || null, _actor: null });
  const rows = data?.rows ?? [];
  const pages = Math.max(1, Math.ceil((data?.total ?? 0) / AUDIT_PAGE));
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label="Show one kind of action" value={action} onChange={(e) => { setAction(e.target.value); setPage(0); }} className="h-10 min-w-0 flex-1 rounded-md border border-border bg-background px-3 text-sm sm:max-w-xs">
          <option value="">All actions</option>
          {actions.data?.map((a) => <option key={a} value={a}>{words(a)}</option>)}
        </select>
        <RefreshButton onClick={() => { void load(); void actions.load(); }} loading={loading} />
      </div>
      <AdminError message={error} onRetry={load} />
      <Card className="overflow-hidden border-border/50 bg-muted/30" aria-busy={loading}>
        {rows.length === 0 ? <Empty>{loading ? 'Loading…' : error ? 'Could not load the log.' : 'Nothing logged.'}</Empty> : (
          <ul className="divide-y divide-border/50">
            {rows.map((r) => {
              const details = Object.entries(r.metadata ?? {}).filter(([, value]) => value !== null && value !== '');
              return (
                <li key={r.id} className="px-4 py-3 text-xs">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                    <span className="inline-block text-sm font-medium first-letter:uppercase">{words(r.action)}</span>
                    <span className="text-muted-foreground">{dateTime(r.created_at)}</span>
                  </div>
                  <div className="break-all text-muted-foreground">{r.actor_email ?? 'System'}{r.target_id && <>, on {r.target_type === 'user' ? <Link className="underline underline-offset-2 hover:text-primary" to={`/admin/users?user=${r.target_id}`}>user {r.target_id.slice(0, 8)}</Link> : `${words(r.target_type ?? 'entry')} ${r.target_id}`}</>}</div>
                  {details.length > 0 && (
                    <details className="mt-1">
                      <summary className="cursor-pointer text-primary">Details</summary>
                      <dl className="mt-1 space-y-0.5">{details.map(([key, value]) => <div key={key} className="flex gap-2"><dt className="shrink-0 text-muted-foreground">{words(key)}</dt><dd className="break-all">{typeof value === 'object' ? JSON.stringify(value) : String(value)}</dd></div>)}</dl>
                    </details>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/50 px-4 py-3 text-xs text-muted-foreground">
          <span>{data ? `${data.total.toLocaleString('en-IN')} entries, page ${page + 1} of ${pages}` : ' '}</span>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" disabled={page === 0 || loading} onClick={() => setPage(page - 1)}><ChevronLeft className="h-3.5 w-3.5" /> Newer</Button>
            <Button size="sm" variant="outline" disabled={page + 1 >= pages || loading} onClick={() => setPage(page + 1)}>Older <ChevronRight className="h-3.5 w-3.5" /></Button>
          </div>
        </div>
      </Card>
    </div>
  );
}

const STATUSES: [key: string, label: string][] = [['open', 'New'], ['reviewing', 'In review'], ['resolved', 'Resolved'], ['dismissed', 'Dismissed'], ['all', 'All']];
function Reports() {
  const { confirm, dialog } = useConfirm();
  const [status, setStatus] = useState('open');
  const [busy, setBusy] = useState(false);
  const { data, loading, error, load } = useAdminList<ReportRow[]>('admin_list_abuse_reports', { _status: status === 'all' ? null : status, _limit: 200 });

  const change = async (report: ReportRow, next: 'reviewing' | 'resolved' | 'dismissed') => {
    let notes = report.resolution_notes;
    if (next !== 'reviewing') {
      const answer = await confirm({ title: next === 'resolved' ? 'Mark as resolved?' : 'Dismiss this report?', description: 'This does not change the reported account.', confirmLabel: next === 'resolved' ? 'Mark as resolved' : 'Dismiss', input: { label: 'Notes for the team (optional)' } });
      if (answer === null) return;
      notes = answer || notes;
    }
    setBusy(true);
    try {
      await adminRpc('admin_resolve_abuse_report', { _id: report.id, _status: next, _notes: notes });
      toast({ title: next === 'reviewing' ? 'Report is in review' : next === 'resolved' ? 'Report resolved' : 'Report dismissed' });
      await load();
    } catch (e) { toast({ title: 'Report not changed', description: errorMessage(e), variant: 'destructive' }); }
    setBusy(false);
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter by status">
        {STATUSES.map(([key, label]) => <Button key={key} size="sm" variant={status === key ? 'secondary' : 'outline'} aria-pressed={status === key} onClick={() => setStatus(key)}>{label}</Button>)}
      </div>
      <AdminError message={error} onRetry={load} />
      {!error && !data?.length && <Card className="border-border/50 bg-muted/30"><Empty>{loading ? 'Loading…' : 'No reports here.'}</Empty></Card>}
      {data?.map((r) => (
        <Card key={r.id} className="border-border/50 bg-muted/30 p-4">
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground"><Badge variant="outline" className="font-normal">{words(r.category)}</Badge><Badge variant="outline" className="font-normal">{STATUSES.find(([key]) => key === r.status)?.[1] ?? r.status}</Badge>{dateTime(r.created_at)}</div>
          <p className="mt-2 text-sm">{r.reason}</p>
          <p className="mt-1 break-all text-xs text-muted-foreground">From {r.reporter_email ?? 'the system'}{r.target_user_id && <>, about <Link className="underline underline-offset-2 hover:text-primary" to={`/admin/users?user=${r.target_user_id}&q=${encodeURIComponent(r.target_email ?? '')}`}>{r.target_email ?? r.target_user_id.slice(0, 8)}</Link></>}</p>
          {r.resolution_notes && <p className="mt-1 text-xs text-muted-foreground">Notes: {r.resolution_notes}</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            {r.status === 'open' && <Button size="sm" variant="outline" disabled={busy} onClick={() => change(r, 'reviewing')}>Start review</Button>}
            {r.status !== 'resolved' && <Button size="sm" variant="outline" disabled={busy} onClick={() => change(r, 'resolved')}>Resolve</Button>}
            {r.status !== 'dismissed' && <Button size="sm" variant="ghost" disabled={busy} onClick={() => change(r, 'dismissed')}>Dismiss</Button>}
          </div>
        </Card>
      ))}
      {dialog}
    </div>
  );
}

function Suspensions() {
  const { has } = useAdminRole();
  const { confirm, dialog } = useConfirm();
  const [busy, setBusy] = useState(false);
  const { data, loading, error, load } = useAdminList<BanRow[]>('admin_list_bans', { _limit: 200 });
  const restore = async (ban: BanRow) => {
    if (await confirm({ title: 'Restore this account?', description: `${ban.email ?? 'The user'} can sign in again at once.`, confirmLabel: 'Restore' }) === null) return;
    setBusy(true);
    try {
      await adminFunction('admin-user-ban', { action: 'unban', user_id: ban.user_id });
      toast({ title: 'Account restored', description: ban.email ?? undefined });
      await load();
    } catch (e) { toast({ title: 'Account not restored', description: errorMessage(e), variant: 'destructive' }); }
    setBusy(false);
  };
  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">To suspend someone, open them in <Link to="/admin/users" className="underline underline-offset-2">Users</Link>. Restored accounts leave this list; the audit log keeps the history.</p>
      <AdminError message={error} onRetry={load} />
      <Card className="overflow-hidden border-border/50 bg-muted/30">
        {!data?.length ? <Empty>{loading ? 'Loading…' : error ? 'Could not load the list.' : 'Nobody is suspended.'}</Empty> : (
          <ul className="divide-y divide-border/50">
            {data.map((b) => {
              const ended = !!b.expires_at && new Date(b.expires_at) < new Date();
              return (
                <li key={b.user_id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <Link to={`/admin/users?user=${b.user_id}&q=${encodeURIComponent(b.email ?? '')}`} className="break-all text-sm font-medium hover:text-primary">{b.email ?? b.user_id.slice(0, 8)}</Link>
                    <p className="text-sm text-muted-foreground">{b.reason || 'No reason given'}</p>
                    <p className="text-xs text-muted-foreground">Since {dateTime(b.banned_at)}{b.banned_by_email ? `, by ${b.banned_by_email}` : ', automatic'}{b.expires_at && `, ${ended ? 'ended' : 'ends'} ${dateTime(b.expires_at)}`}</p>
                  </div>
                  {ended ? <Badge variant="outline">Ended</Badge> : has(['admin', 'moderator']) && <Button size="sm" variant="outline" disabled={busy} onClick={() => restore(b)}>Restore</Button>}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
      {dialog}
    </div>
  );
}
