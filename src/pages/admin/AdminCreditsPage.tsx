import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { toast } from '@/hooks/use-toast';
import { CreditCard, TrendingUp, Gift, ShoppingBag, Users, Plus, Minus } from 'lucide-react';

type Summary = {
  total_users: number; total_daily: number; total_monthly: number;
  total_bonus: number; total_purchased: number; used_today: number; used_month: number;
  plans: { plan: string; users: number }[];
};
type TopUser = { id: string; email: string; full_name: string | null; plan: string; total_credits: number; used: number };

export default function AdminCreditsPage() {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [top, setTop] = useState<TopUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [grant, setGrant] = useState<TopUser | null>(null);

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

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Credits Management</h1>
        <p className="mt-1 text-sm text-muted-foreground">Issued, used and granted balances across all users.</p>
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

      <Card className="border-border/50 bg-card/40">
        <div className="flex items-center justify-between border-b border-border/50 px-4 py-3">
          <div className="text-sm font-medium">Top credit holders</div>
          <Button size="sm" variant="outline" onClick={load} disabled={loading}>Refresh</Button>
        </div>
        <div className="divide-y divide-border/50">
          {top.length === 0 ? (
            <div className="p-8 text-center text-sm text-muted-foreground">{loading ? 'Loading…' : 'No data.'}</div>
          ) : top.map((u) => (
            <div key={u.id} className="flex items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0">
                <div className="truncate text-sm font-medium">{u.full_name || u.email}</div>
                <div className="truncate text-xs text-muted-foreground">{u.email} · {u.plan}</div>
              </div>
              <div className="flex items-center gap-3 text-right">
                <div>
                  <div className="text-sm font-semibold">{u.total_credits}</div>
                  <div className="text-[10px] text-muted-foreground">used {u.used}</div>
                </div>
                <Button size="sm" variant="outline" onClick={() => setGrant(u)}>
                  <Plus className="h-3.5 w-3.5" /> Grant
                </Button>
              </div>
            </div>
          ))}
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

function GrantDialog({ user, onClose }: { user: TopUser; onClose: (refresh?: boolean) => void }) {
  const [amount, setAmount] = useState(50);
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    setSaving(true);
    const { error } = await (supabase as any).rpc('admin_grant_credits', { _user_id: user.id, _amount: amount, _reason: reason || null });
    setSaving(false);
    if (error) return toast({ title: 'Grant failed', description: error.message, variant: 'destructive' });
    toast({ title: amount > 0 ? `Granted ${amount} credits` : `Deducted ${Math.abs(amount)} credits` });
    onClose(true);
  };

  return (
    <Dialog open onOpenChange={() => onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle>Adjust credits · {user.full_name || user.email}</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <label className="block">
            <span className="mb-1 block text-xs text-muted-foreground">Amount (negative to deduct)</span>
            <Input type="number" value={amount} onChange={(e) => setAmount(parseInt(e.target.value || '0'))} />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs text-muted-foreground">Reason (optional, audited)</span>
            <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Promo, refund, support…" />
          </label>
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" size="sm" onClick={() => onClose()}>Cancel</Button>
          <Button size="sm" onClick={submit} disabled={saving || amount === 0}>Apply</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
