import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { LucideIcon } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import { Input } from '@/components/ui/input';
import { AdminError, AdminPageHeader, RefreshButton } from '@/components/admin/AdminPage';
import { adminRpc } from '@/lib/adminRequests';
import { planLabel } from '@/lib/planNames';
import { AlertTriangle, TrendingUp, IndianRupee, ShoppingBag, Users, Calendar, Clock, Smartphone, ShieldCheck, FlaskConical } from 'lucide-react';

type Summary = {
  include_test?: boolean;
  total_revenue: number; revenue_30d: number; revenue_7d: number;
  pending_revenue?: number;
  test_revenue?: number; test_orders?: number; verified_count?: number;
  total_orders: number; paying_users: number;
  by_product: { product_id: string; type: string; orders: number; revenue: number }[];
  by_provider?: { provider: string; orders: number; revenue: number }[];
  plans: { plan: string; users: number; monthly_revenue?: number }[];
};

type Purchase = {
  id: string; user_id: string; email: string | null; product_id: string; type: string;
  /** Rupees. `amount` in the same row is a credit count, never money. */
  paid_amount: number | null; status: string; purchase_time: string;
  order_id: string | null;
  environment?: 'test' | 'production'; purchase_type?: 'sandbox' | 'real';
  is_test?: boolean; verified_server_side?: boolean; platform?: string;
};

const PROVIDER_LABEL: Record<string, string> = {
  google_play: 'Google Play', playstore: 'Google Play', appstore: 'App Store', apple_app_store: 'App Store',
  razorpay: 'Website (Razorpay)', web: 'Website (Razorpay)',
};

// Database spellings of a purchase that was accepted.
const DONE = new Set(['verified', 'credited', 'credits_granted', 'captured', 'paid', 'completed', 'success', 'succeeded', 'verified_duplicate_credit', 'duplicate_verified']);
const STATUS_LABEL: Record<string, string> = {
  verified_duplicate_credit: 'Paid, credits already added',
  duplicate_verified: 'Paid, credits already added',
  credited_pending_verification: 'Waiting for the store',
  pending_verification: 'Waiting for the store',
  verified_pending_credit: 'Paid, credits not added yet',
  credits_granted: 'Credited',
};

const FILTERS: { key: string; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'production', label: 'Production' },
  { key: 'test', label: 'Test' },
  { key: 'sandbox', label: 'Sandbox' },
  { key: 'playstore', label: 'Google Play' },
  { key: 'appstore', label: 'App Store' },
  { key: 'razorpay', label: 'Website' },
];

