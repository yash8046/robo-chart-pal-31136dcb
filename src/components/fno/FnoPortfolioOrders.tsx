// F&O AMO / GTT / brackets surfaced inside the Portfolio page with small
// Open / Executed tabs, like ZeroStake's portfolio.
//
// Open    → active GTT groups + pending AMO + live brackets + queued limits
// Executed → filled, cancelled, expired, rejected

import { useMemo, useState } from 'react';
import { ChevronRight, Loader2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { contractLabel } from '../../../supabase/functions/_shared/options/orders';
import { fmtExpiry, inr, useFnoAccount, useGttOrders, type FnoOrder, type GttOrder } from '@/lib/fno/api';
import FnoOpenOrders from '@/components/fno/FnoOpenOrders';

type Tab = 'open' | 'executed';

const STATUS_TONE: Record<string, string> = {
  open: 'bg-primary/15 text-primary',
  pending: 'bg-warning/15 text-warning',
  filled: 'bg-gain/15 text-gain',
  cancelled: 'bg-muted/40 text-muted-foreground',
  rejected: 'bg-loss/15 text-loss',
  partially_filled: 'bg-warning/15 text-warning',
};

const GTT_STATUS_TONE: Record<GttOrder['status'], string> = {
  active: 'bg-primary/15 text-primary',
  triggered: 'bg-gain/15 text-gain',
  cancelled: 'bg-muted/40 text-muted-foreground',
  expired: 'bg-muted/40 text-muted-foreground',
  rejected: 'bg-loss/15 text-loss',
};

export default function FnoPortfolioOrders() {
  const account = useFnoAccount();
  const gtt = useGttOrders();
  const [tab, setTab] = useState<Tab>('open');

  const orders = account.data?.orders ?? [];
  const gtts = gtt.data?.gtts ?? [];

  const counts = useMemo(() => {
    const openOrders = orders.filter(o => o.status === 'pending' || o.status === 'open');
    const activeGtts = gtts.filter(g => g.status === 'active');
    const executedOrders = orders.filter(o => o.status !== 'pending' && o.status !== 'open');
    const settledGtts = gtts.filter(g => g.status !== 'active');
    return {
      open: openOrders.length + activeGtts.length,
      executed: executedOrders.length + settledGtts.length,
    };
  }, [orders, gtts]);

  if (!account.data || (counts.open === 0 && counts.executed === 0)) return null;

  const marketOpen = !!account.data.marketOpen;

  return (
    <div>
      <div className="flex items-center justify-between mb-2 px-1">
        <div className="flex items-center gap-1.5">
          <span className="text-[11px] text-muted-foreground/70 font-semibold uppercase tracking-wider">
            F&amp;O · AMO &amp; GTT
          </span>
        </div>
        <Link
          to="/fno?tab=orders&view=tabs"
          className="flex items-center gap-0.5 text-[11px] font-semibold text-primary"
        >
          Open full view <ChevronRight className="h-3 w-3" />
        </Link>
      </div>

      {/* Small tabs — Open / Executed (ZeroStake pattern) */}
      <div className="mb-2 flex rounded-full bg-card/40 p-0.5">
        {(
          [
            ['open', `Open (${counts.open})`],
            ['executed', `Executed (${counts.executed})`],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={cn(
              'min-h-8 flex-1 rounded-full text-[11px] font-semibold transition-colors',
              tab === k ? 'bg-primary/20 text-primary' : 'text-muted-foreground',
            )}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="rounded-2xl border border-border/30 bg-card/60 p-3">
        {tab === 'open' ? (
          counts.open === 0 ? (
            <p className="py-3 text-center text-xs text-muted-foreground">
              No open F&amp;O orders. Place a limit / bracket / GTT from the Trade panel.
            </p>
          ) : (
            // Full existing FnoOpenOrders handles AMO + GTT + bracket cards
            // including cancel / modify flows.
            <FnoOpenOrders orders={orders} marketOpen={marketOpen} />
          )
        ) : (
          <ExecutedList orders={orders} gtts={gtts} />
        )}
      </div>
    </div>
  );
}

function ExecutedList({ orders, gtts }: { orders: FnoOrder[]; gtts: GttOrder[] }) {
  const items = useMemo(() => {
    const ordRows = orders
      .filter(o => o.status !== 'pending' && o.status !== 'open')
      .map(o => ({
        kind: 'order' as const,
        id: o.id,
        at: Date.parse(o.executed_at ?? o.cancelled_at ?? o.created_at ?? ''),
        order: o,
      }));
    const gttRows = gtts
      .filter(g => g.status !== 'active')
      .map(g => ({
        kind: 'gtt' as const,
        id: g.id,
        at: Date.parse(g.triggered_at ?? g.created_at ?? ''),
        gtt: g,
      }));
    return [...ordRows, ...gttRows].sort((a, b) => (b.at || 0) - (a.at || 0)).slice(0, 30);
  }, [orders, gtts]);

  if (items.length === 0) {
    return (
      <p className="py-3 text-center text-xs text-muted-foreground">
        Nothing executed yet. Filled, cancelled, and expired orders show up here.
      </p>
    );
  }

  return (
    <ul className="space-y-1.5">
      {items.map(item =>
        item.kind === 'order' ? (
          <OrderRow key={item.id} order={item.order} />
        ) : (
          <GttRow key={item.id} gtt={item.gtt} />
        ),
      )}
    </ul>
  );
}

function OrderRow({ order: o }: { order: FnoOrder }) {
  const labelFor = (o: FnoOrder) => {
    if (o.status === 'filled' && o.executed_price != null) return `filled @ ${o.executed_price.toFixed(2)}`;
    if (o.status === 'partially_filled' && o.executed_price != null) return `part @ ${o.executed_price.toFixed(2)}`;
    if (o.status === 'cancelled') return o.cancel_reason ? `cancelled · ${o.cancel_reason.replace(/_/g, ' ')}` : 'cancelled';
    return o.status.replace(/_/g, ' ');
  };
  return (
    <li className="flex items-center justify-between gap-2 rounded-xl bg-background/40 p-2.5 text-xs">
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-1.5 font-semibold">
          <span className={o.side === 'buy' ? 'text-gain' : 'text-loss'}>
            {o.side === 'buy' ? 'Buy' : 'Sell'}
          </span>
          <span className="truncate">{contractLabel(o)}</span>
          <span className="text-muted-foreground">· {fmtExpiry(o.expiry)}</span>
        </p>
        <p className="mt-0.5 font-mono text-[10px] text-muted-foreground">
          {o.lots} lot{o.lots > 1 ? 's' : ''}
          {o.limit_price != null && <> · limit {o.limit_price.toFixed(2)}</>}
        </p>
      </div>
      <span
        className={cn(
          'shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold capitalize',
          STATUS_TONE[o.status] ?? 'bg-muted/40 text-muted-foreground',
        )}
      >
        {labelFor(o)}
      </span>
    </li>
  );
}

function GttRow({ gtt: g }: { gtt: GttOrder }) {
  return (
    <li className="flex items-center justify-between gap-2 rounded-xl bg-background/40 p-2.5 text-xs">
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-1.5 font-semibold">
          <span className={g.side === 'buy' ? 'text-gain' : 'text-loss'}>
            {g.side === 'buy' ? 'Buy' : 'Sell'}
          </span>
          <span className="truncate">
            {g.instrument} {g.kind === 'future' ? 'FUT' : `${g.strike} ${g.option_type}`}
          </span>
          <span className="text-muted-foreground">· {fmtExpiry(g.expiry)}</span>
          <span className="rounded-full bg-primary/15 px-1.5 py-0.5 text-[9px] font-normal text-primary">GTT</span>
        </p>
        <p className="mt-0.5 font-mono text-[10px] text-muted-foreground">
          {g.lots} lot{g.lots > 1 ? 's' : ''} · trigger {g.trigger_dir === 'above' ? '↑' : '↓'} {g.trigger_price.toFixed(2)}
        </p>
      </div>
      <span className={cn('shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold capitalize', GTT_STATUS_TONE[g.status])}>
        {g.status}
      </span>
    </li>
  );
}
