import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Loader2, Shield, FileWarning, Ban, ScrollText, RefreshCcw, ShieldCheck } from 'lucide-react';
import { toast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';
import MarginAudit from '@/components/tools/MarginAudit';

type Tab = 'audit' | 'reports' | 'bans' | 'margin';

interface AuditRow { id: string; created_at: string; actor_id: string | null; actor_email: string | null; action: string; target_type: string | null; target_id: string | null; ip_address: string | null; metadata: any; }
interface ReportRow { id: string; created_at: string; reporter_id: string | null; reporter_email: string | null; target_user_id: string | null; target_email: string | null; category: string; reason: string; context: any; status: string; resolution_notes: string | null; resolved_at: string | null; }
interface BanRow { user_id: string; email: string | null; banned_at: string; expires_at: string | null; reason: string | null; banned_by: string | null; banned_by_email: string | null; }

export default function AdminSecurityPage() {
  const [tab, setTab] = useState<Tab>('audit');

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Security & Audit</h1>
        <p className="mt-1 text-sm text-muted-foreground">Track admin actions, review user reports, and manage bans.</p>
      </div>

      <div className="grid grid-cols-3 gap-1.5 border-b border-border/50 sm:flex">
        <TabBtn active={tab === 'audit'} onClick={() => setTab('audit')} icon={<ScrollText className="h-4 w-4" />} label="Audit log" />
        <TabBtn active={tab === 'reports'} onClick={() => setTab('reports')} icon={<FileWarning className="h-4 w-4" />} label="Abuse reports" />
        <TabBtn active={tab === 'bans'} onClick={() => setTab('bans')} icon={<Ban className="h-4 w-4" />} label="Bans" />
        <Button variant={tab==='margin'?'secondary':'ghost'} onClick={()=>setTab('margin')}>Margin audit</Button>
      </div>

      {tab === 'audit' && <AuditTab />}
      {tab === 'reports' && <ReportsTab />}
      {tab === 'bans' && <BansTab />}
      {tab === 'margin' && <MarginAudit />}
    </div>
  );
}