const inr = (n: number | null | undefined) =>
  n == null ? '—' : `₹${Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

function EnvBadge({ p }: { p: Purchase }) {
  if (p.purchase_type === 'sandbox') {
    return <Badge className="h-5 bg-amber-500/15 px-1.5 text-[10px] text-warning hover:bg-amber-500/20">SANDBOX</Badge>;
  }
  if (p.is_test || p.environment === 'test') {
    return <Badge className="h-5 bg-orange-500/15 px-1.5 text-[10px] text-warning hover:bg-orange-500/20">TEST</Badge>;
  }
  return <Badge className="h-5 bg-emerald-500/15 px-1.5 text-[10px] text-gain hover:bg-emerald-500/20">PRODUCTION</Badge>;
}

type OrphanItem = {
  purchase_token: string; product_id: string; order_id: string | null;
  estimated_amount: number | null; currency_code: string | null;
  purchase_time: string | null; play_state: string | null; claimed_by: string | null;
};
type OrphanSummary = {
  unattributed_orders: number; unattributed_revenue: number; recovered_orders: number;
  items: OrphanItem[];
};

export default function AdminRevenuePage() {
  const [s, setS] = useState<Summary | null>(null);
  const [recent, setRecent] = useState<Purchase[]>([]);
  const [orphans, setOrphans] = useState<OrphanSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [includeTest, setIncludeTest] = useState(false);
  const [filter, setFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const latest = useRef(0);

  const load = useCallback(async () => {
    const request = ++latest.current;
    setLoading(true);
    const [sum, rec, orp] = await Promise.allSettled([
      adminRpc<Summary>('admin_revenue_summary', { _include_test: includeTest }),
      adminRpc<Purchase[]>('admin_recent_purchases', { _limit: 100, _include_test: includeTest, _filter: filter }),
      adminRpc<OrphanSummary>('admin_orphan_revenue'),
    ]);
    if (request !== latest.current) return; // a newer filter is already loading
    if (sum.status === 'fulfilled') setS(sum.value);
    if (rec.status === 'fulfilled') setRecent(rec.value ?? []);
    if (orp.status === 'fulfilled') setOrphans(orp.value);
    const failed = [sum, rec, orp].find((r) => r.status === 'rejected');
    setError(failed ? (failed as PromiseRejectedResult).reason.message : null);
    setLoading(false);
  }, [includeTest, filter]);
  useEffect(() => { void load(); }, [load]);

  const filteredRecent = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return recent;
    return recent.filter(t =>
      (t.email || '').toLowerCase().includes(q) ||
      t.product_id.toLowerCase().includes(q) ||
      (t.order_id || '').toLowerCase().includes(q) ||
      (t.user_id || '').toLowerCase().includes(q)
    );
  }, [recent, search]);

  const productionRows = filteredRecent.filter(t => !t.is_test && t.environment !== 'test');
  const testRows = filteredRecent.filter(t => t.is_test || t.environment === 'test');

  return (
    <div className="min-w-0 max-w-full space-y-4 overflow-x-hidden">
      <AdminPageHeader title="Revenue" description="Only confirmed purchases count. Test purchases are left out unless you turn them on.">
        <label className="flex items-center gap-2 rounded-md border border-border/50 bg-card/40 px-3 text-xs text-muted-foreground">
          <FlaskConical className="h-3.5 w-3.5 text-warning" /> Include test purchases
          <Switch checked={includeTest} onCheckedChange={(v) => { setIncludeTest(v); if (!v) setFilter('all'); }} />
        </label>
        <RefreshButton onClick={load} loading={loading} />
      </AdminPageHeader>

      <AdminError message={error} onRetry={load} />

      <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
        <Stat icon={IndianRupee} label={includeTest ? 'Revenue with tests' : 'Revenue'} value={inr(s?.total_revenue)} />
        <Stat icon={Calendar} label="Last 30 days" value={inr(s?.revenue_30d)} />
        <Stat icon={TrendingUp} label="Last 7 days" value={inr(s?.revenue_7d)} />
        <Stat icon={Clock} label="Not confirmed yet" value={inr(s?.pending_revenue)} />
        <Stat icon={ShoppingBag} label="Orders" value={s?.total_orders ?? '—'} />
        <Stat icon={Users} label="Paying users" value={s?.paying_users ?? '—'} />
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
        <Stat icon={ShieldCheck} label="Checked with the store" value={s?.verified_count ?? '—'} />
        {includeTest && <Stat icon={FlaskConical} label="Test purchases" value={s?.test_orders ?? '—'} />}
        {includeTest && <Stat icon={FlaskConical} label="Test amount (included above)" value={inr(s?.test_revenue)} />}
      </div>

      {(orphans?.unattributed_orders ?? 0) > 0 && (
        <Card className="border-amber-500/30 bg-amber-500/5 p-4">
          <div className="mb-2 flex items-center gap-2 text-sm font-medium text-warning">
            <AlertTriangle className="h-4 w-4" /> Google Play purchases without an account
          </div>
          <p className="mb-3 text-xs text-muted-foreground">
            Real purchases that could not be linked to an app account, because older app versions sent no account id.
            They are counted in the totals above. They link themselves when the buyer opens the app or taps Restore purchases.
          </p>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
            <Stat icon={IndianRupee} label="Amount" value={inr(orphans!.unattributed_revenue)} />
            <Stat icon={ShoppingBag} label="Orders" value={orphans!.unattributed_orders} />
            <Stat icon={ShieldCheck} label="Linked since" value={orphans!.recovered_orders} />
          </div>
          <div className="mt-3 space-y-1.5">
            {orphans!.items.filter(i => !i.claimed_by).slice(0, 10).map((i) => (
              <div key={i.purchase_token} className="flex items-center justify-between rounded-md border border-border/50 bg-muted/20 px-3 py-2 text-xs">
                <div className="min-w-0">
                  <div className="font-medium">{i.product_id}</div>
                  <div className="truncate text-muted-foreground">{i.order_id || i.purchase_token.slice(0, 24)}</div>
                </div>
                <div className="shrink-0 text-right">
                  <div className="font-semibold">{inr(i.estimated_amount)}</div>
                  <div className="text-muted-foreground">{i.play_state || '—'}</div>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}


      {(s?.by_provider || []).length > 0 && (
        <Card className="border-border/50 bg-card/40 p-4">
          <div className="mb-3 flex items-center gap-2 text-sm font-medium">
            <Smartphone className="h-4 w-4 text-primary" /> Revenue by provider
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            {s!.by_provider!.map((p) => (
              <div key={p.provider} className="flex items-center justify-between rounded-md border border-border/50 bg-muted/20 px-3 py-2 text-xs">
                <span className="font-medium">{PROVIDER_LABEL[p.provider] || p.provider}</span>
                <div className="shrink-0 text-right">
                  <div className="font-semibold">{inr(p.revenue)}</div>
                  <div className="text-muted-foreground">{p.orders} orders</div>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      <div className="grid gap-3 md:grid-cols-2">
        <Card className="border-border/50 bg-card/40 p-4">
          <div className="mb-3 text-sm font-medium">Top products</div>
          <div className="space-y-2">
            {(s?.by_product || []).length === 0 ? (
              <div className="py-6 text-center text-xs text-muted-foreground">{loading ? 'Loading…' : 'Nothing yet.'}</div>
            ) : s!.by_product.map((p) => (
              <div key={p.product_id + p.type} className="flex items-center justify-between rounded-md border border-border/50 bg-muted/20 px-3 py-2 text-xs">
                <div className="min-w-0">
                  <div className="truncate font-medium">{p.product_id}</div>
                  <Badge variant="outline" className="mt-0.5 h-5 px-1.5 text-[10px]">{p.type}</Badge>
                </div>
                <div className="shrink-0 text-right">
                  <div className="font-semibold">{inr(p.revenue)}</div>
                  <div className="text-muted-foreground">{p.orders} orders</div>
                </div>
              </div>
            ))}
          </div>
        </Card>

        <Card className="border-border/50 bg-card/40 p-4">
          <div className="mb-1 text-sm font-medium">Active plans</div>
          <p className="mb-3 text-xs text-muted-foreground">Monthly value at list price, including yearly and granted plans.</p>
          <div className="space-y-2">
            {(s?.plans || []).length === 0 ? (
              <div className="py-6 text-center text-xs text-muted-foreground">{loading ? 'Loading…' : 'Nothing yet.'}</div>
            ) : s!.plans.map((p) => (
              <div key={p.plan} className="flex items-center justify-between rounded-md border border-border/50 bg-muted/20 px-3 py-2 text-xs">
                <span className="font-medium">{planLabel(p.plan)}</span>
                <div className="shrink-0 text-right">
                  <div className="font-semibold">{inr(p.monthly_revenue)}</div>
                  <div className="text-muted-foreground">{p.users} users</div>
                </div>
              </div>
            ))}
          </div>
        </Card>
      </div>

      <Card className="border-border/50 bg-card/40">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/50 px-3 py-3 sm:px-4">
          <div className="text-sm font-medium">Latest 100 purchases</div>
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search email, product, order…"
            aria-label="Search purchases"
            className="h-8 w-full text-xs sm:w-56"
          />
        </div>
        {includeTest && (
          <div className="flex flex-wrap gap-1.5 border-b border-border/50 px-4 py-2">
            {FILTERS.map(f => (
              <Button
                key={f.key}
                size="sm"
                variant={filter === f.key ? 'default' : 'outline'}
                className="h-7 px-2 text-[11px]"
                onClick={() => setFilter(f.key)}
              >
                {f.label}
              </Button>
            ))}
          </div>
        )}

        <Section title="Real purchases" rows={productionRows} loading={loading} empty="No purchases." />
        {includeTest && <Section title="Test purchases" rows={testRows} loading={loading} empty="No test purchases." muted />}
      </Card>
    </div>
  );
}

function Section({ title, rows, loading, empty, muted }: { title: string; rows: Purchase[]; loading: boolean; empty: string; muted?: boolean }) {
  return (
    <div>
      <div className={`px-4 pt-3 pb-1 text-[11px] font-semibold uppercase tracking-wide ${muted ? 'text-warning' : 'text-gain'}`}>
        {title} <span className="ml-1 text-muted-foreground">({rows.length})</span>
      </div>
      <div className="divide-y divide-border/50">
        {rows.length === 0 ? (
          <div className="p-6 text-center text-xs text-muted-foreground">{loading ? 'Loading…' : empty}</div>
        ) : rows.map((t) => (
          <div key={t.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 px-3 py-3 text-xs sm:flex-nowrap sm:px-4">
            <div className="min-w-0 basis-full sm:basis-auto sm:flex-1">
              <div className="flex min-w-0 items-center gap-2">
                <span className="truncate font-medium">{t.email || t.user_id}</span>
                <EnvBadge p={t} />
                {t.verified_server_side && (
                  <ShieldCheck className="h-3 w-3 text-gain" aria-label="Verified server-side" />
                )}
              </div>
              <div className="truncate text-muted-foreground">
                {t.product_id} · {PROVIDER_LABEL[t.platform || ''] || t.platform || '—'} · {new Date(t.purchase_time).toLocaleString('en-GB')}
              </div>
            </div>
            <Badge variant={DONE.has(t.status) ? 'default' : 'outline'} className="h-5 px-1.5 text-[10px] first-letter:uppercase">
              {STATUS_LABEL[t.status] ?? t.status.replace(/_/g, ' ')}
            </Badge>
            <div className="ml-auto shrink-0 text-right font-semibold sm:w-24">{inr(t.paid_amount)}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

function Stat({ icon: Icon, label, value }: { icon: LucideIcon; label: string; value: string | number }) {
  return (
    <Card className="flex min-w-0 items-center gap-2 border-border/50 bg-card/40 p-2.5 sm:gap-3 sm:p-3">
      <div className="grid h-8 w-8 shrink-0 place-items-center sm:h-9 sm:w-9 rounded-md bg-primary/10 text-primary"><Icon className="h-4 w-4" /></div>
      <div className="min-w-0">
        <div className="text-[11px] leading-tight text-muted-foreground">{label}</div>
        <div className="truncate text-sm font-semibold sm:text-base">{value}</div>
      </div>
    </Card>
  );
}
