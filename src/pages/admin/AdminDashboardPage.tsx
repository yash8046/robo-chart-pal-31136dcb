import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { LucideIcon } from 'lucide-react';
import { Users, TrendingUp, IndianRupee, Brain, Activity, CreditCard, Crown, ClipboardList } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { AdminError, AdminPageHeader, RefreshButton } from '@/components/admin/AdminPage';
import { useAdminRole } from '@/hooks/useAdminRole';
import { usePageVisible } from '@/hooks/usePageVisible';
import { adminRpc } from '@/lib/adminRequests';
import { PLAN_LABELS } from '@/lib/planNames';
import { cn } from '@/lib/utils';

type Group = Record<string, number | string | null | undefined>;
type Stats = Partial<Record<'users' | 'trading' | 'revenue' | 'ai' | 'system' | 'credits', Group>>;

const count = (value: unknown) => (value == null ? '—' : Number(value).toLocaleString('en-IN'));
const rupees = (value: unknown) => (value == null ? '—' : `₹${count(value)}`);
const pair = (a: unknown, b: unknown) => `${count(a)} / ${count(b)}`;

export default function AdminDashboardPage() {
  const { has } = useAdminRole();
  const showRevenue = has(['admin', 'analyst']);
  const visible = usePageVisible();
  const [stats, setStats] = useState<Stats | null>(null);
  const [plans, setPlans] = useState<Group | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const [main, breakdown] = await Promise.allSettled([adminRpc<Stats>('get_admin_dashboard_stats'), adminRpc<Group>('admin_plan_breakdown')]);
    if (main.status === 'fulfilled') { setStats(main.value); setUpdatedAt(new Date()); }
    if (breakdown.status === 'fulfilled') setPlans(breakdown.value);
    const failed = [main, breakdown].find((r) => r.status === 'rejected');
    setError(failed ? (failed as PromiseRejectedResult).reason.message : null);
    setLoading(false);
  }, []);
  useEffect(() => {
    if (!visible) return;
    void load();
    const timer = setInterval(load, 30_000);
    return () => clearInterval(timer);
  }, [load, visible]);

  const u = stats?.users ?? {};
  const t = stats?.trading ?? {};
  const r = stats?.revenue ?? {};
  const a = stats?.ai ?? {};
  const s = stats?.system ?? {};
  const c = stats?.credits ?? {};

  const attention: { text: string; to?: string }[] = [];
  if (stats) {
    if (Number(s.order_run_errors_24h) > 0) attention.push({ text: `Order runs with errors in the last 24 hours: ${count(s.order_run_errors_24h)}`, to: has('admin') ? '/admin/diagnostics' : undefined });
    if (Number(s.failed_payments_24h) > 0) attention.push({ text: `Failed payments in the last 24 hours: ${count(s.failed_payments_24h)}`, to: showRevenue ? '/admin/revenue' : undefined });
    if (Number(s.open_abuse_reports) > 0) attention.push({ text: `Open abuse reports: ${count(s.open_abuse_reports)}`, to: has(['admin', 'moderator', 'support']) ? '/admin/security' : undefined });
    if (Number(plans?.expired_paid) > 0) attention.push({ text: `Accounts that still show a paid plan after it ended: ${count(plans?.expired_paid)}` });
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader title="Control Center" description={updatedAt ? `Updated ${updatedAt.toLocaleTimeString('en-GB')}` : 'Users, revenue and platform activity'}>
        <RefreshButton onClick={load} loading={loading} />
      </AdminPageHeader>

      <AdminError message={error && (stats ? `Showing older numbers. ${error}` : error)} onRetry={load} />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi icon={Users} label="Total users" value={count(u.total)} detail={`${count(u.new_24h)} new in 24h`} accent="text-primary" />
        <Kpi icon={Activity} label="Active in 24h" value={count(u.active_24h)} detail={`${count(u.active_7d)} this week, ${count(u.traded_24h)} traded`} accent="text-gain" />
        <Kpi icon={TrendingUp} label="Trades in 24h" value={count(t.trades_24h)} detail={`${count(t.total_trades)} all time`} accent="text-foreground" />
        {showRevenue
          ? <Kpi icon={IndianRupee} label="Revenue in 30 days" value={rupees(r.revenue_inr_30d)} detail={`${rupees(r.revenue_inr_total)} all time`} accent="text-warning" />
          : <Kpi icon={Crown} label="Paying users" value={count(plans?.paid_total)} detail={`${count(plans?.expiring_7d)} plans end within 7 days`} accent="text-warning" />}
      </div>

      {stats && (
        <Card className="border-border/50 p-4">
          <div className="mb-2 flex items-center gap-2 text-sm font-semibold"><ClipboardList className="h-4 w-4 text-muted-foreground" />Needs attention</div>
          {attention.length === 0
            ? <p className="text-sm text-muted-foreground">No failed payments, order errors or open reports.</p>
            : <ul className="space-y-1.5 text-sm">{attention.map((item) => (
                <li key={item.text}>{item.to ? <Link to={item.to} className="text-warning underline underline-offset-4">{item.text}</Link> : <span className="text-warning">{item.text}</span>}</li>
              ))}</ul>}
        </Card>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <Section title="Users and growth" icon={Users}>
          <Row label="New (7d)" value={count(u.new_7d)} />
          <Row label="Active (7d)" value={count(u.active_7d)} />
          <Row label="Reward claims (24h)" value={count(u.reward_claimers_24h)} />
          <Row label="Signed in (24h)" value={count(u.signed_in_24h)} />
          <Row label="Traded (24h)" value={count(u.traded_24h)} />
        </Section>

        <Section title="Trading" icon={TrendingUp}>
          <Row label="Open positions" value={count(t.open_positions)} />
          <Row label="Stock / crypto" value={pair(t.stock_positions, t.crypto_positions)} />
          <Row label="Buys / sells (24h)" value={pair(t.buy_trades_24h, t.sell_trades_24h)} />
          <Row label="Open limit orders" value={count(t.open_limit_orders)} />
        </Section>

        {showRevenue && (
          <Section title="Revenue" icon={IndianRupee}>
            <Row label="Active subscriptions" value={count(r.paid_subscriptions)} />
            <Row label="Purchases" value={count(r.total_purchases)} />
            <Row label="All-time revenue" value={rupees(r.revenue_inr_total)} />
          </Section>
        )}

        <Section title="Plans" icon={Crown}>
          <Row label={PLAN_LABELS.free} value={count(plans?.starter)} />
          <Row label={PLAN_LABELS.basic} value={count(plans?.starter_plus)} />
          <Row label={PLAN_LABELS.pro} value={count(plans?.trader)} />
          <Row label={PLAN_LABELS.elite} value={count(plans?.pro)} />
          <Row label="All paid plans" value={count(plans?.paid_total)} />
          <Row label="Ending within 7 days" value={count(plans?.expiring_7d)} />
          <Row label="Ended, not yet moved to Free" value={count(plans?.expired_paid)} danger={Number(plans?.expired_paid) > 0} />
        </Section>

        <Section title="AI features" icon={Brain}>
          <Row label="Requests (24h)" value={count(a.requests_24h)} />
          <Row label="Successful (24h)" value={count(a.success_24h)} />
          <Row label="Errors (24h)" value={count(a.errors_24h)} danger={Number(a.errors_24h) > 0} />
          <Row label="Tokens (24h)" value={count(a.tokens_24h)} />
          <Row label="Cost (24h)" value={a.cost_usd_24h == null ? '—' : `$${Number(a.cost_usd_24h).toFixed(2)}`} />
        </Section>

        <Section title="Credits" icon={CreditCard}>
          <Row label="Held by users" value={count(c.total_balance)} />
          <Row label="Spent (24h)" value={count(c.spent_24h)} />
        </Section>

        <Section title="System" icon={Activity}>
          <Row label="Suspended users" value={count(s.banned_users)} />
          <Row label="Open abuse reports" value={count(s.open_abuse_reports)} danger={Number(s.open_abuse_reports) > 0} />
          <Row label="Failed payments (24h)" value={count(s.failed_payments_24h)} danger={Number(s.failed_payments_24h) > 0} />
          <Row label="Order runs with errors (24h)" value={count(s.order_run_errors_24h)} danger={Number(s.order_run_errors_24h) > 0} />
        </Section>
      </div>

      {showRevenue && (
        <p className="text-xs text-muted-foreground">
          Leaderboards, top symbols and recent trades are on the <Link to="/admin/statistics" className="text-primary underline underline-offset-4">Statistics</Link> page.
        </p>
      )}
    </div>
  );
}

function Kpi({ icon: Icon, label, value, detail, accent }: { icon: LucideIcon; label: string; value: string; detail: string; accent: string }) {
  return (
    <Card className="space-y-2 border-border/50 p-4">
      <Icon className={cn('h-4 w-4', accent)} />
      <div className="text-xl font-semibold tabular-nums sm:text-2xl">{value}</div>
      <div className="text-xs font-medium text-muted-foreground">{label}</div>
      <div className="text-[11px] text-muted-foreground">{detail}</div>
    </Card>
  );
}

function Section({ title, icon: Icon, children }: { title: string; icon: LucideIcon; children: ReactNode }) {
  return (
    <Card className="border-border/50 bg-muted/30 p-4">
      <div className="mb-3 flex items-center gap-2">
        <Icon className="h-4 w-4 text-muted-foreground" />
        <h2 className="text-sm font-semibold">{title}</h2>
      </div>
      <dl className="space-y-2">{children}</dl>
    </Card>
  );
}

function Row({ label, value, danger }: { label: string; value: string; danger?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-border/50 py-1.5 text-sm last:border-0">
      <dt className="min-w-0 flex-1 text-muted-foreground">{label}</dt>
      <dd className={cn('shrink-0 text-right font-medium tabular-nums', danger && 'text-destructive')}>{value}</dd>
    </div>
  );
}
