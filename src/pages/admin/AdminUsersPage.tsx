import { useEffect, useState, useCallback, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Textarea } from '@/components/ui/textarea';
import {
  Search, Loader2, ChevronLeft, ChevronRight, Ban, RotateCcw, CreditCard,
  ShieldOff, ShieldCheck, AlertTriangle, Trophy, Flame, Award, Sparkles, TrendingUp, Bell, Send, Crown, FlaskConical, ShieldPlus, X as XIcon,
  KeyRound, Mail, Copy, Globe2, MapPin, Languages, User as UserIcon,
} from 'lucide-react';
import { toast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';
import { planLabel as planLabelShared } from '@/lib/planNames';
import { useAdminRole, type AppRole } from '@/hooks/useAdminRole';
import { AchievementProfitAdminSection } from '@/components/admin/AchievementProfitAdminSection';

const ASSIGNABLE_ROLES: { key: AppRole; label: string; description: string }[] = [
  { key: 'super_admin', label: 'Super Admin', description: 'Full access incl. role management' },
  { key: 'admin', label: 'Admin', description: 'General admin panel access' },
  { key: 'moderator', label: 'Moderator', description: 'Moderation actions' },
  { key: 'support', label: 'Support', description: 'Read-only support tooling' },
  { key: 'analyst', label: 'Analyst', description: 'Analytics & dashboards' },
];

function ageGroup(age: number | null | undefined): string {
  const n = Number(age);
  if (!Number.isFinite(n) || n <= 0) return '18–25';
  if (n < 18) return 'Under 18';
  if (n <= 25) return '18–25';
  if (n <= 32) return '26–32';
  if (n <= 40) return '33–40';
  if (n <= 50) return '41–50';
  if (n <= 60) return '51–60';
  return '60+';
}


interface UserRow {
  id: string;
  email: string;
  created_at: string;
  last_sign_in_at: string | null;
  full_name: string | null;
  is_banned: boolean;
  ban_reason: string | null;
  plan: string;
  plan_expires_at: string | null;
  total_credits: number;
  trade_count: number;
  open_positions: number;
  is_admin_user: boolean;
  signup_platform?: string | null;
}

function formatExpiry(iso: string | null | undefined): { label: string; tone: 'ok' | 'soon' | 'expired' } | null {
  if (!iso) return null;
  const ms = new Date(iso).getTime() - Date.now();
  const days = Math.round(ms / 86400000);
  if (days < 0) return { label: `Expired ${Math.abs(days)}d ago`, tone: 'expired' };
  if (days === 0) return { label: 'Expires today', tone: 'soon' };
  if (days <= 7) return { label: `${days}d left`, tone: 'soon' };
  return { label: new Date(iso).toLocaleDateString('en-GB'), tone: 'ok' };
}

const PAGE_SIZE = 25;

const PLAN_FILTERS: { key: 'all' | 'paid' | 'starter' | 'starter_plus' | 'trader' | 'pro'; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'paid', label: 'All Subscribers' },
  { key: 'starter_plus', label: 'Basic' },
  { key: 'trader', label: 'Pro' },
  { key: 'pro', label: 'Elite' },
  { key: 'starter', label: 'Free' },
];

const PAID_PLANS = ['starter_plus', 'trader', 'pro'];

const normalizePlan = (plan: string | null | undefined) => (plan === 'free' || !plan ? 'starter' : plan);
// Display names come from the single source of truth (Free / Basic / Pro / Elite),
// never from the raw legacy DB key.
const planLabel = planLabelShared;

