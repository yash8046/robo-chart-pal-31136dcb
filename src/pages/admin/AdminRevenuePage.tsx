import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import { Input } from '@/components/ui/input';
import { toast } from '@/hooks/use-toast';
import { AlertTriangle, TrendingUp, DollarSign, ShoppingBag, Users, Calendar, Clock, Smartphone, ShieldCheck, FlaskConical } from 'lucide-react';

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
  paid_amount: number | null; amount: number | null; status: string; purchase_time: string;
  order_id: string | null;
  environment?: 'test' | 'production'; purchase_type?: 'sandbox' | 'real';
  is_test?: boolean; verified_server_side?: boolean; platform?: string;
};

const PROVIDER_LABEL: Record<string, string> = {
  google_play: 'Google Play', playstore: 'Play Store', appstore: 'App Store',
  razorpay: 'Razorpay', stripe: 'Stripe',
};

const FILTERS: { key: string; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'production', label: 'Production' },
  { key: 'test', label: 'Test' },
  { key: 'sandbox', label: 'Sandbox' },
  { key: 'playstore', label: 'Play Store' },
  { key: 'appstore', label: 'App Store' },
  { key: 'razorpay', label: 'Razorpay' },
  { key: 'stripe', label: 'Stripe' },
];

const inr = (n: number | null | undefined) =>
  n == null ? '—' : `₹${Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

function EnvBadge({ p }: { p: Purchase }) {
  if (p.purchase_type === 'sandbox') {
    return <Badge className="h-5 bg-amber-500/15 px-1.5 text-[10px] text-amber-400 hover:bg-amber-500/20">SANDBOX</Badge>;
  }
  if (p.is_test || p.environment === 'test') {
    return <Badge className="h-5 bg-orange-500/15 px-1.5 text-[10px] text-orange-400 hover:bg-orange-500/20">TEST</Badge>;
  }
  return <Badge className="h-5 bg-emerald-500/15 px-1.5 text-[10px] text-emerald-400 hover:bg-emerald-500/20">PRODUCTION</Badge>;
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
  const [includeTest, setIncludeTest] = useState(false);
  const [filter, setFilter] = useState<string>('all');
  const [search, setSearch] = useState('');

  const load = async () => {
    setLoading(true);
    const [sum, rec, orp] = await Promise.all([
      (supabase as any).rpc('admin_revenue_summary', { _include_test: includeTest }),
      (supabase as any).rpc('admin_recent_purchases', { _limit: 100, _include_test: includeTest, _filter: filter }),
      (supabase as any).rpc('admin_orphan_revenue'),
    ]);
    if (sum.error) toast({ title: 'Failed to load', description: sum.error.message, variant: 'destructive' });
    else setS(sum.data);
    if (rec.error) toast({ title: 'Failed to load purchases', description: rec.error.message, variant: 'destructive' });
    else setRecent(rec.data || []);
    if (!orp.error) setOrphans(orp.data);
    setLoading(false);
  };
  useEffect(() => { load(); /* eslint-disable-next-line */ }, [includeTest, filter]);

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
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Revenue & Subscriptions</h1>
          <p className="mt-1 text-sm text-muted-foreground">Production purchases drive analytics. Test/sandbox purchases are excluded by default.</p>
        </div>
        <div className="flex w-full items-center justify-between gap-3 sm:w-auto sm:justify-end">
          <div className="flex items-center gap-2 rounded-md border border-border/50 bg-card/40 px-3 py-1.5 text-xs">
            <FlaskConical className="h-3.5 w-3.5 text-amber-400" />
            <span className="text-muted-foreground">Show test</span>
            <Switch checked={includeTest} onCheckedChange={(v) => { setIncludeTest(v); if (!v) setFilter('all'); }} />
          </div>
          <Button size="sm" variant="outline" onClick={load} disabled={loading}>Refresh</Button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Stat icon={DollarSign} label={includeTest ? 'Total Revenue' : 'Real Revenue'} value={inr(s?.total_revenue)} />
        <Stat icon={Calendar} label="Last 30 days" value={inr(s?.revenue_30d)} />
        <Stat icon={TrendingUp} label="Last 7 days" value={inr(s?.revenue_7d)} />
        <Stat icon={Clock} label="Pending verify" value={inr(s?.pending_revenue)} />
        <Stat icon={ShoppingBag} label="Orders" value={s?.total_orders ?? '—'} />
        <Stat icon={Users} label="Paying Users" value={s?.paying_users ?? '—'} />
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
        <Stat icon={ShieldCheck} label="Verified Purchases" value={s?.verified_count ?? '—'} />
        {includeTest && <Stat icon={FlaskConical} label="Test Transactions" value={s?.test_orders ?? '—'} />}
        {includeTest && <Stat icon={FlaskConical} label="Test Revenue (excluded)" value={inr(s?.test_revenue)} />}
      </div>

      {(orphans?.unattributed_orders ?? 0) > 0 && (
        <Card className="border-amber-500/30 bg-amber-500/5 p-4">
          <div className="mb-2 flex items-center gap-2 text-sm font-medium text-amber-400">
            <AlertTriangle className="h-4 w-4" /> Unattributed Play revenue
          </div>
          <p className="mb-3 text-xs text-muted-foreground">
            Real Google Play purchases that could not be linked to an app account (older builds sent no account id).
            They are excluded from the totals above and self-heal when the buyer opens the app or taps Restore Purchases.
          </p>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
            <Stat icon={DollarSign} label="Unattributed revenue" value={inr(orphans!.unattributed_revenue)} />
            <Stat icon={ShoppingBag} label="Unlinked orders" value={orphans!.unattributed_orders} />
            <Stat icon={ShieldCheck} label="Recovered" value={orphans!.recovered_orders} />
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
              <div className="py-6 text-center text-xs text-muted-foreground">No data.</div>
            ) : s!.by_product.map((p) => (
              <div key={p.product_id + p.type} className="flex items-center justify-between rounded-md border border-border/50 bg-muted/20 px-3 py-2 text-xs">
                <div className="min-w-0">
                  <div className="truncate font-medium">{p.product_id}</div>
                  <Badge variant="outline" className="mt-0.5 h-4 px-1 text-[9px]">{p.type}</Badge>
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
          <div className="mb-3 text-sm font-medium">Plans</div>
          <div className="space-y-2">
            {(s?.plans || []).length === 0 ? (
              <div className="py-6 text-center text-xs text-muted-foreground">No data.</div>
            ) : s!.plans.map((p) => (
              <div key={p.plan} className="flex items-center justify-between rounded-md border border-border/50 bg-muted/20 px-3 py-2 text-xs">
                <span className="font-medium capitalize">{p.plan}</span>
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
          <div className="text-sm font-medium">Transactions</div>
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search email, product, order…"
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

        <Section title="Production purchases" rows={productionRows} loading={loading} empty="No production transactions." />
        {includeTest && <Section title="Test / sandbox purchases" rows={testRows} loading={loading} empty="No test transactions." muted />}
      </Card>
    </div>
  );
}

function Section({ title, rows, loading, empty, muted }: { title: string; rows: Purchase[]; loading: boolean; empty: string; muted?: boolean }) {
  return (
    <div>
      <div className={`px-4 pt-3 pb-1 text-[11px] font-semibold uppercase tracking-wide ${muted ? 'text-amber-400/80' : 'text-emerald-400/80'}`}>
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
                  <ShieldCheck className="h-3 w-3 text-emerald-400" aria-label="Verified server-side" />
                )}
              </div>
              <div className="truncate text-muted-foreground">
                {t.product_id} · {PROVIDER_LABEL[t.platform || ''] || t.platform || '—'} · {new Date(t.purchase_time).toLocaleString('en-GB')}
              </div>
            </div>
            <Badge variant={['verified','credited'].includes(t.status) ? 'default' : 'outline'} className="h-5 px-1.5 text-[10px] capitalize">
              {t.status.replace(/_/g,' ')}
            </Badge>
            <div className="ml-auto shrink-0 text-right font-semibold sm:w-24">{inr(t.paid_amount ?? t.amount)}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

function Stat({ icon: Icon, label, value }: { icon: any; label: string; value: any }) {
  return (
    <Card className="flex min-w-0 items-center gap-2 border-border/50 bg-card/40 p-2.5 sm:gap-3 sm:p-3">
      <div className="grid h-8 w-8 shrink-0 place-items-center sm:h-9 sm:w-9 rounded-md bg-primary/10 text-primary"><Icon className="h-4 w-4" /></div>
      <div className="min-w-0">
        <div className="truncate text-[10px] uppercase tracking-wide text-muted-foreground sm:text-[11px]">{label}</div>
        <div className="truncate text-sm font-semibold sm:text-base">{value}</div>
      </div>
    </Card>
  );
}
