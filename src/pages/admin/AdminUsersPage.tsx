import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Loader2, Search, ShieldCheck } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { AdminError, AdminPageHeader } from '@/components/admin/AdminPage';
import RoleMembersPanel from '@/components/admin/RoleMembersPanel';
import UserDetailSheet from '@/components/admin/UserDetailSheet';
import { isPaid, listUsers, planExpiry, type PlanFilter, type UserRow } from '@/components/admin/adminUsers';
import { toast } from '@/hooks/use-toast';
import { useAdminRole } from '@/hooks/useAdminRole';
import { adminRpc, errorMessage } from '@/lib/adminRequests';
import { PLAN_LABELS, planLabel } from '@/lib/planNames';
import { cn } from '@/lib/utils';

const PAGE_SIZE = 25;
const FILTERS: { key: PlanFilter; label: string }[] = [
  { key: 'all', label: 'Everyone' },
  { key: 'paid', label: 'All paid' },
  { key: 'starter_plus', label: PLAN_LABELS.basic },
  { key: 'trader', label: PLAN_LABELS.pro },
  { key: 'pro', label: PLAN_LABELS.elite },
  { key: 'starter', label: PLAN_LABELS.free },
];
const PLATFORM: Record<string, string> = { android: 'Android', ios: 'iOS', web: 'Website' };

const count = (n: number | undefined) => (n == null ? '—' : n.toLocaleString('en-IN'));
const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const nameOf = (u: UserRow) => u.full_name || u.email || u.id.slice(0, 8);