export default function AdminUsersPage() {
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [planFilter, setPlanFilter] = useState<typeof PLAN_FILTERS[number]['key']>('all');
  const [users, setUsers] = useState<UserRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<UserRow | null>(null);
  const [planCounts, setPlanCounts] = useState<Record<string, number>>({});
  const [showRoles, setShowRoles] = useState(false);


  useEffect(() => {
    const t = setTimeout(() => setDebounced(search), 300);
    return () => clearTimeout(t);
  }, [search]);

  // Authoritative plan counts — uses admin RPC which bypasses user_subscriptions
  // RLS (regular admins can only read their own row directly).
  const loadCounts = useCallback(async () => {
    const { data, error } = await (supabase as any).rpc('admin_list_users', {
      _search: null, _limit: 5000, _offset: 0,
    });
    if (error || !data) return;
    const rows: any[] = data?.rows ?? data?.users ?? [];
    const subs: Record<string, number> = {};
    for (const r of rows) {
      const p = normalizePlan(r?.plan as string | null | undefined);
      subs[p] = (subs[p] || 0) + 1;
    }
    setPlanCounts(subs);
  }, []);

  useEffect(() => { loadCounts(); }, [loadCounts]);

  // Deep link from other admin pages (e.g. Statistics): ?user=<id>&q=<email>
  const [searchParams, setSearchParams] = useSearchParams();
  useEffect(() => {
    const targetId = searchParams.get('user');
    if (!targetId) return;
    const q = searchParams.get('q') || targetId;
    (async () => {
      const { data } = await (supabase as any).rpc('admin_list_users', { _search: q, _limit: 10, _offset: 0 });
      const rows: UserRow[] = data?.rows ?? data?.users ?? [];
      const match = rows.find((r) => r.id === targetId);
      if (match) setSelected({ ...match, plan: normalizePlan(match.plan) });
      else toast({ title: 'User not found', variant: 'destructive' });
      const next = new URLSearchParams(searchParams);
      next.delete('user'); next.delete('q');
      setSearchParams(next, { replace: true });
    })();
  }, [searchParams, setSearchParams]);

  // When filtering by plan we pull a larger batch and filter client-side so counts
  // are accurate without changing the RPC contract.
  const load = useCallback(async () => {
    setLoading(true);
    const useClientFilter = planFilter !== 'all';
    const { data, error } = await (supabase as any).rpc('admin_list_users', {
      _search: debounced || null,
      _limit: useClientFilter ? 1000 : PAGE_SIZE,
      _offset: useClientFilter ? 0 : page * PAGE_SIZE,
    });
    if (error) toast({ title: 'Failed to load users', description: error.message, variant: 'destructive' });
    else {
      const rows: UserRow[] = data?.rows ?? data?.users ?? [];
      setUsers(rows.map((u) => ({ ...u, plan: normalizePlan(u.plan) })));
      setTotal(data?.total ?? 0);
    }
    setLoading(false);
  }, [debounced, page, planFilter]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { setPage(0); }, [debounced, planFilter]);

  const filteredUsers = planFilter === 'all'
    ? users
    : users.filter((u) => {
      const plan = normalizePlan(u.plan);
      return planFilter === 'paid' ? PAID_PLANS.includes(plan) : plan === planFilter;
    });

  const pagedUsers = planFilter === 'all'
    ? filteredUsers
    : filteredUsers.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);

  const displayTotal = planFilter === 'all' ? total : filteredUsers.length;
  const totalPages = Math.max(1, Math.ceil(displayTotal / PAGE_SIZE));

  const effectivePlanCounts: Record<string, number> = planCounts;
  const paidCount = PAID_PLANS.reduce((s, p) => s + (effectivePlanCounts[p] || 0), 0);




  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="w-full min-w-0 sm:w-auto sm:flex-1">
          <h1 className="truncate text-xl font-semibold tracking-tight sm:text-2xl">User Management</h1>

          <p className="mt-1 text-sm text-muted-foreground">
            {total.toLocaleString('en-GB')} total
            {planFilter !== 'all' && ` · showing ${filteredUsers.length.toLocaleString('en-GB')}`}
          </p>
        </div>
        <div className="flex w-full shrink-0 flex-wrap items-center gap-2 sm:w-auto">
          
          <Button
            size="sm"
            variant={showRoles ? 'secondary' : 'outline'}
            onClick={() => setShowRoles((v) => !v)}
          >
            <ShieldCheck className="h-3.5 w-3.5 mr-1.5" />
            {showRoles ? 'Hide Roles' : 'View Roles'}
          </Button>
        </div>
      </div>

      {showRoles && (
        <RoleMembersPanel
          onOpenUser={(u) => setSelected(u)}
          refreshKey={users.length}
        />
      )}



      <Card className="border-border/50 bg-muted/30 p-3 space-y-3">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Search by email or name…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="border-border/50 bg-transparent pl-9"
          />
        </div>
          <div className="grid grid-cols-2 gap-1.5 sm:flex sm:flex-wrap">
          {PLAN_FILTERS.map((f) => {
            const active = planFilter === f.key;
            const count =
              f.key === 'all' ? total :
              f.key === 'paid' ? paidCount :
              (effectivePlanCounts[f.key] || 0);
            return (
              <Button
                key={f.key}
                size="sm"
                variant={active ? 'secondary' : 'outline'}
                className="h-auto min-h-8 justify-center px-2 py-1 text-xs"
                onClick={() => setPlanFilter(f.key)}
              >
                {f.label}
                <span className={cn(
                  'ml-1.5 rounded-full px-1.5 py-0 text-[10px] tabular-nums',
                  active ? 'bg-primary/20 text-primary' : 'bg-muted/40 text-muted-foreground',
                )}>{count}</span>
              </Button>
            );
          })}
        </div>
      </Card>

      <Card className="overflow-hidden border-border/50 bg-muted/30">
        {/* Mobile: premium card stack */}
        <div className="block md:hidden p-3 space-y-3">
          {loading && pagedUsers.length === 0 ? (
            <div className="py-12 text-center text-muted-foreground"><Loader2 className="mx-auto h-5 w-5 animate-spin" /></div>
          ) : pagedUsers.length === 0 ? (
            <div className="py-12 text-center text-sm text-muted-foreground">No users found.</div>
          ) : pagedUsers.map((u) => {
            const exp = ['starter_plus','trader','pro'].includes(normalizePlan(u.plan)) ? formatExpiry(u.plan_expires_at) : null;
            return (
              <button
                key={u.id}
                onClick={() => setSelected(u)}
                className="w-full text-left rounded-2xl border border-border/50 bg-[hsl(var(--card))]/60 p-3.5 active:scale-[0.99] transition-transform"
              >
                {/* Header row */}
                <div className="flex items-center gap-3">
                  <div className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-primary/15 text-sm font-semibold text-primary">
                    {(u.full_name || u.email || '?').charAt(0).toUpperCase()}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-[15px] font-semibold leading-tight">{u.full_name || u.email}</span>
                      {u.is_admin_user && <Badge variant="outline" className="h-4 shrink-0 border-primary/40 px-1 text-[9px] uppercase tracking-wide text-primary">Admin</Badge>}
                    </div>
                    <div className="truncate text-[12px] text-muted-foreground/80">{u.email}</div>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <Badge variant="outline" className="text-[10px] px-2 py-0.5 border-border">{planLabel(u.plan)}</Badge>
                    <PlatformBadge platform={u.signup_platform} />
                  </div>
                </div>

                {/* Stats grid */}
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <MobileStat label="Credits" value={u.total_credits} />
                  <MobileStat label="Trades" value={u.trade_count} />
                  <MobileStat label="Positions" value={u.open_positions} />
                  <MobileStat label="Joined" value={new Date(u.created_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })} small />
                </div>

                {/* Status row */}
                <div className="mt-3 flex items-center justify-between border-t border-border/50 pt-2.5">
                  <span className="text-[11px] uppercase tracking-wider text-muted-foreground">Status</span>
                  <div className="flex items-center gap-2">
                    {exp && <span className={cn('text-[10px] tabular-nums', exp.tone === 'expired' && 'text-destructive', exp.tone === 'soon' && 'text-amber-400', exp.tone === 'ok' && 'text-muted-foreground')}>{exp.label}</span>}
                    {u.is_banned ? (
                      <Badge className="bg-destructive/15 text-destructive text-[10px] px-2 py-0.5">Banned</Badge>
                    ) : (
                      <Badge variant="outline" className="border-emerald-500/30 text-emerald-400 text-[10px] px-2 py-0.5">● Active</Badge>
                    )}
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {/* Desktop: table */}
        <div className="hidden md:block">
          <table className="w-full table-fixed text-sm">
            <thead className="border-b border-border/50 bg-muted/30 text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="w-[34%] px-3 py-3 text-left font-medium">User</th>
                <th className="px-3 py-3 text-left font-medium">Plan</th>
                <th className="px-3 py-3 text-right font-medium">Credits</th>
                <th className="px-3 py-3 text-right font-medium">Trades</th>
                <th className="px-3 py-3 text-right font-medium">Positions</th>
                <th className="px-3 py-3 text-left font-medium">Status</th>
                <th className="px-3 py-3 text-left font-medium">Joined · Platform</th>
              </tr>
            </thead>
            <tbody>
              {loading && pagedUsers.length === 0 ? (
                <tr><td colSpan={7} className="px-4 py-12 text-center text-muted-foreground">
                  <Loader2 className="mx-auto h-5 w-5 animate-spin" />
                </td></tr>
              ) : pagedUsers.length === 0 ? (
                <tr><td colSpan={7} className="px-4 py-12 text-center text-muted-foreground">No users found.</td></tr>
              ) : pagedUsers.map((u) => (
                <tr
                  key={u.id}
                  onClick={() => setSelected(u)}
                  className="cursor-pointer border-b border-border/50 transition-colors hover:bg-muted/40 last:border-0"
                >
                  <td className="px-3 py-3">
                    <div className="flex items-center gap-3">
                      <div className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-primary/15 text-xs font-semibold text-primary">
                        {(u.full_name || u.email || '?').charAt(0).toUpperCase()}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex min-w-0 items-center gap-1.5 truncate font-medium">
                          {u.full_name || u.email}
                          {u.is_admin_user && <Badge variant="outline" className="h-4 border-primary/40 px-1 text-[9px] uppercase tracking-wide text-primary">Admin</Badge>}
                        </div>
                        <div className="truncate text-xs text-muted-foreground">{u.email}</div>
                      </div>
                    </div>
                  </td>
                  <td className="px-3 py-3">
                    <div className="flex flex-col items-start gap-1">
                      <Badge variant="outline">{planLabel(u.plan)}</Badge>
                      {(() => {
                        const isPaid = ['starter_plus','trader','pro'].includes(normalizePlan(u.plan));
                        if (!isPaid) return null;
                        const exp = formatExpiry(u.plan_expires_at);
                        if (!exp) return null;
                        return (
                          <span className={cn(
                            'text-[10px] tabular-nums',
                            exp.tone === 'expired' && 'text-destructive',
                            exp.tone === 'soon' && 'text-amber-400',
                            exp.tone === 'ok' && 'text-muted-foreground',
                          )}>{exp.label}</span>
                        );
                      })()}
                    </div>
                  </td>
                  <td className="px-3 py-3 text-right tabular-nums">{u.total_credits}</td>
                  <td className="px-3 py-3 text-right tabular-nums">{u.trade_count}</td>
                  <td className="px-3 py-3 text-right tabular-nums">{u.open_positions}</td>
                  <td className="px-3 py-3">
                    {u.is_banned ? (
                      <Badge className="bg-destructive/15 text-destructive">Banned</Badge>
                    ) : (
                      <Badge variant="outline" className="border-emerald-500/30 text-emerald-400">Active</Badge>
                    )}
                  </td>
                  <td className="px-3 py-3 text-xs text-muted-foreground">
                    <div>{new Date(u.created_at).toLocaleDateString('en-GB')}</div>
                    <div className="mt-1"><PlatformBadge platform={u.signup_platform} /></div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/50 px-4 py-3 text-xs text-muted-foreground">
          <span>Page {page + 1} of {totalPages}</span>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" disabled={page === 0 || loading} onClick={() => setPage((p) => Math.max(0, p - 1))}>
              <ChevronLeft className="h-3.5 w-3.5" /> Prev
            </Button>
            <Button variant="outline" size="sm" disabled={page + 1 >= totalPages || loading} onClick={() => setPage((p) => p + 1)}>
              Next <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      </Card>

      {selected && (
        <UserDrawer
          user={selected}
          onClose={() => setSelected(null)}
          onMutated={(patch) => {
            if (patch) {
              setSelected((current) => current?.id === selected.id ? { ...current, ...patch } : current);
              setUsers((current) => current.map((u) => u.id === selected.id ? { ...u, ...patch } : u));
            }
            load();
          }}
        />
      )}
    </div>
  );
}

const PLATFORM_LABEL: Record<string, string> = { android: 'Android', ios: 'iOS', web: 'Website' };
function PlatformBadge({ platform }: { platform?: string | null }) {
  const label = PLATFORM_LABEL[(platform || '').toLowerCase()] || 'Unknown';
  return <Badge variant="outline" className="h-4 shrink-0 px-1 text-[9px] uppercase tracking-wide text-muted-foreground">{label}</Badge>;
}

function UserDrawer({ user, onClose, onMutated }: { user: UserRow; onClose: () => void; onMutated: (patch?: Partial<UserRow>) => void }) {
  const [detail, setDetail] = useState<any>(null);
  const [busy, setBusy] = useState(false);

  // edit credits state
  const [credits, setCredits] = useState({ daily: 0, monthly: 0, bonus: 0, purchased: 0 });
  const [banReason, setBanReason] = useState('');
  const [notif, setNotif] = useState({ title: '', body: '', deepLink: '' });
  const [sendingNotif, setSendingNotif] = useState(false);
  const [accountStatus, setAccountStatus] = useState({ is_banned: user.is_banned, ban_reason: user.ban_reason });
  const [pendingPlan, setPendingPlan] = useState<{ key: string; label: string } | null>(null);
  const [planDuration, setPlanDuration] = useState<{ amount: number; unit: 'days' | 'months' }>({ amount: 30, unit: 'days' });
  const [bonusCash, setBonusCash] = useState<{ amount: number; note: string }>({ amount: 100000, note: '' });
  const [isTester, setIsTester] = useState<boolean | null>(null);
  const [testerNote, setTesterNote] = useState('');
  const { isSuperAdmin } = useAdminRole();
  const [userRoles, setUserRoles] = useState<AppRole[] | null>(null);
  const [roleBusy, setRoleBusy] = useState<AppRole | null>(null);
  const [pwMode, setPwMode] = useState<'email' | 'manual'>('email');
  const [manualPw, setManualPw] = useState('');
  const [pwBusy, setPwBusy] = useState(false);
  const [pwLink, setPwLink] = useState<string | null>(null);

  const handleSendResetEmail = async () => {
    setPwBusy(true);
    setPwLink(null);
    const { data, error } = await supabase.functions.invoke('admin-reset-password', {
      body: { user_id: user.id, mode: 'send_email', redirect_to: `${window.location.origin}/reset-password` },
    });
    setPwBusy(false);
    if (error) {
      toast({ title: 'Reset email failed', description: error.message, variant: 'destructive' });
      return;
    }
    const link = (data as any)?.action_link ?? null;
    setPwLink(link);
    toast({ title: 'Password reset email sent', description: user.email });
  };

  const handleSetPassword = async () => {
    if (manualPw.length < 8) {
      toast({ title: 'Password too short', description: 'Minimum 8 characters.', variant: 'destructive' });
      return;
    }
    if (!confirm(`Set a new password for ${user.email}? They will be able to sign in with it immediately.`)) return;
    setPwBusy(true);
    const { error } = await supabase.functions.invoke('admin-reset-password', {
      body: { user_id: user.id, mode: 'set_password', new_password: manualPw },
    });
    setPwBusy(false);
    if (error) {
      toast({ title: 'Set password failed', description: error.message, variant: 'destructive' });
      return;
    }
    toast({ title: 'Password updated', description: 'Share the new password securely with the user.' });
    setManualPw('');
  };

  const loadUserRoles = useCallback(async () => {
    const { data, error } = await (supabase as any).rpc('admin_list_user_roles', { _user_id: user.id });
    if (error) { setUserRoles([]); return; }
    const rs: AppRole[] = Array.isArray(data)
      ? data.map((r: any) => (typeof r === 'string' ? r : r.admin_list_user_roles)).filter(Boolean)
      : [];
    setUserRoles(rs);
  }, [user.id]);

  useEffect(() => { loadUserRoles(); }, [loadUserRoles]);

  const toggleRole = async (role: AppRole, assign: boolean) => {
    setRoleBusy(role);
    const { error } = await (supabase as any).rpc(
      assign ? 'admin_assign_role' : 'admin_revoke_role',
      { _user_id: user.id, _role: role },
    );
    setRoleBusy(null);
    if (error) {
      toast({ title: assign ? 'Assign failed' : 'Revoke failed', description: error.message, variant: 'destructive' });
      return;
    }
    toast({ title: assign ? `Role granted: ${role}` : `Role revoked: ${role}` });
    loadUserRoles();
    onMutated();
  };

  const loadTester = useCallback(async () => {
    const { data } = await (supabase as any)
      .from('purchase_testers')
      .select('user_id, note')
      .eq('user_id', user.id)
      .maybeSingle();
    setIsTester(!!data);
    setTesterNote(data?.note ?? '');
  }, [user.id]);

  useEffect(() => { loadTester(); }, [loadTester]);

  const toggleTester = async (next: boolean) => {
    setBusy(true);
    const { error } = await (supabase as any).rpc('admin_set_tester', {
      _user_id: user.id, _is_tester: next, _note: next ? (testerNote.trim() || null) : null,
    });
    setBusy(false);
    if (error) {
      toast({ title: next ? 'Mark tester failed' : 'Unmark tester failed', description: error.message, variant: 'destructive' });
      return;
    }
    setIsTester(next);
    toast({
      title: next ? 'Marked as tester' : 'Unmarked as tester',
      description: next ? 'Past purchases reclassified as test/sandbox.' : 'Future purchases will count as real.',
    });
    onMutated();
  };


  const sendNotification = async () => {
    const title = notif.title.trim();
    const body = notif.body.trim();
    if (!title || !body) {
      toast({ title: 'Title and message required', variant: 'destructive' });
      return;
    }
    setSendingNotif(true);
    const data: Record<string, string> = { source: 'admin' };
    if (notif.deepLink.trim()) data.deep_link = notif.deepLink.trim();
    const { data: res, error } = await supabase.functions.invoke('send-push', {
      body: {
        user_ids: [user.id],
        title,
        body,
        data,
        category: 'announcement',
        ignore_quiet_hours: true,
        ignore_daily_cap: true,
      },
    });
    setSendingNotif(false);
    if (error) {
      toast({ title: 'Send failed', description: error.message, variant: 'destructive' });
    } else {
      const sent = (res as any)?.sent ?? 0;
      toast({ title: 'Notification sent', description: `Push delivered to ${sent} device(s). Saved to inbox.` });
      setNotif({ title: '', body: '', deepLink: '' });
    }
  };

  const refreshDetail = useCallback(async () => {
    const { data, error } = await (supabase as any).rpc('admin_user_detail', { _user_id: user.id });
    if (error) {
      toast({ title: 'Failed to refresh user', description: error.message, variant: 'destructive' });
      return null;
    }
    setDetail(data);
    const ban = data?.ban;
    const activeBan = !!ban && (!ban.expires_at || new Date(ban.expires_at).getTime() > Date.now());
    setAccountStatus({ is_banned: activeBan, ban_reason: activeBan ? ban.reason ?? null : null });
    // Single source of truth: the canonical credit ledger (remaining amounts).
    const cb = data?.credit_balance || {};
    const bonusAlive = !cb.bonus_expires_at || new Date(cb.bonus_expires_at).getTime() > Date.now();
    setCredits({
      daily: Math.max(0, cb.daily_credits ?? 0),
      monthly: Math.max(0, cb.monthly_credits ?? 0),
      bonus: bonusAlive ? Math.max(0, cb.bonus_credits ?? 0) : 0,
      purchased: Math.max(0, cb.topup_credits ?? 0),
    });
    return data;
  }, [user.id]);

  useEffect(() => {
    setAccountStatus({ is_banned: user.is_banned, ban_reason: user.ban_reason });
    refreshDetail();
  }, [refreshDetail, user.ban_reason, user.is_banned]);

  const run = async (label: string, fn: () => Promise<any>, patch?: Partial<UserRow>) => {
    setBusy(true);
    const { data, error } = await fn();
    setBusy(false);
    if (error) toast({ title: `${label} failed`, description: error.message, variant: 'destructive' });
    else {
      toast({ title: `${label} ok`, description: typeof data === 'object' ? JSON.stringify(data) : undefined });
      onMutated(patch);
      refreshDetail();
    }
  };

  const handleUnban = async () => {
    setBusy(true);
    const { error } = await supabase.functions.invoke('admin-user-ban', {
      body: { action: 'unban', user_id: user.id },
    });
    setBusy(false);
    if (error) {
      toast({ title: 'Unban failed', description: error.message, variant: 'destructive' });
      return;
    }
    const patch = { is_banned: false, ban_reason: null };
    setAccountStatus(patch);
    setDetail((current: any) => current ? { ...current, ban: null } : current);
    toast({ title: 'User unbanned', description: 'Account Status refreshed.' });
    onMutated(patch);
    refreshDetail();
  };

  const handleBan = async () => {
    const reason = banReason.trim() || null;
    setBusy(true);
    const { error } = await supabase.functions.invoke('admin-user-ban', {
      body: { action: 'ban', user_id: user.id, reason, expires_at: null },
    });
    setBusy(false);
    if (error) {
      toast({ title: 'Ban failed', description: error.message, variant: 'destructive' });
      return;
    }
    const patch = { is_banned: true, ban_reason: reason };
    setAccountStatus(patch);
    toast({ title: 'User banned', description: 'They will be signed out and blocked from using the app.' });
    onMutated(patch);
    refreshDetail();
  };

  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="right" className="w-full overflow-y-auto border-border/50 bg-background text-foreground sm:max-w-lg">
        <SheetHeader>
          <SheetTitle className="text-left">{user.full_name || user.email}</SheetTitle>
          <p className="text-left text-xs text-muted-foreground">{user.email} · {user.id.slice(0, 8)}…</p>
        </SheetHeader>

        <div className="mt-4 space-y-4">
          {/* Trading Stats */}
          <div>
            <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              <TrendingUp className="h-3 w-3" /> Trading
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Stat
                label="Trades"
                value={(() => {
                  if (!detail?.stats) return '—';
                  // Mirror app dedup: paper_trades with mode='sip' are the same event as sip_transactions,
                  // so count only regular trades + sip transactions.
                  const regular = Number(detail.stats.regular_trades ?? detail.stats.trades ?? 0);
                  const sip = Number(detail.stats.sip_transactions ?? 0);
                  return String(regular + sip);
                })()}
                hint={detail?.stats
                  ? `${detail.stats.regular_trades ?? detail.stats.trades ?? 0} regular · ${detail.stats.sip_transactions ?? 0} SIP · ${detail.stats.positions ?? 0} open · ${detail.stats.open_orders ?? 0} pending`
                  : undefined}
              />
              <Stat
                label="Total P&L"
                value={detail?.stats?.total_pnl != null ? `₹${Number(detail.stats.total_pnl).toLocaleString('en-IN', { maximumFractionDigits: 0 })}` : '—'}
                tone={detail?.stats?.total_pnl > 0 ? 'gain' : detail?.stats?.total_pnl < 0 ? 'loss' : undefined}
                hint={detail?.stats?.realized_pnl != null || detail?.stats?.unrealized_pnl != null
                  ? `Realized ₹${Number(detail.stats.realized_pnl ?? 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })} · Unrealized ₹${Number(detail.stats.unrealized_pnl ?? 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`
                  : undefined}
              />
              <Stat label="Wins / Losses" value={detail?.stats ? `${detail.stats.winning_trades ?? 0} / ${detail.stats.losing_trades ?? 0}` : '—'} />
              <Stat
                label="Volume"
                value={detail?.stats?.total_volume != null ? `₹${Number(detail.stats.total_volume).toLocaleString('en-IN', { maximumFractionDigits: 0 })}` : '—'}
              />
            </div>
          </div>

          {/* Gamification */}
          <div>
            <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              <Sparkles className="h-3 w-3" /> Gamification
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Stat
                label="Level"
                value={detail?.gamification ? `Lv ${detail.gamification.level}` : '—'}
                hint={detail?.gamification?.tag}
                icon={<Trophy className="h-3 w-3 text-warning" />}
              />
              <Stat
                label="XP"
                value={detail?.gamification?.xp != null ? Number(detail.gamification.xp).toLocaleString('en-GB') : '—'}
              />
              <Stat
                label="Achievements"
                value={(() => {
                  const total = 107;
                  const unlocked = Number(detail?.gamification?.achievements_unlocked ?? (Array.isArray(detail?.gamification?.achievement_ids) ? detail.gamification.achievement_ids.length : 0)) || 0;
                  if (!detail?.gamification) return '—';
                  const pct = total > 0 ? Math.round((unlocked / total) * 100) : 0;
                  return `${unlocked}/${total}`;
                })()}
                hint={detail?.gamification ? `${Math.round(((Number(detail?.gamification?.achievements_unlocked ?? (Array.isArray(detail?.gamification?.achievement_ids) ? detail.gamification.achievement_ids.length : 0)) || 0) / 107) * 100)}% complete` : undefined}
                icon={<Award className="h-3 w-3 text-primary" />}
              />
              <Stat
                label="Current Streak"
                value={detail?.gamification?.current_streak != null ? `${detail.gamification.current_streak}d` : '—'}
                hint={detail?.gamification?.longest_streak ? `Best: ${detail.gamification.longest_streak}d` : undefined}
                icon={<Flame className="h-3 w-3 text-orange-400" />}
              />
            </div>
            {Array.isArray(detail?.gamification?.achievement_ids) && detail.gamification.achievement_ids.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1">
                {detail.gamification.achievement_ids.slice(0, 12).map((id: string) => (
                  <Badge key={id} variant="outline" className="border-border text-[10px] capitalize text-muted-foreground">
                    {id.replace(/_/g, ' ')}
                  </Badge>
                ))}
                {detail.gamification.achievement_ids.length > 12 && (
                  <Badge variant="outline" className="border-border text-[10px] text-muted-foreground">
                    +{detail.gamification.achievement_ids.length - 12} more
                  </Badge>
                )}
              </div>
            )}
          </div>

          {/* Achievement Profit (watermark + per-achievement overrides) */}
          <AchievementProfitAdminSection userId={user.id} />

          {/* Recent Trades & Orders */}
          <Card className="border-border/50 bg-muted/30 p-3">
            <div className="mb-2 flex items-center gap-2 text-sm font-semibold">
              <TrendingUp className="h-4 w-4" /> Recent Activity
            </div>
            {!detail ? (
              <div className="grid place-items-center py-3"><Loader2 className="h-4 w-4 animate-spin text-muted-foreground" /></div>
            ) : (
              <>
                <div className="mb-1.5 text-[10px] uppercase tracking-wide text-muted-foreground">Last 25 Trades</div>
                {(!Array.isArray(detail.recent_trades) || detail.recent_trades.length === 0) ? (
                  <p className="text-xs text-muted-foreground">No trades yet.</p>
                ) : (
                  <div className="max-h-64 overflow-y-auto rounded-md border border-border/50">
                    <table className="w-full text-[11px]">
                      <thead className="sticky top-0 bg-background/95 text-muted-foreground">
                        <tr>
                          <th className="px-2 py-1 text-left font-medium">Symbol</th>
                          <th className="px-2 py-1 text-left font-medium">Side</th>
                          <th className="px-2 py-1 text-right font-medium">Qty</th>
                          <th className="px-2 py-1 text-right font-medium">Price</th>
                          <th className="px-2 py-1 text-right font-medium">P&L</th>
                          <th className="px-2 py-1 text-right font-medium">When</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(detail.recent_trades as any[]).map((t) => (
                          <tr key={t.id} className="border-t border-border/50">
                            <td className="px-2 py-1 font-mono">{t.symbol}{t.mode === 'sip' ? <span className="ml-1 text-[9px] text-primary">SIP</span> : null}</td>
                            <td className={`px-2 py-1 uppercase ${t.side === 'buy' ? 'text-gain' : 'text-loss'}`}>{t.side}</td>
                            <td className="px-2 py-1 text-right tabular-nums">{Number(t.quantity).toLocaleString('en-IN', { maximumFractionDigits: 4 })}</td>
                            <td className="px-2 py-1 text-right tabular-nums">{t.currency === 'USD' ? '$' : '₹'}{Number(t.price).toLocaleString('en-IN', { maximumFractionDigits: 2 })}</td>
                            <td className={`px-2 py-1 text-right tabular-nums ${t.pnl > 0 ? 'text-gain' : t.pnl < 0 ? 'text-loss' : 'text-muted-foreground'}`}>{t.pnl != null ? `₹${Number(t.pnl).toLocaleString('en-IN', { maximumFractionDigits: 0 })}` : '—'}</td>
                            <td className="px-2 py-1 text-right text-muted-foreground">{new Date(t.created_at).toLocaleDateString('en-GB')} {new Date(t.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                {Array.isArray(detail.recent_orders) && detail.recent_orders.length > 0 && (
                  <>
                    <div className="mb-1.5 mt-3 text-[10px] uppercase tracking-wide text-muted-foreground">Recent Limit Orders</div>
                    <div className="max-h-48 overflow-y-auto rounded-md border border-border/50">
                      <table className="w-full text-[11px]">
                        <thead className="sticky top-0 bg-background/95 text-muted-foreground">
                          <tr>
                            <th className="px-2 py-1 text-left font-medium">Symbol</th>
                            <th className="px-2 py-1 text-left font-medium">Side</th>
                            <th className="px-2 py-1 text-right font-medium">Qty</th>
                            <th className="px-2 py-1 text-right font-medium">Limit</th>
                            <th className="px-2 py-1 text-left font-medium">Status</th>
                            <th className="px-2 py-1 text-right font-medium">When</th>
                          </tr>
                        </thead>
                        <tbody>
                          {(detail.recent_orders as any[]).map((o) => (
                            <tr key={o.id} className="border-t border-border/50">
                              <td className="px-2 py-1 font-mono">{o.symbol}</td>
                              <td className={`px-2 py-1 uppercase ${o.side === 'buy' ? 'text-gain' : 'text-loss'}`}>{o.side}</td>
                              <td className="px-2 py-1 text-right tabular-nums">{Number(o.quantity).toLocaleString('en-IN', { maximumFractionDigits: 4 })}</td>
                              <td className="px-2 py-1 text-right tabular-nums">₹{Number(o.limit_price).toLocaleString('en-IN', { maximumFractionDigits: 2 })}</td>
                              <td className="px-2 py-1 capitalize text-muted-foreground">{o.status}</td>
                              <td className="px-2 py-1 text-right text-muted-foreground">{new Date(o.created_at).toLocaleDateString('en-GB')}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </>
            )}
          </Card>


          {/* Profile · Region · Market Interests */}
          <Card className="border-border/50 bg-muted/30 p-3">
            <div className="mb-2 flex items-center gap-2 text-sm font-semibold">
              <UserIcon className="h-4 w-4" /> Profile, Region & Market Interests
            </div>
            {!detail?.profile ? (
              <div className="grid place-items-center py-3"><Loader2 className="h-4 w-4 animate-spin text-muted-foreground" /></div>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-2">
                  <Stat
                    label="Region"
                    value={detail.profile.user_region === 'GLOBAL' ? '🌐 Global' : detail.profile.user_region === 'INDIA' ? '🇮🇳 India' : '—'}
                    icon={<MapPin className="h-3 w-3" />}
                  />
                  <Stat
                    label="Currency"
                    value={detail.profile.display_currency || '—'}
                    icon={<Globe2 className="h-3 w-3" />}
                  />
                  <Stat label="Country" value={detail.profile.country || '—'} />
                  <Stat label="Language" value={detail.profile.preferred_language || '—'} icon={<Languages className="h-3 w-3" />} />
                  <Stat label="Contact" value={detail.profile.contact_number || '—'} />
                  <Stat label="Gender" value={detail.profile.gender || '—'} />
                  <Stat
                    label="Age"
                    value={detail.profile.age != null ? String(detail.profile.age) : '18'}
                    hint={ageGroup(detail.profile.age ?? 18)}
                  />
                  <Stat label="Theme" value={detail.profile.theme_preference || '—'} />
                  <Stat label="Timezone" value={detail.profile.notification_timezone || '—'} />

                  <Stat
                    label="Onboarded"
                    value={detail.profile.onboarding_completed ? 'Yes' : 'No'}
                    hint={detail.profile.onboarding_completed_at ? new Date(detail.profile.onboarding_completed_at).toLocaleDateString('en-GB') : undefined}
                  />
                  <Stat
                    label="Region Chosen"
                    value={detail.profile.region_chosen_at ? new Date(detail.profile.region_chosen_at).toLocaleDateString('en-GB') : '—'}
                  />
                </div>
                <div className="mt-3">
                  <div className="mb-1.5 text-[10px] uppercase tracking-wide text-muted-foreground">Market Interest (Notifications)</div>
                  <div className="flex flex-wrap gap-1.5">
                    {(detail.profile.notification_markets || []).length === 0 ? (
                      <span className="text-xs text-muted-foreground">No markets selected</span>
                    ) : (detail.profile.notification_markets as string[]).map((m) => {
                      const label = m === 'IN_STOCKS' ? 'Indian Stocks' : m === 'US_STOCKS' ? 'US Stocks' : m === 'CRYPTO' ? 'Crypto' : m;
                      return (
                        <Badge key={m} variant="outline" className="border-primary/30 text-primary text-[10px]">
                          {label}
                        </Badge>
                      );
                    })}
                  </div>
                </div>
              </>
            )}
          </Card>

          {accountStatus.is_banned && (() => {
            const ban: any = detail?.ban || {};
            const auto = !!ban.auto_banned;
            const source: string = ban.ban_source || 'manual';
            const signals = (ban.detection_signals && typeof ban.detection_signals === 'object') ? ban.detection_signals : {};
            const expiresAt = ban.expires_at ? new Date(ban.expires_at) : null;
            const sourceLabel: Record<string, string> = {
              manual: 'Manual ban',
              rapid_trades: 'Rapid-fire trading',
              credit_abuse: 'Credit / AI quota abuse',
              rate_limit: 'Repeated rate-limit hits',
              multi_account: 'Multiple accounts on one network',
            };
            return (
              <Card className="border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <div className="flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold">{auto ? 'Auto-banned' : 'Banned'}</span>
                      <Badge className="bg-destructive/20 text-destructive text-[10px] px-1.5 py-0">{sourceLabel[source] || source}</Badge>
                      {expiresAt && <span className="text-[11px] opacity-80">expires {expiresAt.toLocaleString('en-GB')}</span>}
                    </div>
                    <div className="mt-1">{accountStatus.ban_reason || 'No reason provided'}</div>
                    {Object.keys(signals).length > 0 && (
                      <div className="mt-1.5 rounded border border-destructive/20 bg-destructive/5 p-1.5 font-mono text-[10px] leading-snug">
                        {Object.entries(signals).map(([k, v]) => (
                          <div key={k}><span className="opacity-70">{k}:</span> {String(v)}</div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </Card>
            );
          })()}

          {/* Credits */}
          <Card className="border-border/50 bg-muted/30 p-3">
            <div className="mb-2 flex items-center gap-2 text-sm font-semibold"><CreditCard className="h-4 w-4" /> Credits</div>
            <div className="grid grid-cols-2 gap-2">
              {(['daily', 'monthly', 'bonus', 'purchased'] as const).map((k) => (
                <label key={k} className="block text-xs">
                  <span className="capitalize text-muted-foreground">{k}</span>
                  <Input type="number" inputMode="numeric" value={Number.isFinite(credits[k]) ? credits[k] : 0} onChange={(e) => { const v = e.target.value; setCredits({ ...credits, [k]: v === '' ? 0 : Math.max(0, parseInt(v, 10) || 0) }); }} onFocus={(e) => e.currentTarget.select()} className="mt-1 h-9 border-border/50 bg-transparent" />
                </label>
              ))}
            </div>
            <Button size="sm" className="mt-3 w-full" disabled={busy} onClick={() => run('Save credits', () =>
              (supabase as any).rpc('admin_set_credits', { _user_id: user.id, _daily: credits.daily, _monthly: credits.monthly, _bonus: credits.bonus, _purchased: credits.purchased })
            )}>Save credits</Button>
          </Card>

          {/* Plan */}
          <Card className="border-border/50 bg-muted/30 p-3">
            <div className="mb-2 flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold"><Crown className="h-4 w-4" /> Subscription Plan</div>
              <Badge variant="outline" className="border-border text-[10px]">
                {planLabel(detail?.subscription?.plan ?? user.plan)}
              </Badge>
            </div>
            {(() => {
              const plan = normalizePlan(detail?.subscription?.plan ?? user.plan);
              const exp = detail?.subscription?.billing_cycle_end ?? user.plan_expires_at;
              const start = detail?.subscription?.billing_cycle_start;
              const isPaid = ['starter_plus','trader','pro'].includes(plan);
              if (!isPaid) return null;
              const e = formatExpiry(exp);
              return (
                <div className="mb-2 rounded-md border border-border/50 bg-muted/30 p-2 text-[11px]">
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">Expires</span>
                    <span className={cn(
                      'font-medium tabular-nums',
                      e?.tone === 'expired' && 'text-destructive',
                      e?.tone === 'soon' && 'text-amber-400',
                    )}>
                      {exp ? `${new Date(exp).toLocaleString('en-GB')} · ${e?.label ?? ''}` : 'No expiry set'}
                    </span>
                  </div>
                  {start && (
                    <div className="mt-1 flex items-center justify-between">
                      <span className="text-muted-foreground">Started</span>
                      <span className="tabular-nums text-muted-foreground">{new Date(start).toLocaleDateString('en-GB')}</span>
                    </div>
                  )}
                </div>
              );
            })()}
            <p className="mb-2 text-[11px] text-muted-foreground">
              Pick a plan. Paid plans need a duration; Starter (Free) has no billing cycle.
            </p>
            <div className="mb-3 grid grid-cols-[1fr_auto] gap-2">
              <Input
                type="number"
                min={1}
                max={planDuration.unit === 'months' ? 120 : 3650}
                value={planDuration.amount}
                onChange={(e) => setPlanDuration((d) => ({ ...d, amount: Math.max(1, parseInt(e.target.value, 10) || 1) }))}
                className="h-9 border-border/50 bg-transparent"
                aria-label="Duration (ignored for Starter)"
              />
              <div className="flex gap-1">
                {(['days', 'months'] as const).map((u) => (
                  <Button
                    key={u}
                    size="sm"
                    variant={planDuration.unit === u ? 'secondary' : 'outline'}
                    className="h-9 capitalize"
                    onClick={() => setPlanDuration((d) => ({ ...d, unit: u }))}
                  >{u}</Button>
                ))}
              </div>
            </div>
            <p className="mb-2 text-[10px] text-muted-foreground">
              Paid plans: cycle ends in ~{planDuration.unit === 'months' ? planDuration.amount * 30 : planDuration.amount} day(s). Starter ignores this.
            </p>
            <div className="grid grid-cols-2 gap-2">
              {[
                { key: 'starter', label: 'Free', variant: 'outline' as const },
                { key: 'starter_plus', label: 'Basic', variant: 'outline' as const },
                { key: 'trader', label: 'Pro', variant: 'outline' as const },
                { key: 'pro', label: 'Elite', variant: 'default' as const },
              ].map((p) => {
                const current = normalizePlan(detail?.subscription?.plan ?? user.plan) === p.key;
                return (
                  <Button
                    key={p.key}
                    size="sm"
                    variant={current ? 'secondary' : p.variant}
                    disabled={busy}
                    onClick={() => setPendingPlan({ key: p.key, label: p.label })}
                  >
                    {current ? `✓ ${p.label}` : p.label}
                  </Button>
                );
              })}
            </div>
          </Card>

          {/* Bonus Cash */}
          <Card className="border-border/50 bg-muted/30 p-3">
            <div className="mb-2 flex items-center gap-2 text-sm font-semibold">
              <CreditCard className="h-4 w-4" /> Add Bonus Cash
            </div>
            <p className="mb-2 text-[11px] text-muted-foreground">
              Credits ₹ to the user's unified paper-trading wallet (shared by stocks & crypto). Use negative to deduct.
            </p>
            <Input
              type="number"
              inputMode="numeric"
              value={bonusCash.amount}
              onChange={(e) => setBonusCash((b) => ({ ...b, amount: parseInt(e.target.value, 10) || 0 }))}
              placeholder="Amount in ₹ (e.g. 100000 for 1 lakh)"
              className="mb-2 h-9 border-border/50 bg-transparent"
            />
            <Input
              value={bonusCash.note}
              onChange={(e) => setBonusCash((b) => ({ ...b, note: e.target.value }))}
              placeholder="Note (optional, e.g. '10L loss compensation')"
              className="mb-2 h-9 border-border/50 bg-transparent"
            />
            <Button
              size="sm"
              className="w-full"
              disabled={busy || !bonusCash.amount}
              onClick={() => {
                const sign = bonusCash.amount >= 0 ? '+' : '';
                if (!confirm(`${sign}₹${bonusCash.amount.toLocaleString('en-IN')} to ${user.email}'s wallet?`)) return;
                run('Add bonus cash', async () => {
                  const res: any = await (supabase as any).rpc('admin_add_bonus_cash', {
                    _user_id: user.id,
                    _market: 'stock',
                    _amount: bonusCash.amount,
                    _note: bonusCash.note.trim() || null,
                  });
                  // If admin targeted themselves, refresh local balance immediately
                  const { data: auth } = await supabase.auth.getUser();
                  if (auth?.user?.id === user.id) {
                    const newBalance = Number(res?.data?.new_balance ?? NaN);
                    if (Number.isFinite(newBalance)) {
                      window.dispatchEvent(new CustomEvent('portfolio-balance-updated', { detail: { balance: newBalance } }));
                    }
                  }
                  return res;
                });
              }}
            >
              {bonusCash.amount >= 0 ? 'Add' : 'Deduct'} ₹{Math.abs(bonusCash.amount).toLocaleString('en-IN')}
            </Button>
          </Card>

          {/* Roles (super admin only) */}
          {isSuperAdmin && (
            <Card className="border-border/50 bg-muted/30 p-3">
              <div className="mb-2 flex items-center justify-between">
                <div className="flex items-center gap-2 text-sm font-semibold"><ShieldPlus className="h-4 w-4" /> Admin Roles</div>
                {userRoles && userRoles.length > 0 && (
                  <Badge variant="outline" className="border-primary/40 text-[10px] uppercase text-primary">{userRoles.length} active</Badge>
                )}
              </div>
              <p className="mb-3 text-[11px] text-muted-foreground">
                Grant or revoke admin panel roles for this user. Changes are audited.
              </p>
              {userRoles === null ? (
                <div className="grid place-items-center py-3"><Loader2 className="h-4 w-4 animate-spin text-muted-foreground" /></div>
              ) : (
                <div className="space-y-1.5">
                  {ASSIGNABLE_ROLES.map((r) => {
                    const has = userRoles.includes(r.key);
                    const isBusy = roleBusy === r.key;
                    return (
                      <div key={r.key} className="flex items-center gap-2 rounded-md border border-border/50 bg-muted/30 px-2.5 py-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 text-xs font-medium">
                            {r.label}
                            {has && <Badge variant="outline" className="h-4 border-emerald-500/30 px-1 text-[9px] uppercase text-emerald-400">Active</Badge>}
                          </div>
                          <div className="truncate text-[10px] text-muted-foreground">{r.description}</div>
                        </div>
                        {has ? (
                          <Button size="sm" variant="outline" className="h-7 px-2 text-[11px]" disabled={isBusy} onClick={() => toggleRole(r.key, false)}>
                            {isBusy ? <Loader2 className="h-3 w-3 animate-spin" /> : <><XIcon className="h-3 w-3" /> Revoke</>}
                          </Button>
                        ) : (
                          <Button size="sm" className="h-7 px-2 text-[11px]" disabled={isBusy} onClick={() => toggleRole(r.key, true)}>
                            {isBusy ? <Loader2 className="h-3 w-3 animate-spin" /> : 'Assign'}
                          </Button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>
          )}

          <Card className="border-border/50 bg-muted/30 p-3">
            <div className="mb-2 flex items-center gap-2 text-sm font-semibold"><Ban className="h-4 w-4" /> Account Status</div>
            {accountStatus.is_banned ? (
              <Button size="sm" variant="outline" disabled={busy} className="w-full" onClick={handleUnban}>
                <ShieldCheck className="h-4 w-4" /> Unban user
              </Button>
            ) : (
              <>
                <Input placeholder="Reason (optional)" value={banReason} onChange={(e) => setBanReason(e.target.value)} className="mb-2 h-9 border-border/50 bg-transparent" />
                <Button size="sm" variant="destructive" disabled={busy} className="w-full" onClick={handleBan}><ShieldOff className="h-4 w-4" /> Ban user</Button>
              </>
            )}
          </Card>

          {/* Password Reset */}
          <Card className="border-border/50 bg-muted/30 p-3">
            <div className="mb-2 flex items-center gap-2 text-sm font-semibold">
              <KeyRound className="h-4 w-4" /> Password Reset
            </div>
            <p className="mb-2 text-[11px] text-muted-foreground">
              Send a recovery email to the user, or set a temporary password manually and share it securely.
            </p>
            <div className="mb-3 flex gap-1">
              {(['email', 'manual'] as const).map((m) => (
                <Button
                  key={m}
                  size="sm"
                  variant={pwMode === m ? 'secondary' : 'outline'}
                  className="h-8 flex-1 capitalize"
                  onClick={() => { setPwMode(m); setPwLink(null); }}
                >
                  {m === 'email' ? <><Mail className="h-3.5 w-3.5" /> Email link</> : <><KeyRound className="h-3.5 w-3.5" /> Set password</>}
                </Button>
              ))}
            </div>
            {pwMode === 'email' ? (
              <>
                <Button size="sm" className="w-full" disabled={pwBusy} onClick={handleSendResetEmail}>
                  {pwBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                  <span className="ml-2">Send reset email to {user.email}</span>
                </Button>
                {pwLink && (
                  <div className="mt-2 rounded-md border border-border bg-muted/40 p-2">
                    <div className="mb-1 text-[10px] uppercase tracking-wide text-muted-foreground">Recovery link (admin copy)</div>
                    <div className="flex items-center gap-2">
                      <code className="flex-1 truncate text-[10px] text-muted-foreground">{pwLink}</code>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 px-2"
                        onClick={() => { navigator.clipboard.writeText(pwLink); toast({ title: 'Link copied' }); }}
                      >
                        <Copy className="h-3 w-3" />
                      </Button>
                    </div>
                  </div>
                )}
              </>
            ) : (
              <>
                <Input
                  type="text"
                  placeholder="New password (min 8 chars)"
                  value={manualPw}
                  onChange={(e) => setManualPw(e.target.value)}
                  className="mb-2 h-9 border-border/50 bg-transparent font-mono"
                />
                <div className="mb-2 flex gap-1">
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 flex-1 text-[11px]"
                    onClick={() => {
                      const chars = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
                      let p = '';
                      const arr = new Uint32Array(14);
                      crypto.getRandomValues(arr);
                      for (let i = 0; i < arr.length; i++) p += chars[arr[i] % chars.length];
                      setManualPw(p);
                    }}
                  >
                    Generate strong password
                  </Button>
                  {manualPw && (
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-7 px-2"
                      onClick={() => { navigator.clipboard.writeText(manualPw); toast({ title: 'Password copied' }); }}
                    >
                      <Copy className="h-3 w-3" />
                    </Button>
                  )}
                </div>
                <Button size="sm" variant="destructive" className="w-full" disabled={pwBusy || manualPw.length < 8} onClick={handleSetPassword}>
                  {pwBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />}
                  <span className="ml-2">Set new password</span>
                </Button>
              </>
            )}
          </Card>



          {/* Tester flag */}
          <Card className="border-border/50 bg-muted/30 p-3">
            <div className="mb-2 flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <FlaskConical className="h-4 w-4" /> Purchase Tester
              </div>
              {isTester && (
                <Badge variant="outline" className="border-amber-500/40 text-[10px] uppercase text-amber-400">Tester</Badge>
              )}
            </div>
            <p className="mb-2 text-[11px] text-muted-foreground">
              When enabled, all purchases by this user are tagged as test/sandbox and excluded from real revenue.
              Toggling on also reclassifies their existing purchases.
            </p>
            {!isTester && (
              <Input
                placeholder="Note (optional, e.g. 'QA account')"
                value={testerNote}
                onChange={(e) => setTesterNote(e.target.value)}
                className="mb-2 h-9 border-border/50 bg-transparent"
              />
            )}
            {isTester === null ? (
              <Button size="sm" variant="outline" className="w-full" disabled><Loader2 className="h-4 w-4 animate-spin" /></Button>
            ) : isTester ? (
              <Button size="sm" variant="outline" className="w-full" disabled={busy} onClick={() => toggleTester(false)}>
                Unmark as tester
              </Button>
            ) : (
              <Button size="sm" className="w-full" disabled={busy} onClick={() => toggleTester(true)}>
                Mark as tester
              </Button>
            )}
          </Card>

          {/* Send Notification */}
          <Card className="border-border/50 bg-muted/30 p-3">
            <div className="mb-2 flex items-center gap-2 text-sm font-semibold"><Bell className="h-4 w-4" /> Send Notification</div>

            <p className="mb-2 text-[11px] text-muted-foreground">
              Sends a push + inbox message to this user only. Bypasses quiet hours and daily cap.
            </p>
            <Input
              placeholder="Title"
              value={notif.title}
              onChange={(e) => setNotif({ ...notif, title: e.target.value })}
              maxLength={80}
              className="mb-2 h-9 border-border/50 bg-transparent"
            />
            <Textarea
              placeholder="Message"
              value={notif.body}
              onChange={(e) => setNotif({ ...notif, body: e.target.value })}
              maxLength={300}
              rows={3}
              className="mb-2 border-border/50 bg-transparent"
            />
            <Input
              placeholder="Deep link (optional, e.g. /credits)"
              value={notif.deepLink}
              onChange={(e) => setNotif({ ...notif, deepLink: e.target.value })}
              className="mb-2 h-9 border-border/50 bg-transparent"
            />
            <Button size="sm" className="w-full" disabled={sendingNotif} onClick={sendNotification}>
              {sendingNotif ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              <span className="ml-2">Send notification</span>
            </Button>
          </Card>

          {/* Reset portfolio */}
          <Card className="border-border/50 bg-muted/30 p-3">
            <div className="mb-2 flex items-center gap-2 text-sm font-semibold"><RotateCcw className="h-4 w-4" /> Reset Portfolio</div>
            <p className="mb-3 text-xs text-muted-foreground">Deletes all trades, positions, orders, and resets balance to ₹10,00,000. Irreversible.</p>
            <Button size="sm" variant="destructive" disabled={busy} className="w-full" onClick={() => {
              if (!confirm(`Reset portfolio for ${user.email}? This cannot be undone.`)) return;
              run('Reset portfolio', () => (supabase as any).rpc('admin_reset_portfolio', { _user_id: user.id }));
            }}>Reset portfolio</Button>
          </Card>

          {/* Delete user — super-admin only */}
          {isSuperAdmin && (
            <Card className="border-destructive/30 bg-destructive/5 p-3">
              <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-destructive">
                <XIcon className="h-4 w-4" /> Delete user
              </div>
              <p className="mb-3 text-xs text-muted-foreground">
                Permanently deletes the auth account, profile, portfolio, subscriptions, credits, and
                all related data. Irreversible — only super admins can perform this.
              </p>
              <Button
                size="sm"
                variant="destructive"
                disabled={busy}
                className="w-full"
                onClick={async () => {
                  const typed = prompt(`Type DELETE ${user.email} to confirm permanent deletion`);
                  if (typed !== `DELETE ${user.email}`) {
                    if (typed != null) toast({ title: 'Confirmation did not match — nothing deleted.' });
                    return;
                  }
                  setBusy(true);
                  const { error } = await supabase.functions.invoke('admin-user-delete', {
                    body: { user_id: user.id },
                  });
                  setBusy(false);
                  if (error) {
                    toast({ title: 'Delete failed', description: error.message, variant: 'destructive' });
                    return;
                  }
                  toast({ title: 'User deleted', description: user.email });
                  onMutated();
                  onClose();
                }}
              >
                <XIcon className="h-4 w-4" /> Delete user permanently
              </Button>
            </Card>
          )}

          <p className="pt-2 text-center text-[10px] text-muted-foreground">Impersonate user — coming soon</p>
        </div>
      </SheetContent>


      <AlertDialog open={!!pendingPlan} onOpenChange={(o) => !o && setPendingPlan(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {pendingPlan?.key === 'starter'
                ? `Downgrade to ${pendingPlan?.label} (Free)?`
                : `Grant ${pendingPlan?.label} for ${planDuration.amount} ${planDuration.unit}?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              This will immediately switch <span className="font-medium text-foreground">{user.email}</span> to{' '}
              <span className="font-medium text-foreground">{pendingPlan?.label}</span>
              {pendingPlan?.key === 'starter'
                ? `. Daily and monthly credits will reset to 0 and no billing cycle will be set.`
                : `, reset their monthly credits, and start a fresh billing cycle ending in ~${planDuration.unit === 'months' ? planDuration.amount * 30 : planDuration.amount} day(s).`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (!pendingPlan) return;
                const p = pendingPlan;
                const days = planDuration.unit === 'months' ? planDuration.amount * 30 : planDuration.amount;
                setPendingPlan(null);
                run(`Set plan ${p.label}`, () =>
                  (supabase as any).rpc('admin_set_plan', { _user_id: user.id, _plan: p.key, _duration_days: days })
                );
              }}
            >
              Confirm change
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Sheet>
  );
}

function Stat({ label, value, hint, icon, tone }: { label: string; value: any; hint?: string; icon?: React.ReactNode; tone?: 'gain' | 'loss' }) {
  return (
    <div className="rounded-md border border-border/50 bg-muted/30 px-3 py-2">
      <div className="flex items-center gap-1 text-[10px] uppercase tracking-wide text-muted-foreground">
        {icon}{label}
      </div>
      <div className={cn('mt-0.5 text-sm font-semibold tabular-nums', tone === 'gain' && 'text-emerald-400', tone === 'loss' && 'text-destructive')}>{value}</div>
      {hint && <div className="text-[10px] text-muted-foreground">{hint}</div>}
    </div>
  );
}

interface RoleMember {
  user_id: string;
  email: string | null;
  full_name: string | null;
}

function RoleMembersPanel({ onOpenUser, refreshKey }: { onOpenUser: (u: UserRow) => void; refreshKey: number }) {
  const { isSuperAdmin } = useAdminRole();
  const [loading, setLoading] = useState(true);
  const [byRole, setByRole] = useState<Record<AppRole, RoleMember[]>>({
    super_admin: [], admin: [], moderator: [], support: [], analyst: [],
  });
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    // Read role assignments directly (RLS allows admins to SELECT user_roles).
    const { data: roleRows, error: rolesErr } = await (supabase as any)
      .from('user_roles')
      .select('user_id, role');
    if (rolesErr) {
      toast({ title: 'Failed to load roles', description: rolesErr.message, variant: 'destructive' });
      setLoading(false);
      return;
    }
    const userIds = Array.from(new Set((roleRows ?? []).map((r: any) => r.user_id)));
    let profilesById: Record<string, { email: string | null; full_name: string | null }> = {};
    if (userIds.length > 0) {
      const { data: profs } = await (supabase as any)
        .from('profiles')
        .select('id, email, full_name')
        .in('id', userIds);
      for (const p of (profs ?? []) as any[]) {
        profilesById[p.id] = { email: p.email ?? null, full_name: p.full_name ?? null };
      }
    }
    const grouped: Record<AppRole, RoleMember[]> = {
      super_admin: [], admin: [], moderator: [], support: [], analyst: [],
    };
    for (const r of (roleRows ?? []) as any[]) {
      const role = r.role as AppRole;
      if (!grouped[role]) continue;
      const prof = profilesById[r.user_id] ?? { email: null, full_name: null };
      grouped[role].push({ user_id: r.user_id, email: prof.email, full_name: prof.full_name });
    }
    setByRole(grouped);
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load, refreshKey]);

  const handleRevoke = async (userId: string, role: AppRole) => {
    if (!confirm(`Revoke ${role.replace('_', ' ')} from this user?`)) return;
    setBusy(`${userId}:${role}`);
    const { error } = await (supabase as any).rpc('admin_revoke_role', {
      _user_id: userId, _role: role,
    });
    setBusy(null);
    if (error) {
      toast({ title: 'Revoke failed', description: error.message, variant: 'destructive' });
      return;
    }
    toast({ title: `Revoked ${role}` });
    load();
  };

  const openAsUser = async (m: RoleMember) => {
    // Best-effort hydrate full user row via admin_list_users search; fall back
    // to a minimal stub so the drawer still opens.
    const { data } = await (supabase as any).rpc('admin_list_users', {
      _search: m.email || m.user_id, _limit: 5, _offset: 0,
    });
    const rows: UserRow[] = (data?.rows ?? data?.users ?? []) as UserRow[];
    const match = rows.find((r) => r.id === m.user_id) ?? rows[0];
    if (match) {
      onOpenUser({ ...match, plan: normalizePlan(match.plan) });
    } else {
      onOpenUser({
        id: m.user_id, email: m.email ?? '', created_at: '', last_sign_in_at: null,
        full_name: m.full_name, is_banned: false, ban_reason: null,
        plan: 'starter', plan_expires_at: null, total_credits: 0,
        trade_count: 0, open_positions: 0, is_admin_user: true,
      });
    }
  };

  return (
    <Card className="border-border/50 bg-muted/30 p-4">
      <div className="mb-3 flex items-center gap-2">
        <ShieldCheck className="h-4 w-4 text-primary" />
        <h2 className="text-sm font-semibold">Admin Roles & Members</h2>
        {loading && <Loader2 className="ml-auto h-3.5 w-3.5 animate-spin text-muted-foreground" />}
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {ASSIGNABLE_ROLES.map((roleDef) => {
          const members = byRole[roleDef.key] ?? [];
          return (
            <div
              key={roleDef.key}
              className="rounded-lg border border-border/50 bg-muted/30 p-3"
            >
              <div className="mb-2 flex items-center justify-between">
                <div>
                  <div className="text-sm font-semibold capitalize">{roleDef.label}</div>
                  <div className="text-[10px] text-muted-foreground">{roleDef.description}</div>
                </div>
                <Badge variant="outline" className="h-5 px-1.5 text-[10px] tabular-nums">
                  {members.length}
                </Badge>
              </div>
              {members.length === 0 ? (
                <div className="text-xs text-muted-foreground italic">No members</div>
              ) : (
                <ul className="space-y-1.5">
                  {members.map((m) => {
                    const key = `${m.user_id}:${roleDef.key}`;
                    return (
                      <li
                        key={key}
                        className="flex items-center justify-between gap-2 rounded-md bg-muted/30 px-2 py-1.5 text-xs"
                      >
                        <button
                          onClick={() => openAsUser(m)}
                          className="flex min-w-0 flex-1 items-center gap-2 text-left hover:text-primary"
                        >
                          <div className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-primary/15 text-[10px] font-semibold text-primary">
                            {(m.full_name || m.email || '?').charAt(0).toUpperCase()}
                          </div>
                          <div className="min-w-0">
                            <div className="truncate font-medium">{m.full_name || m.email || m.user_id.slice(0, 8)}</div>
                            {m.full_name && m.email && (
                              <div className="truncate text-[10px] text-muted-foreground">{m.email}</div>
                            )}
                          </div>
                        </button>
                        {isSuperAdmin && (
                          <button
                            onClick={() => handleRevoke(m.user_id, roleDef.key)}
                            disabled={busy === key}
                            className="shrink-0 rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive disabled:opacity-50"
                            title="Revoke role"
                          >
                            {busy === key ? <Loader2 className="h-3 w-3 animate-spin" /> : <XIcon className="h-3 w-3" />}
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          );
        })}
      </div>
      {!isSuperAdmin && (
        <p className="mt-3 text-[10px] text-muted-foreground">
          Only Super Admins can assign or revoke roles. Open a user from the table below to manage their roles.
        </p>
      )}
    </Card>
  );
}

function MobileStat({ label, value, small }: { label: string; value: ReactNode; small?: boolean }) {
  return (
    <div className="rounded-xl bg-muted/40 border border-border/50 px-3 py-2">
      <div className="text-[10px] uppercase tracking-wider text-muted-foreground/80">{label}</div>
      <div className={cn('font-semibold tabular-nums text-foreground mt-0.5', small ? 'text-[12px]' : 'text-[15px]')}>{value}</div>
    </div>
  );
}


