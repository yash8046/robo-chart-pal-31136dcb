import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import {
  Users, TrendingUp, IndianRupee, Brain, Activity, CreditCard,
  ArrowUpRight, RefreshCw, Sparkles, Crown, Flame, BarChart3, Trophy, TrendingDown, Clock,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

type Stats = any;

export default function AdminDashboardPage() {
  const [stats, setStats] = useState<Stats | null>(null);
  const [plans, setPlans] = useState<any>(null);
  const [boards, setBoards] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  const load = async () => {
    setLoading(true); setErr(null);
    const [{ data, error }, { data: pb }, { data: lb }] = await Promise.all([
      (supabase as any).rpc('get_admin_dashboard_stats'),
      (supabase as any).rpc('admin_plan_breakdown'),
      (supabase as any).rpc('admin_trading_leaderboards'),
    ]);
    if (error) setErr(error.message); else setStats(data);
    if (pb) setPlans(pb);
    if (lb) setBoards(lb);
    setLoading(false);
  };
  useEffect(() => { load(); const t = setInterval(load, 30_000); return () => clearInterval(t); }, []);

  const u = stats?.users || {};
  const t = stats?.trading || {};
  const r = stats?.revenue || {};
  const a = stats?.ai || {};
  const s = stats?.system || {};
  const c = stats?.credits || {};

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Control Center</h1>
          <p className="mt-1 text-sm text-muted-foreground">Realtime operational overview · auto-refresh 30s</p>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="outline" className="gap-1.5 border-emerald-500/30 bg-emerald-500/10 text-emerald-400">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" /> Live
          </Badge>
          <Button onClick={load} variant="outline" size="sm" disabled={loading}>
            <RefreshCw className={cn('h-4 w-4', loading && 'animate-spin')} /> Refresh
          </Button>
        </div>
      </div>

      {err && (
        <Card className="border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive">{err}</Card>
      )}

      {/* Hero KPIs */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi icon={Users} label="Total Users" value={u.total} delta={`+${u.new_24h ?? 0} today`} accent="from-blue-500/20 to-blue-500/0" />
        <Kpi icon={Activity} label="Active 24h (sessions)" value={u.active_24h} delta={`${u.active_7d ?? 0} weekly · ${u.traded_24h ?? 0} traded`} accent="from-emerald-500/20 to-emerald-500/0" />
        <Kpi icon={TrendingUp} label="Trades 24h" value={t.trades_24h} delta={`${t.total_trades ?? 0} all-time`} accent="from-violet-500/20 to-violet-500/0" />
        <Kpi icon={IndianRupee} label="Revenue 30d" value={`₹${Number(r.revenue_inr_30d || 0).toLocaleString('en-IN')}`} delta={`₹${Number(r.revenue_inr_total || 0).toLocaleString('en-IN')} total`} accent="from-amber-500/20 to-amber-500/0" />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Section title="Users & Growth" icon={Users}>
          <Row label="New (7d)" value={u.new_7d} />
          <Row label="Signed in (7d)" value={u.active_7d} />
          <Row label="Signed in (24h)" value={u.active_24h} />
          <Row label="Traded (24h)" value={u.traded_24h} />
        </Section>

        <Section title="Trading" icon={TrendingUp}>
          <Row label="Open positions" value={t.open_positions} />
          <Row label="Stock / Crypto" value={`${t.stock_positions ?? 0} / ${t.crypto_positions ?? 0}`} />
          <Row label="Buy / Sell (24h)" value={`${t.buy_trades_24h ?? 0} / ${t.sell_trades_24h ?? 0}`} />
          <Row label="Open limit orders" value={t.open_limit_orders} />
        </Section>

        <Section title="Revenue" icon={IndianRupee}>
          <Row label="Active subscriptions" value={r.paid_subscriptions} />
          <Row label="Total purchases" value={r.total_purchases} />
          <Row label="Lifetime revenue" value={`₹${Number(r.revenue_inr_total || 0).toLocaleString('en-IN')}`} />
        </Section>

        <Section title="Plan Breakdown" icon={Crown}>
          <Row label="Starter" value={plans?.starter ?? plans?.free} />
          <Row label="Starter+ (₹99) active" value={plans?.starter_plus} />
          <Row label="Trader (₹299) active" value={plans?.trader} />
          <Row label="Pro (₹499) active" value={plans?.pro} />
          <Row label="Total paid (active)" value={plans?.paid_total} />
          <Row label="Expiring in 7d" value={plans?.expiring_7d} danger={!!plans?.expiring_7d} />
          <Row label="Expired paid" value={plans?.expired_paid} danger={!!plans?.expired_paid} />
        </Section>

        <Section title="AI Engine" icon={Brain}>
          <Row label="Requests (24h)" value={a.requests_24h} />
          <Row label="Success (24h)" value={a.success_24h} />
          <Row label="Errors (24h)" value={a.errors_24h} danger={!!a.errors_24h} />
          <Row label="Tokens (24h)" value={Number(a.tokens_24h || 0).toLocaleString('en-IN')} />
          <Row label="Cost USD (24h)" value={`$${Number(a.cost_usd_24h || 0).toFixed(2)}`} />
        </Section>

        <Section title="Credits" icon={CreditCard}>
          <Row label="Total balance" value={Number(c.total_balance || 0).toLocaleString('en-IN')} />
          <Row label="Spent (24h)" value={Number(c.spent_24h || 0).toLocaleString('en-IN')} />
        </Section>

        <Section title="System Health" icon={Activity}>
          <Row label="Banned users" value={s.banned_users} />
          <Row label="Open abuse reports" value={s.open_abuse_reports} danger={!!s.open_abuse_reports} />
          <Row label="Failed payments (24h)" value={s.failed_payments_24h} danger={!!s.failed_payments_24h} />
        </Section>
      </div>

      <Card className="border-white/5 bg-gradient-to-br from-primary/10 via-transparent to-transparent p-5">
        <div className="flex items-start gap-3">
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-primary/20"><Sparkles className="h-5 w-5 text-primary" /></div>
          <div className="flex-1">
            <h3 className="text-sm font-semibold">AI Insight</h3>
            <p className="mt-1 text-sm text-muted-foreground">
              {u.new_24h > 0 ? `${u.new_24h} new signups in the last 24h. ` : 'No new signups in the last 24h. '}
              {s.order_run_errors_24h > 0 ? `⚠️ ${s.order_run_errors_24h} order run failure(s) detected.` : (s.failed_payments_24h > 0 ? `⚠️ ${s.failed_payments_24h} failed payment(s) in last 24h.` : 'All systems healthy.')}
            </p>
          </div>
        </div>
      </Card>
    </div>
  );
}

function Kpi({ icon: Icon, label, value, delta, accent }: any) {
  return (
    <Card className={cn('relative overflow-hidden border-white/5 bg-white/[0.02] p-4')}>
      <div className={cn('pointer-events-none absolute inset-0 bg-gradient-to-br', accent)} />
      <div className="relative space-y-2">
        <div className="flex items-center justify-between">
          <Icon className="h-4 w-4 text-muted-foreground" />
          <ArrowUpRight className="h-3.5 w-3.5 text-muted-foreground/50" />
        </div>
        <div className="text-2xl font-semibold tracking-tight">{value ?? '—'}</div>
        <div className="text-xs text-muted-foreground">{label} · <span className="text-foreground/70">{delta}</span></div>
      </div>
    </Card>
  );
}

function Section({ title, icon: Icon, children }: any) {
  return (
    <Card className="border-white/5 bg-white/[0.02] p-4">
      <div className="mb-3 flex items-center gap-2">
        <Icon className="h-4 w-4 text-muted-foreground" />
        <h3 className="text-sm font-semibold tracking-tight">{title}</h3>
      </div>
      <div className="space-y-2">{children}</div>
    </Card>
  );
}

function Row({ label, value, danger }: { label: string; value: any; danger?: boolean }) {
  return (
    <div className="flex items-center justify-between border-b border-white/5 py-1.5 text-sm last:border-0">
      <span className="text-muted-foreground">{label}</span>
      <span className={cn('font-medium tabular-nums', danger && 'text-destructive')}>{value ?? '—'}</span>
    </div>
  );
}
