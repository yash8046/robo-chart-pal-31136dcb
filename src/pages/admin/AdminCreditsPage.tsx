import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Loader2, Search } from 'lucide-react';
import { AdminError, AdminPageHeader, RefreshButton } from '@/components/admin/AdminPage';
import { listUsers, type UserRow } from '@/components/admin/adminUsers';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { toast } from '@/hooks/use-toast';
import { useAdminRole } from '@/hooks/useAdminRole';
import { adminRpc, errorMessage } from '@/lib/adminRequests';
import { planLabel } from '@/lib/planNames';

type Summary = {
  total_users: number; total_daily: number; total_monthly: number; total_bonus: number; total_purchased: number;
  used_today: number; used_month: number; plans: { plan: string; users: number }[];
};
type Holder = Pick<UserRow, 'id' | 'email' | 'full_name' | 'plan' | 'total_credits'>;

const count = (n: number | undefined) => (n == null ? '—' : Number(n).toLocaleString('en-IN'));

export default function AdminCreditsPage() {
  const { isSuperAdmin, has } = useAdminRole();
  const [summary, setSummary] = useState<Summary | null>(null);
  const [top, setTop] = useState<Holder[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Holder | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [totals, holders] = await Promise.all([
        adminRpc<Summary>('admin_credits_summary'),
        adminRpc<Holder[] | null>('admin_top_credit_users', { _limit: 25 }),
      ]);
      setSummary(totals);
      setTop(holders ?? []);
      setError(null);
    } catch (e) { setError(errorMessage(e)); }
    setLoading(false);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const tiles: [string, number | undefined][] = [
    ['Daily credits left', summary?.total_daily], ['Monthly credits left', summary?.total_monthly],
    ['Bonus credits left', summary?.total_bonus], ['Bought credits left', summary?.total_purchased],
    ['Used today', summary?.used_today], ['Used this month', summary?.used_month],
    ['Accounts with a balance', summary?.total_users],
  ];

  return (
    <div className="space-y-4">
      <AdminPageHeader title="Credits" description="What users hold, what they use, and changes for one person."><RefreshButton onClick={load} loading={loading} /></AdminPageHeader>
      <AdminError message={error} onRetry={load} />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {tiles.map(([label, value]) => (
          <Card key={label} className="border-border/50 bg-card/40 p-3">
            <div className="text-xs text-muted-foreground">{label}</div>
            <div className="mt-1 text-lg font-semibold tabular-nums">{count(value)}</div>
          </Card>
        ))}
      </div>

      {!!summary?.plans?.length && (
        <Card className="border-border/50 bg-card/40 p-4">
          <h2 className="mb-3 text-sm font-medium">Accounts by plan</h2>
          <div className="flex flex-wrap gap-2">
            {summary.plans.map((p) => <Badge key={p.plan} variant="outline" className="px-3 py-1.5 text-xs font-normal"><span className="font-medium">{planLabel(p.plan)}</span><span className="ml-2 tabular-nums text-muted-foreground">{count(p.users)}</span></Badge>)}
          </div>
        </Card>
      )}

      {isSuperAdmin && <FindUser onPick={setEditing} />}

      <Card className="overflow-hidden border-border/50 bg-card/40">
        <h2 className="border-b border-border/50 px-4 py-3 text-sm font-medium">Largest balances</h2>
        {top.length === 0 ? <p className="p-8 text-center text-sm text-muted-foreground">{loading ? 'Loading…' : error ? 'Could not load the balances.' : 'Nobody has credits yet.'}</p> : (
          <ul className="divide-y divide-border/50">
            {top.map((u) => (
              <li key={u.id} className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  {has(['admin', 'moderator', 'support'])
                    ? <Link to={`/admin/users?user=${u.id}&q=${encodeURIComponent(u.email)}`} className="block truncate text-sm font-medium hover:text-primary">{u.full_name || u.email}</Link>
                    : <span className="block truncate text-sm font-medium">{u.full_name || u.email}</span>}
                  <div className="truncate text-xs text-muted-foreground">{u.email}, {planLabel(u.plan)}</div>
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  <span className="text-sm font-semibold tabular-nums">{count(Math.max(0, u.total_credits))}</span>
                  {isSuperAdmin && <Button size="sm" variant="outline" onClick={() => setEditing(u)} aria-label={`Change the credits of ${u.email}`}>Change</Button>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {editing && <ChangeCredits key={editing.id} user={editing} onClose={(changed) => { setEditing(null); if (changed) void load(); }} />}
    </div>
  );
}

function FindUser({ onPick }: { onPick: (user: Holder) => void }) {
  const [search, setSearch] = useState('');
  const [result, setResult] = useState<{ query: string; rows: UserRow[]; error?: string } | null>(null);
  const query = search.trim();
  useEffect(() => {
    if (query.length < 2) return;
    let active = true;
    const timer = setTimeout(() => {
      listUsers({ search: query, limit: 10 }).then(
        ({ rows }) => { if (active) setResult({ query, rows }); },
        (e) => { if (active) setResult({ query, rows: [], error: errorMessage(e) }); },
      );
    }, 300);
    return () => { active = false; clearTimeout(timer); };
  }, [query]);

  const current = result?.query === query ? result : null;
  return (
    <Card className="border-border/50 bg-card/40 p-4">
      <Label htmlFor="credit-user" className="text-sm font-medium">Give or take credits</Label>
      <div className="relative mt-2">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input id="credit-user" type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Find a user by email or name" className="pl-9" />
      </div>
      {query.length >= 2 && (
        <div className="mt-2 max-h-72 overflow-auto rounded-md border border-border/50" aria-live="polite">
          {!current ? <p className="flex items-center gap-2 p-3 text-xs text-muted-foreground"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Searching</p>
            : current.error ? <p className="p-3 text-xs text-destructive">{current.error}</p>
            : current.rows.length === 0 ? <p className="p-3 text-xs text-muted-foreground">No user matches.</p>
            : current.rows.map((u) => (
              <button key={u.id} type="button" onClick={() => onPick(u)} className="flex w-full items-center justify-between gap-3 border-b border-border/40 px-3 py-2 text-left last:border-b-0 hover:bg-muted/40">
                <span className="min-w-0"><span className="block truncate text-sm">{u.full_name || u.email}</span><span className="block truncate text-xs text-muted-foreground">{u.email}, {planLabel(u.plan)}</span></span>
                <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{count(u.total_credits)} credits</span>
              </button>
            ))}
        </div>
      )}
    </Card>
  );
}

function ChangeCredits({ user, onClose }: { user: Holder; onClose: (changed: boolean) => void }) {
  const [mode, setMode] = useState<'give' | 'take'>('give');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const value = Number(amount) || 0;
  const tooMany = mode === 'take' && value > user.total_credits;

  const submit = async () => {
    setSaving(true);
    try {
      const data = await adminRpc<{ balance?: { total?: number } }>('admin_grant_credits', { _user_id: user.id, _amount: mode === 'take' ? -value : value, _reason: reason.trim() || null });
      toast({ title: `${mode === 'give' ? 'Gave' : 'Took'} ${count(value)} credits`, description: `${user.email} now has ${count(data?.balance?.total)}.` });
      onClose(true);
    } catch (e) {
      toast({ title: 'Credits not changed', description: errorMessage(e), variant: 'destructive' });
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !saving) onClose(false); }}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={(e) => { e.preventDefault(); void submit(); }} className="space-y-4">
          <DialogHeader><DialogTitle>Change credits</DialogTitle><DialogDescription>{user.full_name ? `${user.full_name}, ` : ''}{user.email}. Balance {count(user.total_credits)}.</DialogDescription></DialogHeader>
          <div className="grid grid-cols-2 gap-2">
            {(['give', 'take'] as const).map((m) => <Button key={m} type="button" size="sm" variant={mode === m ? 'secondary' : 'outline'} aria-pressed={mode === m} onClick={() => setMode(m)}>{m === 'give' ? 'Give' : 'Take away'}</Button>)}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="credit-amount">Credits</Label>
            <Input id="credit-amount" autoFocus inputMode="numeric" value={amount} aria-invalid={tooMany} onChange={(e) => setAmount(e.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="For example 50" />
            <p className={tooMany ? 'text-xs text-destructive' : 'text-xs text-muted-foreground'}>{tooMany ? 'The user does not have that many.' : mode === 'give' ? 'Added as bonus credits, valid for up to a year.' : 'Taken from bonus credits first, then daily, monthly and bought ones.'}</p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="credit-reason">Reason for the audit log (optional)</Label>
            <Input id="credit-reason" value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} />
          </div>
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" size="sm" disabled={saving} onClick={() => onClose(false)}>Cancel</Button>
            <Button type="submit" size="sm" disabled={saving || value === 0 || tooMany}>{saving && <Loader2 className="h-4 w-4 animate-spin" />}{mode === 'give' ? 'Give' : 'Take'} {value ? count(value) : ''} credits</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
