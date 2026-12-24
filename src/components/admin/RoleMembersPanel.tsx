import { useCallback, useEffect, useState } from 'react';
import { Loader2, ShieldCheck, X } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { toast } from '@/hooks/use-toast';
import { useAdminRole, type AppRole } from '@/hooks/useAdminRole';
import { adminRpc, errorMessage } from '@/lib/adminRequests';
import { AdminError } from './AdminPage';
import { useConfirm } from './useConfirm';
import { listUsers, ROLE_INFO, type UserRow } from './adminUsers';

type Member = { user_id: string; role: AppRole; email: string | null; full_name: string | null };
const nameOf = (m: Member) => m.full_name || m.email || m.user_id.slice(0, 8);

export default function RoleMembersPanel({ onOpenUser, refreshKey }: { onOpenUser: (user: UserRow) => void; refreshKey: number }) {
  const { isSuperAdmin } = useAdminRole();
  const { confirm, dialog } = useConfirm();
  const [members, setMembers] = useState<Member[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data: roles, error: rolesError } = await supabase.from('user_roles').select('user_id, role');
      if (rolesError) throw rolesError;
      const { data: people, error: peopleError } = await supabase.from('profiles').select('id, email, full_name').in('id', [...new Set((roles ?? []).map((r) => r.user_id))]);
      if (peopleError) throw peopleError;
      const byId = new Map((people ?? []).map((p) => [p.id, p]));
      setMembers((roles ?? []).map((r) => ({ user_id: r.user_id, role: r.role as AppRole, email: byId.get(r.user_id)?.email ?? null, full_name: byId.get(r.user_id)?.full_name ?? null })));
      setError(null);
    } catch (e) { setError(errorMessage(e)); }
    setLoading(false);
  }, []);
  useEffect(() => { void load(); }, [load, refreshKey]);

  const revoke = async (member: Member, label: string) => {
    if (await confirm({ title: `Remove the ${label} role?`, description: `${nameOf(member)} loses this access at once.`, confirmLabel: 'Remove role', destructive: true }) === null) return;
    setBusy(`${member.user_id}:${member.role}`);
    try {
      await adminRpc('admin_revoke_role', { _user_id: member.user_id, _role: member.role });
      toast({ title: `${label} role removed`, description: nameOf(member) });
      await load();
    } catch (e) { toast({ title: 'Role not removed', description: errorMessage(e), variant: 'destructive' }); }
    setBusy(null);
  };

  const open = async (member: Member) => {
    try {
      const { rows } = await listUsers({ search: member.email || member.user_id, limit: 10 });
      const match = rows.find((r) => r.id === member.user_id);
      if (match) onOpenUser(match);
      else toast({ title: 'User not found', variant: 'destructive' });
    } catch (e) { toast({ title: 'Could not open the user', description: errorMessage(e), variant: 'destructive' }); }
  };

  return (
    <Card className="border-border/50 bg-muted/30 p-4">
      <div className="mb-3 flex items-center gap-2">
        <ShieldCheck className="h-4 w-4 text-primary" />
        <h2 className="text-sm font-semibold">Staff roles</h2>
        {loading && <Loader2 className="ml-auto h-3.5 w-3.5 animate-spin text-muted-foreground" />}
      </div>
      <AdminError message={error} onRetry={load} />
      {!error && <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {ROLE_INFO.map((role) => {
          const list = members.filter((m) => m.role === role.key);
          return (
            <div key={role.key} className="rounded-lg border border-border/50 bg-muted/30 p-3">
              <div className="mb-2 flex items-start justify-between gap-2">
                <div>
                  <div className="text-sm font-semibold">{role.label}</div>
                  <div className="text-[11px] text-muted-foreground">{role.description}</div>
                </div>
                <Badge variant="outline" className="h-5 px-1.5 text-[10px] tabular-nums">{list.length}</Badge>
              </div>
              {list.length === 0 ? <div className="text-xs text-muted-foreground">{loading ? 'Loading…' : 'Nobody'}</div> : (
                <ul className="space-y-1.5">
                  {list.map((m) => (
                    <li key={m.user_id} className="flex items-center justify-between gap-2 rounded-md bg-muted/30 px-2 text-xs">
                      <button type="button" onClick={() => open(m)} className="min-w-0 flex-1 text-left hover:text-primary">
                        <span className="block truncate font-medium">{nameOf(m)}</span>
                        {m.full_name && m.email && <span className="block truncate text-[11px] text-muted-foreground">{m.email}</span>}
                      </button>
                      {isSuperAdmin && (
                        <Button variant="ghost" size="icon" disabled={busy !== null} onClick={() => revoke(m, role.label)} aria-label={`Remove the ${role.label} role from ${nameOf(m)}`} className="text-muted-foreground hover:text-destructive">
                          {busy === `${m.user_id}:${m.role}` ? <Loader2 className="h-4 w-4 animate-spin" /> : <X className="h-4 w-4" />}
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}
      </div>}
      <p className="mt-3 text-[11px] text-muted-foreground">{isSuperAdmin ? 'To give someone a role, open them from the list below.' : 'Only a super admin can change roles.'}</p>
      {dialog}
    </Card>
  );
}
