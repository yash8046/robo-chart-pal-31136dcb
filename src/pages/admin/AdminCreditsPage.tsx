import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { toast } from '@/hooks/use-toast';
import { CreditCard, TrendingUp, Gift, ShoppingBag, Users, Plus, Minus, Search } from 'lucide-react';

type Summary = {
  total_users: number; total_daily: number; total_monthly: number;
  total_bonus: number; total_purchased: number; used_today: number; used_month: number;
  plans: { plan: string; users: number }[];
};
type TopUser = { id: string; email: string; full_name: string | null; plan: string; total_credits: number; used?: number };
type SearchUser = { id: string; email: string; full_name: string | null; plan?: string | null };

export default function AdminCreditsPage() {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [top, setTop] = useState<TopUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [grant, setGrant] = useState<{ id: string; email: string; full_name: string | null } | null>(null);

  // Search any user (not just top holders) to grant/deduct credits
  const [search, setSearch] = useState('');
  const [searchResults, setSearchResults] = useState<SearchUser[]>([]);
  const [searching, setSearching] = useState(false);

  const load = async () => {
    setLoading(true);
    const [s, t] = await Promise.all([
      (supabase as any).rpc('admin_credits_summary'),
      (supabase as any).rpc('admin_top_credit_users', { _limit: 25 }),
    ]);
    if (s.error) toast({ title: 'Failed to load summary', description: s.error.message, variant: 'destructive' });
    else setSummary(s.data);
    if (t.error) toast({ title: 'Failed to load users', description: t.error.message, variant: 'destructive' });
    else setTop(t.data || []);
    setLoading(false);
  };
  useEffect(() => { load(); }, []);

  // Debounced user search via admin_list_users
  useEffect(() => {
    const q = search.trim();
    if (q.length < 2) { setSearchResults([]); return; }
    setSearching(true);
    const handle = setTimeout(async () => {
      const { data, error } = await (supabase as any).rpc('admin_list_users', { _search: q, _limit: 10, _offset: 0 });
      setSearching(false);
      if (error) { toast({ title: 'Search failed', description: error.message, variant: 'destructive' }); return; }
      setSearchResults(Array.isArray(data) ? data : []);
    }, 300);
    return () => clearTimeout(handle);
  }, [search]);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Credits Management</h1>
        <p className="mt-1 text-sm text-muted-foreground">Issued allowances, current usage, and per-user adjustments.</p>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat icon={Users} label="Active Users" value={summary?.total_users ?? '—'} />
        <Stat icon={CreditCard} label="Daily Pool" value={summary?.total_daily ?? '—'} />
        <Stat icon={TrendingUp} label="Monthly Pool" value={summary?.total_monthly ?? '—'} />
        <Stat icon={Gift} label="Bonus Pool" value={summary?.total_bonus ?? '—'} />
        <Stat icon={ShoppingBag} label="Purchased" value={summary?.total_purchased ?? '—'} />
        <Stat icon={Minus} label="Used Today" value={summary?.used_today ?? '—'} />
        <Stat icon={Minus} label="Used (month)" value={summary?.used_month ?? '—'} />
        <Stat icon={Users} label="Plans" value={summary?.plans?.length ?? '—'} />
      </div>

      {summary?.plans && summary.plans.length > 0 && (
        <Card className="border-border/50 bg-card/40 p-4">
          <div className="mb-3 text-sm font-medium">Plan distribution</div>
          <div className="flex flex-wrap gap-2">
            {summary.plans.map((p) => (
              <div key={p.plan} className="rounded-md border border-border/50 bg-muted/30 px-3 py-1.5 text-xs">
                <span className="font-medium capitalize">{p.plan}</span>
                <span className="ml-2 text-muted-foreground">{p.users} users</span>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Search any user to adjust their credits */}
      <Card className="border-border/50 bg-card/40 p-4">
        <div className="mb-2 text-sm font-medium">Adjust any user's credits</div>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by email or name (min 2 chars)…"
            className="pl-9"
          />
        </div>
        {search.trim().length >= 2 && (
          <div className="mt-2 max-h-60 overflow-auto rounded-md border border-border/50 bg-background">
            {searching ? (
              <div className="p-3 text-xs text-muted-foreground">Searching…</div>
            ) : searchResults.length === 0 ? (
              <div className="p-3 text-xs text-muted-foreground">No matches.</div>
            ) : searchResults.map((u) => (
              <button
                key={u.id}
                onClick={() => setGrant({ id: u.id, email: u.email, full_name: u.full_name })}
                className="flex w-full items-center justify-between gap-3 border-b border-border/40 px-3 py-2 text-left last:border-b-0 hover:bg-muted/40"
              >
                <div className="min-w-0">
                  <div className="truncate text-sm">{u.full_name || u.email}</div>
                  <div className="truncate text-xs text-muted-foreground">{u.email}{u.plan ? ` · ${u.plan}` : ''}</div>
                </div>
                <Plus className="h-3.5 w-3.5 text-primary" />
              </button>
            ))}
          </div>
        )}
      </Card>

      <Card className="border-border/50 bg-card/40">
        <div className="flex items-center justify-between border-b border-border/50 px-4 py-3">
          <div className="text-sm font-medium">Top credit holders</div>
          <Button size="sm" variant="outline" onClick={load} disabled={loading}>Refresh</Button>
        </div>
        <div className="divide-y divide-border/50">
          {top.length === 0 ? (
            <div className="p-8 text-center text-sm text-muted-foreground">{loading ? 'Loading…' : 'No data.'}</div>
          ) : top.map((u) => {
            const available = Math.max(0, u.total_credits || 0);
            return (
              <div key={u.id} className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium">{u.full_name || u.email}</div>
                  <div className="truncate text-xs text-muted-foreground">{u.email} · {u.plan}</div>
                </div>
                <div className="flex items-center gap-3 text-right">
                  <div>
                    <div className="text-sm font-semibold">{available}<span className="ml-1 text-[10px] font-normal text-muted-foreground">available</span></div>
                    <div className="text-[10px] text-muted-foreground">Live app balance</div>
                  </div>
                  <Button size="sm" variant="outline" onClick={() => setGrant({ id: u.id, email: u.email, full_name: u.full_name })}>
                    <Plus className="h-3.5 w-3.5" /> Adjust
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      </Card>

      {grant && <GrantDialog user={grant} onClose={(refresh) => { setGrant(null); if (refresh) load(); }} />}
    </div>
  );
}

function Stat({ icon: Icon, label, value }: { icon: any; label: string; value: any }) {
  return (
    <Card className="flex items-center gap-3 border-border/50 bg-card/40 p-3">
      <div className="grid h-9 w-9 place-items-center rounded-md bg-primary/10 text-primary"><Icon className="h-4 w-4" /></div>
      <div className="min-w-0">
        <div className="text-[11px] uppercase tracking-wide text-muted-foreground">{label}</div>
        <div className="truncate text-lg font-semibold">{value}</div>
      </div>
    </Card>
  );
}

function GrantDialog({ user, onClose }: { user: { id: string; email: string; full_name: string | null }; onClose: (refresh?: boolean) => void }) {
  const [mode, setMode] = useState<'grant' | 'deduct'>('grant');
  // Keep raw string so user can clear input without it snapping to 0
  const [amountStr, setAmountStr] = useState('50');
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);

  const magnitude = useMemo(() => {
    const n = parseInt(amountStr, 10);
    return Number.isFinite(n) ? Math.abs(n) : 0;
  }, [amountStr]);
  const signedAmount = mode === 'deduct' ? -magnitude : magnitude;

  const submit = async () => {
    if (magnitude === 0) {
      toast({ title: 'Enter an amount greater than zero', variant: 'destructive' });
      return;
    }
    setSaving(true);
    const { data, error } = await (supabase as any).rpc('admin_grant_credits', { _user_id: user.id, _amount: signedAmount, _reason: reason || null });
    setSaving(false);
    if (error) return toast({ title: 'Adjustment failed', description: error.message, variant: 'destructive' });
    const nextTotal = data?.balance?.total;
    toast({
      title: signedAmount > 0 ? `Granted ${magnitude} credits` : `Deducted ${magnitude} credits`,
      description: typeof nextTotal === 'number' ? `New app balance: ${nextTotal}` : undefined,
    });
    onClose(true);
  };

  return (
    <Dialog open onOpenChange={() => onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle>Adjust credits · {user.full_name || user.email}</DialogTitle></DialogHeader>
        <div className="space-y-3">
          {/* Explicit grant / deduct toggle so users don't have to type a minus sign */}
          <div className="grid grid-cols-2 gap-2">
            <Button
              type="button"
              size="sm"
              variant={mode === 'grant' ? 'default' : 'outline'}
              onClick={() => setMode('grant')}
            >
              <Plus className="mr-1 h-3.5 w-3.5" /> Grant
            </Button>
            <Button
              type="button"
              size="sm"
              variant={mode === 'deduct' ? 'default' : 'outline'}
              onClick={() => setMode('deduct')}
            >
              <Minus className="mr-1 h-3.5 w-3.5" /> Deduct
            </Button>
          </div>
          <label className="block">
            <span className="mb-1 block text-xs text-muted-foreground">Amount of credits</span>
            <Input
              inputMode="numeric"
              pattern="[0-9]*"
              value={amountStr}
              onChange={(e) => {
                // Strip everything except digits, allow empty so user can retype
                const cleaned = e.target.value.replace(/[^0-9]/g, '');
                setAmountStr(cleaned);
              }}
              placeholder="50"
            />
            <span className="mt-1 block text-[11px] text-muted-foreground">
              Will {mode === 'grant' ? 'add' : 'remove'} <span className="font-medium text-foreground">{magnitude}</span> credits.
            </span>
          </label>
          <label className="block">
            <span className="mb-1 block text-xs text-muted-foreground">Reason (optional, audited)</span>
            <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Promo, refund, support…" />
          </label>
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" size="sm" onClick={() => onClose()}>Cancel</Button>
          <Button size="sm" onClick={submit} disabled={saving || magnitude === 0}>
            {saving ? 'Saving…' : (mode === 'grant' ? 'Grant credits' : 'Deduct credits')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
