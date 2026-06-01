import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import {
  Users, TrendingUp, IndianRupee, Brain, Activity, CreditCard,
  ArrowUpRight, RefreshCw, Sparkles, Crown, Flame, BarChart3, Trophy, TrendingDown, Clock,
  ChevronLeft, ChevronRight,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

type Stats = any;

const PAGE_SIZE = 10;

export default function AdminDashboardPage() {
  const [stats, setStats] = useState<Stats | null>(null);
  const [plans, setPlans] = useState<any>(null);
  const [boards, setBoards] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [pages, setPages] = useState<Record<string, number>>({
    most_active: 0, top_symbols: 0, top_profit: 0, top_loss: 0, recent_trades: 0,
  });
  const setPage = (k: string, n: number) => setPages(p => ({ ...p, [k]: Math.max(0, n) }));
  const paginate = <T,>(arr: T[], k: string): T[] => {
    const start = (pages[k] || 0) * PAGE_SIZE;
    return (arr || []).slice(start, start + PAGE_SIZE);
  };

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

      {/* Trading leaderboards */}
      <div className="grid gap-4 lg:grid-cols-2">
        <LeaderCard
          title="Most Active Users (30d)" icon={Flame} accent="text-orange-400" empty="No trades yet."
          page={pages.most_active} pageSize={PAGE_SIZE} total={(boards?.most_active || []).length}
          onPageChange={(n) => setPage('most_active', n)}
        >
          {paginate(boards?.most_active || [], 'most_active').map((r: any, i: number) => (
            <LeaderRow
              key={r.user_id}
              rank={pages.most_active * PAGE_SIZE + i + 1}
              name={r.full_name || r.email || r.user_id.slice(0, 8)}
              sub={r.email}
              value={`${r.trade_count} trades`}
              hint={`PnL ₹${fmtInt(r.pnl_30d)}`}
              hintTone={Number(r.pnl_30d) >= 0 ? 'pos' : 'neg'}
            />
          ))}
        </LeaderCard>

        <LeaderCard
          title="Most Traded Symbols (30d)" icon={BarChart3} accent="text-violet-400" empty="No symbol data."
          page={pages.top_symbols} pageSize={PAGE_SIZE} total={(boards?.top_symbols || []).length}
          onPageChange={(n) => setPage('top_symbols', n)}
        >
          {paginate(boards?.top_symbols || [], 'top_symbols').map((r: any, i: number) => (
            <LeaderRow
              key={`${r.symbol}-${r.market}`}
              rank={pages.top_symbols * PAGE_SIZE + i + 1}
              name={r.symbol}
              sub={`${r.market || 'mkt'} · ${r.user_count} users`}
              value={`${r.trade_count} trades`}
              hint={`Vol ₹${fmtInt(r.volume_inr)}`}
            />
          ))}
        </LeaderCard>

        <LeaderCard
          title="Top Profit Makers" icon={Trophy} accent="text-emerald-400" empty="No profitable users yet."
          page={pages.top_profit} pageSize={PAGE_SIZE} total={(boards?.top_profit || []).length}
          onPageChange={(n) => setPage('top_profit', n)}
        >
          {paginate(boards?.top_profit || [], 'top_profit').map((r: any, i: number) => (
            <LeaderRow
              key={r.user_id}
              rank={pages.top_profit * PAGE_SIZE + i + 1}
              name={r.full_name || r.email || r.user_id.slice(0, 8)}
              sub={r.email}
              value={`+₹${fmtInt(r.total_pnl)}`}
              valueTone="pos"
              hint={`${r.closed_trades} closed`}
            />
          ))}
        </LeaderCard>

        <LeaderCard
          title="Top Loss Makers" icon={TrendingDown} accent="text-rose-400" empty="No losses recorded."
          page={pages.top_loss} pageSize={PAGE_SIZE} total={(boards?.top_loss || []).length}
          onPageChange={(n) => setPage('top_loss', n)}
        >
          {paginate(boards?.top_loss || [], 'top_loss').map((r: any, i: number) => (
            <LeaderRow
              key={r.user_id}
              rank={pages.top_loss * PAGE_SIZE + i + 1}
              name={r.full_name || r.email || r.user_id.slice(0, 8)}
              sub={r.email}
              value={`-₹${fmtInt(Math.abs(Number(r.total_pnl)))}`}
              valueTone="neg"
              hint={`${r.closed_trades} closed`}
            />
          ))}
        </LeaderCard>
      </div>

      <Card className="border-white/5 bg-white/[0.02] p-4">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <Clock className="h-4 w-4 text-muted-foreground" />
          <h3 className="text-sm font-semibold tracking-tight">Recent Trades</h3>
          <span className="ml-auto text-xs text-muted-foreground">{(boards?.recent_trades || []).length} trades</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs uppercase tracking-wide text-muted-foreground">
              <tr className="border-b border-white/5">
                <th className="px-2 py-2 text-left font-medium">User</th>
                <th className="px-2 py-2 text-left font-medium">Symbol</th>
                <th className="px-2 py-2 text-left font-medium">Side</th>
                <th className="px-2 py-2 text-right font-medium">Qty</th>
                <th className="px-2 py-2 text-right font-medium">Price</th>
                <th className="px-2 py-2 text-right font-medium">P&amp;L</th>
                <th className="px-2 py-2 text-right font-medium">When</th>
              </tr>
            </thead>
            <tbody>
              {(boards?.recent_trades || []).length === 0 ? (
                <tr><td colSpan={7} className="px-2 py-6 text-center text-muted-foreground">No trades yet.</td></tr>
              ) : paginate(boards?.recent_trades || [], 'recent_trades').map((t: any) => {
                const pnl = t.realized_pnl == null ? null : Number(t.realized_pnl);
                return (
                  <tr key={t.id} className="border-b border-white/5 last:border-0">
                    <td className="px-2 py-2" data-label="User">
                      <div className="truncate font-medium">{t.full_name || t.email || (t.user_id || '').slice(0, 8)}</div>
                      <div className="truncate text-xs text-muted-foreground">{t.email}</div>
                    </td>
                    <td className="px-2 py-2" data-label="Symbol">
                      <div className="font-medium">{t.symbol}</div>
                      <div className="text-xs text-muted-foreground">{t.market}</div>
                    </td>
                    <td className="px-2 py-2" data-label="Side">
                      <div className="flex flex-wrap items-center gap-1">
                        <Badge variant="outline" className={cn(
                          'uppercase',
                          t.side === 'buy' ? 'border-emerald-500/30 text-emerald-400' : 'border-rose-500/30 text-rose-400',
                        )}>{t.side === 'buy' ? 'LONG' : 'SHORT'}</Badge>
                        {t.status === 'queued' && (
                          <Badge variant="outline" className="border-amber-500/40 bg-amber-500/10 text-[10px] uppercase text-amber-400">Queued</Badge>
                        )}
                      </div>
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums" data-label="Qty">{Number(t.quantity).toLocaleString('en-IN')}</td>
                    <td className="px-2 py-2 text-right tabular-nums" data-label="Price">{t.currency === 'INR' ? '₹' : ''}{Number(t.price).toLocaleString('en-IN', { maximumFractionDigits: 2 })}</td>
                    <td className={cn(
                      'px-2 py-2 text-right tabular-nums',
                      pnl === null && 'text-muted-foreground',
                      pnl !== null && pnl > 0 && 'text-emerald-400',
                      pnl !== null && pnl < 0 && 'text-rose-400',
                      pnl === 0 && 'text-muted-foreground',
                    )} data-label="P&L">{pnl === null ? '—' : `${pnl >= 0 ? '+' : ''}₹${fmtInt(pnl)}`}</td>
                    <td className="px-2 py-2 text-right text-xs text-muted-foreground" data-label="When">{timeAgo(t.created_at)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <Pager
          page={pages.recent_trades}
          pageSize={PAGE_SIZE}
          total={(boards?.recent_trades || []).length}
          onPageChange={(n) => setPage('recent_trades', n)}
        />
      </Card>
    </div>
  );
}

function Pager({ page, pageSize, total, onPageChange }: { page: number; pageSize: number; total: number; onPageChange: (n: number) => void }) {
  if (!total || total <= pageSize) return null;
  const totalPages = Math.ceil(total / pageSize);
  const start = page * pageSize + 1;
  const end = Math.min(total, (page + 1) * pageSize);
  return (
    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-white/5 pt-3">
      <span className="text-xs text-muted-foreground">{start}–{end} of {total}</span>
      <div className="flex flex-wrap items-center justify-end gap-1">
        <Button variant="outline" size="sm" disabled={page === 0} onClick={() => onPageChange(page - 1)}>
          <ChevronLeft className="h-3.5 w-3.5" /> Prev
        </Button>
        <span className="px-2 text-xs text-muted-foreground tabular-nums">{page + 1} / {totalPages}</span>
        <Button variant="outline" size="sm" disabled={page >= totalPages - 1} onClick={() => onPageChange(page + 1)}>
          Next <ChevronRight className="h-3.5 w-3.5" />
        </Button>
      </div>
    </div>
  );
}

function fmtInt(v: any) {
  const n = Number(v || 0);
  return Math.round(n).toLocaleString('en-IN');
}

function timeAgo(iso: string) {
  if (!iso) return '—';
  const diff = Date.now() - new Date(iso).getTime();
  const s = Math.floor(diff / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h`;
  const d = Math.floor(h / 24);
  return `${d}d`;
}

function LeaderCard({ title, icon: Icon, accent, empty, children, page, pageSize, total, onPageChange }: any) {
  const arr = Array.isArray(children) ? children : [children];
  const hasItems = arr.filter(Boolean).length > 0;
  return (
    <Card className="border-white/5 bg-white/[0.02] p-4">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Icon className={cn('h-4 w-4', accent)} />
        <h3 className="text-sm font-semibold tracking-tight">{title}</h3>
        {typeof total === 'number' && total > 0 && (
          <span className="ml-auto text-xs text-muted-foreground">{total} total</span>
        )}
      </div>
      {hasItems ? <div className="space-y-1">{children}</div> : <div className="py-6 text-center text-xs text-muted-foreground">{empty}</div>}
      {typeof page === 'number' && typeof pageSize === 'number' && typeof total === 'number' && (
        <Pager page={page} pageSize={pageSize} total={total} onPageChange={onPageChange} />
      )}
    </Card>
  );
}

function LeaderRow({ rank, name, sub, value, valueTone, hint, hintTone }: any) {
  const toneClass = (t?: string) => t === 'pos' ? 'text-emerald-400' : t === 'neg' ? 'text-rose-400' : 'text-foreground';
  return (
    <div className="flex items-center gap-2 rounded-md px-1.5 py-2 hover:bg-white/[0.03] sm:gap-3 sm:px-2">
      <div className={cn(
        'grid h-7 w-7 shrink-0 place-items-center rounded-full text-xs font-bold',
        rank === 1 ? 'bg-amber-500/20 text-amber-400'
        : rank === 2 ? 'bg-slate-400/20 text-slate-300'
        : rank === 3 ? 'bg-orange-700/20 text-orange-400'
        : 'bg-white/5 text-muted-foreground',
      )}>{rank}</div>
      <div className="min-w-0 flex-1 overflow-hidden">
        <div className="truncate text-sm font-medium">{name}</div>
        {sub && <div className="truncate text-xs text-muted-foreground">{sub}</div>}
      </div>
      <div className="shrink-0 max-w-[44%] overflow-hidden text-right">
        <div className={cn('truncate text-sm font-semibold tabular-nums', toneClass(valueTone))}>{value}</div>
        {hint && <div className={cn('truncate text-[10px] tabular-nums', toneClass(hintTone) === 'text-foreground' ? 'text-muted-foreground' : toneClass(hintTone))}>{hint}</div>}
      </div>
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
    <div className="flex items-center justify-between gap-3 border-b border-white/5 py-1.5 text-sm last:border-0">
      <span className="min-w-0 flex-1 truncate text-muted-foreground">{label}</span>
      <span className={cn('shrink-0 truncate text-right font-medium tabular-nums max-w-[55%]', danger && 'text-destructive')}>{value ?? '—'}</span>
    </div>
  );
}