export default function AdminUsersPage() {
  const { has } = useAdminRole();
  const [search, setSearch] = useState('');
  // One object, so a new search and "back to page 1" cause a single request.
  const [query, setQuery] = useState<{ search: string; plan: PlanFilter; page: number }>({ search: '', plan: 'all', page: 0 });
  const [users, setUsers] = useState<UserRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [counts, setCounts] = useState<Partial<Record<PlanFilter, number>>>({});
  const [selected, setSelected] = useState<UserRow | null>(null);
  const [showRoles, setShowRoles] = useState(false);
  const [version, setVersion] = useState(0);
  const latest = useRef(0);

  useEffect(() => {
    const next = search.trim();
    const timer = setTimeout(() => setQuery((q) => (q.search === next ? q : { ...q, search: next, page: 0 })), 300);
    return () => clearTimeout(timer);
  }, [search]);

  const loadCounts = useCallback(async () => {
    try {
      const [plans, everyone] = await Promise.all([adminRpc<Record<string, number>>('admin_plan_breakdown'), listUsers({ limit: 1 })]);
      setCounts({
        all: everyone.total, paid: plans.paid_total, starter_plus: plans.starter_plus, trader: plans.trader, pro: plans.pro,
        starter: Math.max(0, everyone.total - plans.paid_total),
      });
    } catch (e) { console.warn('[admin users] plan counts failed', e); } // the buttons then show a dash
  }, []);
  useEffect(() => { void loadCounts(); }, [loadCounts]);

  const load = useCallback(async () => {
    const request = ++latest.current;
    setLoading(true);
    try {
      const { rows, total: found } = await listUsers({ search: query.search, plan: query.plan, limit: PAGE_SIZE, offset: query.page * PAGE_SIZE });
      if (request !== latest.current) return;
      setUsers(rows);
      setTotal(found);
      setError(null);
    } catch (e) {
      if (request !== latest.current) return;
      setError(errorMessage(e));
    }
    setLoading(false);
  }, [query]);
  useEffect(() => { void load(); }, [load]);

  // Links from other admin pages: ?user=<id>&q=<email>
  const [params, setParams] = useSearchParams();
  const linkedId = params.get('user');
  const linkedSearch = params.get('q');
  useEffect(() => {
    if (!linkedId) return;
    let active = true;
    listUsers({ search: linkedSearch || linkedId, limit: 25 }).then(({ rows }) => {
      if (!active) return;
      const match = rows.find((r) => r.id === linkedId);
      if (match) setSelected(match);
      else toast({ title: 'User not found', variant: 'destructive' });
      setParams({}, { replace: true });
    }, (e) => { if (active) toast({ title: 'Could not open the user', description: errorMessage(e), variant: 'destructive' }); });
    return () => { active = false; };
  }, [linkedId, linkedSearch, setParams]);

  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const empty = error ? 'Could not load the users.' : 'No users match.';

  return (
    <div className="space-y-4">
      <AdminPageHeader title="Users" description={error || (loading && !users.length) ? undefined : `${count(total)} ${query.search || query.plan !== 'all' ? 'match' : 'in total'}`}>
        {has('admin') && (
          <Button size="sm" variant={showRoles ? 'secondary' : 'outline'} aria-expanded={showRoles} onClick={() => setShowRoles((v) => !v)}>
            <ShieldCheck className="h-3.5 w-3.5" /> {showRoles ? 'Hide staff' : 'Show staff'}
          </Button>
        )}
      </AdminPageHeader>

      {showRoles && <RoleMembersPanel onOpenUser={setSelected} refreshKey={version} />}

      <Card className="space-y-3 border-border/50 bg-muted/30 p-3">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input type="search" placeholder="Search by email, name or ID" aria-label="Search users" value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9" />
        </div>
        <div className="grid grid-cols-2 gap-1.5 sm:flex sm:flex-wrap" role="group" aria-label="Filter by plan">
          {FILTERS.map((f) => {
            const active = query.plan === f.key;
            return (
              <Button key={f.key} size="sm" variant={active ? 'secondary' : 'outline'} aria-pressed={active} className="px-2 text-xs" onClick={() => setQuery((q) => ({ ...q, plan: f.key, page: 0 }))}>
                {f.label}
                <span className={cn('ml-1 rounded-full px-1.5 text-[10px] tabular-nums', active ? 'bg-primary/20 text-primary' : 'bg-muted/40 text-muted-foreground')}>{count(counts[f.key])}</span>
              </Button>
            );
          })}
        </div>
      </Card>

      <AdminError message={error} onRetry={load} />

      <Card className={cn('admin-record-list overflow-hidden border-border/50 bg-muted/30', loading && users.length > 0 && 'opacity-60')} aria-busy={loading}>
        <div className="block space-y-3 p-3 md:hidden">
          {users.length === 0 ? <Placeholder loading={loading}>{empty}</Placeholder> : users.map((u) => (
            <Button key={u.id} variant="ghost" onClick={() => setSelected(u)} className="block h-auto w-full rounded-lg border-b border-border/50 p-3 text-left last:border-b-0 hover:bg-muted/30">
              <div className="flex items-center gap-3">
                <Initial user={u} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5"><span className="truncate text-[15px] font-semibold leading-tight">{nameOf(u)}</span>{u.is_admin_user && <StaffBadge />}</div>
                  <div className="truncate text-xs text-muted-foreground">{u.email}</div>
                </div>
                <Badge variant="outline" className="shrink-0 text-[10px]">{planLabel(u.plan)}</Badge>
              </div>
              <div className="mt-3 grid grid-cols-3 gap-2">
                <MobileStat label="Credits" value={u.total_credits} />
                <MobileStat label="Trades" value={u.trade_count} />
                <MobileStat label="Positions" value={u.open_positions} />
              </div>
              <div className="mt-3 flex items-center justify-between gap-2 border-t border-border/50 pt-2.5 text-[11px] text-muted-foreground">
                <span>Joined {day(u.created_at)}, {PLATFORM[(u.signup_platform || '').toLowerCase()] || 'platform unknown'}</span>
                <span className="flex items-center gap-2"><Expiry user={u} /><StatusBadge banned={u.is_banned} /></span>
              </div>
            </Button>
          ))}
        </div>

        <div className="hidden md:block">
          <table className="w-full table-fixed text-sm">
            <thead className="border-b border-border/50 bg-muted/30 text-xs text-muted-foreground">
              <tr>
                <th className="w-[34%] px-3 text-left">User</th>
                <th className="px-3 text-left">Plan</th>
                <th className="px-3 text-right">Credits</th>
                <th className="px-3 text-right">Trades</th>
                <th className="px-3 text-right">Positions</th>
                <th className="px-3 text-left">Status</th>
                <th className="px-3 text-left">Joined</th>
              </tr>
            </thead>
            <tbody>
              {users.length === 0 ? <tr><td colSpan={7}><Placeholder loading={loading}>{empty}</Placeholder></td></tr> : users.map((u) => (
                <tr key={u.id} onClick={() => setSelected(u)} className="cursor-pointer border-b border-border/50 last:border-0">
                  <td className="px-3 py-2">
                    <button type="button" onClick={(e) => { e.stopPropagation(); setSelected(u); }} className="flex w-full items-center gap-3 rounded-md text-left">
                      <Initial user={u} />
                      <span className="min-w-0 flex-1">
                        <span className="flex min-w-0 items-center gap-1.5"><span className="truncate font-medium">{nameOf(u)}</span>{u.is_admin_user && <StaffBadge />}</span>
                        <span className="block truncate text-xs text-muted-foreground">{u.email}</span>
                      </span>
                    </button>
                  </td>
                  <td className="px-3 py-2"><div className="flex flex-col items-start gap-1"><Badge variant="outline">{planLabel(u.plan)}</Badge><Expiry user={u} /></div></td>
                  <td className="px-3 py-2 text-right tabular-nums">{count(u.total_credits)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{count(u.trade_count)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{count(u.open_positions)}</td>
                  <td className="px-3 py-2"><StatusBadge banned={u.is_banned} /></td>
                  <td className="px-3 py-2 text-xs text-muted-foreground"><div>{day(u.created_at)}</div><div>{PLATFORM[(u.signup_platform || '').toLowerCase()] || 'Unknown'}</div></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/50 px-4 py-3 text-xs text-muted-foreground">
          <span>Page {query.page + 1} of {pages}</span>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" disabled={query.page === 0 || loading} onClick={() => setQuery((q) => ({ ...q, page: q.page - 1 }))}><ChevronLeft className="h-3.5 w-3.5" /> Previous</Button>
            <Button variant="outline" size="sm" disabled={query.page + 1 >= pages || loading} onClick={() => setQuery((q) => ({ ...q, page: q.page + 1 }))}>Next <ChevronRight className="h-3.5 w-3.5" /></Button>
          </div>
        </div>
      </Card>

      {selected && (
        <UserDetailSheet
          key={selected.id}
          user={selected}
          onClose={() => setSelected(null)}
          onChanged={() => { setVersion((v) => v + 1); void load(); void loadCounts(); }}
        />
      )}
    </div>
  );
}

function Placeholder({ loading, children }: { loading: boolean; children: ReactNode }) {
  return <div className="py-12 text-center text-sm text-muted-foreground">{loading ? <Loader2 className="mx-auto h-5 w-5 animate-spin" aria-label="Loading" /> : children}</div>;
}
function Initial({ user }: { user: UserRow }) {
  return <span aria-hidden className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-primary/15 text-sm font-semibold text-primary">{nameOf(user).charAt(0).toUpperCase()}</span>;
}
function StaffBadge() {
  return <Badge variant="outline" className="h-4 shrink-0 border-primary/40 px-1 text-[10px] text-primary">Staff</Badge>;
}
function StatusBadge({ banned }: { banned: boolean }) {
  return banned ? <Badge className="bg-destructive/15 text-destructive">Suspended</Badge> : <Badge variant="outline" className="border-gain/30 text-gain">Active</Badge>;
}
function Expiry({ user }: { user: UserRow }) {
  const expiry = isPaid(user.plan) ? planExpiry(user.plan_expires_at) : null;
  return expiry ? <span className={cn('text-[11px] tabular-nums', expiry.className)}>{expiry.label}</span> : null;
}
function MobileStat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg border border-border/50 bg-muted/40 px-3 py-2">
      <div className="text-[11px] text-muted-foreground">{label}</div>
      <div className="mt-0.5 text-[15px] font-semibold tabular-nums">{count(value)}</div>
    </div>
  );
}