function TabBtn({ active, onClick, icon, label }: { active: boolean; onClick: () => void; icon: React.ReactNode; label: string }) {
  return (
    <button onClick={onClick} className={cn('flex min-w-0 items-center justify-center gap-1.5 border-b-2 px-2 py-2 text-xs transition-colors sm:-mb-px sm:justify-start sm:gap-2 sm:px-4 sm:text-sm',
      active ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground')}>
      <span className="shrink-0">{icon}</span><span className="truncate">{label}</span>
    </button>
  );
}

function AuditTab() {
  const [rows, setRows] = useState<AuditRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionFilter, setActionFilter] = useState('');

  const load = async () => {
    setLoading(true);
    const { data, error } = await (supabase as any).rpc('admin_list_audit_logs', {
      _limit: 200, _offset: 0, _action: actionFilter || null, _actor: null,
    });
    if (error) toast({ title: 'Failed', description: error.message, variant: 'destructive' });
    else setRows((data?.rows as AuditRow[]) || []);
    setLoading(false);
  };
  useEffect(() => { load(); }, [actionFilter]);

  return (
    <Card className="overflow-hidden border-border/50 bg-muted/30">
      <div className="flex flex-wrap items-center gap-2 border-b border-border/50 px-3 py-2">
        <Input value={actionFilter} onChange={(e) => setActionFilter(e.target.value)}
          placeholder="Filter by action (e.g. broadcast.send, ban.user)…"
          className="h-8 max-w-sm border-border/50 bg-transparent text-xs" />
        <Button size="sm" variant="outline" onClick={load}><RefreshCcw className="h-3.5 w-3.5" /></Button>
        <span className="ml-auto shrink-0 text-xs text-muted-foreground">{rows.length} events</span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="bg-muted/30 text-muted-foreground">
            <tr>
              <th className="px-3 py-2 text-left">Time</th>
              <th className="px-3 py-2 text-left">Actor</th>
              <th className="px-3 py-2 text-left">Action</th>
              <th className="px-3 py-2 text-left">Target</th>
              <th className="px-3 py-2 text-left">Metadata</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-t border-border/50 hover:bg-muted/40">
                <td className="px-3 py-1.5 text-muted-foreground whitespace-nowrap" data-label="Time">{new Date(r.created_at).toLocaleString('en-GB')}</td>
                <td className="px-3 py-1.5 max-w-[180px] truncate" data-label="Actor">{r.actor_email ?? '—'}</td>
                <td className="px-3 py-1.5 font-mono" data-label="Action">{r.action}</td>
                <td className="px-3 py-1.5 text-muted-foreground" data-label="Target">{r.target_type}{r.target_id ? `:${r.target_id.slice(0,8)}` : ''}</td>
                <td className="px-3 py-1.5" data-label="Metadata"><code className="block max-w-full truncate text-[10px] text-muted-foreground">{r.metadata && Object.keys(r.metadata).length ? JSON.stringify(r.metadata) : '—'}</code></td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr><td colSpan={5} className="py-10 text-center text-muted-foreground">{loading ? 'Loading…' : 'No audit events.'}</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function ReportsTab() {
  const [rows, setRows] = useState<ReportRow[]>([]);
  const [statusFilter, setStatusFilter] = useState<string>('open');
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    const { data, error } = await (supabase as any).rpc('admin_list_abuse_reports', {
      _status: statusFilter === 'all' ? null : statusFilter, _limit: 200,
    });
    if (error) toast({ title: 'Failed', description: error.message, variant: 'destructive' });
    else setRows((data as ReportRow[]) || []);
    setLoading(false);
  };
  useEffect(() => { load(); }, [statusFilter]);

  const resolve = async (id: string, status: string) => {
    const notes = status === 'resolved' || status === 'dismissed' ? prompt('Resolution notes (optional)') : null;
    const { error } = await (supabase as any).rpc('admin_resolve_abuse_report', { _id: id, _status: status, _notes: notes });
    if (error) toast({ title: 'Failed', description: error.message, variant: 'destructive' });
    else { toast({ title: `Marked ${status}` }); load(); }
  };

  return (
    <div className="space-y-3">
      <Card className="grid grid-cols-2 gap-2 border-border/50 bg-muted/30 p-2 sm:flex sm:flex-wrap sm:items-center">
        {['open', 'reviewing', 'resolved', 'dismissed', 'all'].map((s) => (
          <button key={s} onClick={() => setStatusFilter(s)}
            className={cn('rounded-md px-2.5 py-1 text-xs capitalize',
              statusFilter === s ? 'bg-primary/20 text-primary' : 'text-muted-foreground hover:bg-muted/40')}>{s}</button>
        ))}
        <span className="self-center text-right text-xs text-muted-foreground sm:ml-auto">{rows.length}</span>
      </Card>
      {loading ? (
        <Card className="flex items-center justify-center border-border/50 bg-muted/30 p-10"><Loader2 className="h-5 w-5 animate-spin" /></Card>
      ) : rows.length === 0 ? (
        <Card className="border-dashed border-border bg-muted/30 p-12 text-center text-sm text-muted-foreground">No reports.</Card>
      ) : rows.map((r) => (
        <Card key={r.id} className="border-border/50 bg-muted/30 p-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="outline" className="h-4 px-1 text-[9px] uppercase">{r.category}</Badge>
                <Badge variant="outline" className={cn('h-4 px-1 text-[9px] uppercase',
                  r.status === 'open' ? 'border-amber-500/40 text-amber-400' :
                  r.status === 'reviewing' ? 'border-blue-500/40 text-blue-400' :
                  r.status === 'resolved' ? 'border-emerald-500/40 text-emerald-400' :
                  'border-muted text-muted-foreground')}>{r.status}</Badge>
                <span className="text-xs text-muted-foreground">{new Date(r.created_at).toLocaleString('en-GB')}</span>
              </div>
              <div className="text-xs text-muted-foreground">
                <span className="font-mono">{r.reporter_email ?? '—'}</span> → <span className="font-mono">{r.target_email ?? '—'}</span>
              </div>
              <p className="text-sm">{r.reason}</p>
              {r.resolution_notes && <p className="text-xs text-muted-foreground italic">Notes: {r.resolution_notes}</p>}
            </div>
              <div className="grid w-full grid-cols-3 gap-1.5 sm:w-auto sm:grid-cols-1">
              {r.status === 'open' && <Button size="sm" variant="outline" onClick={() => resolve(r.id, 'reviewing')}>Take</Button>}
              {r.status !== 'resolved' && <Button size="sm" variant="outline" onClick={() => resolve(r.id, 'resolved')}>Resolve</Button>}
              {r.status !== 'dismissed' && <Button size="sm" variant="ghost" onClick={() => resolve(r.id, 'dismissed')}>Dismiss</Button>}
            </div>
          </div>
        </Card>
      ))}
    </div>
  );
}

function BansTab() {
  const [rows, setRows] = useState<BanRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    const { data, error } = await (supabase as any).rpc('admin_list_bans', { _limit: 200 });
    if (error) toast({ title: 'Failed', description: error.message, variant: 'destructive' });
    else setRows((data as BanRow[]) || []);
    setLoading(false);
  };
  useEffect(() => { load(); }, []);

  const unban = async (userId: string) => {
    setBusy(userId);
    const { error } = await supabase.functions.invoke('admin-user-ban', {
      body: { action: 'unban', user_id: userId },
    });
    if (error) toast({ title: 'Failed', description: error.message, variant: 'destructive' });
    else { toast({ title: 'User unbanned' }); load(); }
    setBusy(null);
  };

  return (
    <Card className="overflow-hidden border-border/50 bg-muted/30">
      <div className="flex items-center justify-between border-b border-border/50 px-4 py-3">
        <h2 className="flex items-center gap-2 text-sm font-semibold"><Shield className="h-4 w-4" /> Active & past bans</h2>
        <span className="text-xs text-muted-foreground">{rows.length}</span>
      </div>
      {loading ? (
        <div className="flex items-center justify-center py-10"><Loader2 className="h-5 w-5 animate-spin" /></div>
      ) : rows.length === 0 ? (
        <div className="py-10 text-center text-sm text-muted-foreground">No bans on record.</div>
      ) : (
        <div className="divide-y divide-white/5">
          {rows.map((b) => {
            const expired = b.expires_at && new Date(b.expires_at) < new Date();
            return (
              <div key={b.user_id + b.banned_at} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{b.email ?? b.user_id.slice(0, 8)}</span>
                    {expired && <Badge variant="outline" className="h-4 px-1 text-[9px] uppercase border-muted text-muted-foreground">expired</Badge>}
                  </div>
                  <div className="mt-0.5 text-xs text-muted-foreground">
                    {b.reason || 'No reason'} · banned {new Date(b.banned_at).toLocaleString('en-GB')} by {b.banned_by_email ?? '—'}
                    {b.expires_at && ` · until ${new Date(b.expires_at).toLocaleString('en-GB')}`}
                  </div>
                </div>
                <Button size="sm" variant="outline" disabled={busy === b.user_id || !!expired} onClick={() => unban(b.user_id)}>
                  <ShieldCheck className="h-4 w-4" /> Unban
                </Button>
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}
