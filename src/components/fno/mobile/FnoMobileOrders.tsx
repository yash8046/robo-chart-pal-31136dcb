// Mobile orders: status tabs on top of the existing FnoOpenOrders component.
// All ordering business logic (cancel, modify, bracket, AMO, GTT) is reused
// from the existing component — this wrapper just adds the filtered view.

import { useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { contractLabel } from '../../../../supabase/functions/_shared/options/orders';
import { fmtExpiry, useFnoAccount } from '@/lib/fno/api';
import FnoOpenOrders from '@/components/fno/FnoOpenOrders';

type Filter = 'all' | 'pending' | 'executed' | 'cancelled';

const STATUS_TONE: Record<string, string> = {
  open: 'bg-primary/15 text-primary',
  pending: 'bg-warning/15 text-warning',
  filled: 'bg-gain/15 text-gain',
  cancelled: 'bg-muted/40 text-muted-foreground',
  rejected: 'bg-loss/15 text-loss',
  partially_filled: 'bg-warning/15 text-warning',
};

export default function FnoMobileOrders({ marketOpen }: { marketOpen: boolean }) {
  const account = useFnoAccount();
  const [filter, setFilter] = useState<Filter>('all');

  const saved = account.data?.orders;
  const orders = useMemo(() => saved ?? [], [saved]);

  const counts = useMemo(
    () => ({
      all: orders.length,
      pending: orders.filter(o => o.status === 'pending' || o.status === 'open').length,
      executed: orders.filter(o => o.status === 'filled' || o.status === 'partially_filled').length,
      cancelled: orders.filter(o => o.status === 'cancelled' || o.status === 'rejected').length,
    }),
    [orders],
  );

  const visible = useMemo(() => {
    if (filter === 'all') return orders;
    if (filter === 'pending') return orders.filter(o => o.status === 'pending' || o.status === 'open');
    if (filter === 'executed') return orders.filter(o => o.status === 'filled' || o.status === 'partially_filled');
    return orders.filter(o => o.status === 'cancelled' || o.status === 'rejected');
  }, [orders, filter]);

  if (account.isLoading)
    return (
      <p className="flex items-center gap-2 p-4 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading orders…
      </p>
    );
  if (account.error)
    return (
      <div className="p-4 text-sm text-loss">
        {account.error.message}{' '}
        <Button variant="link" onClick={() => account.refetch()}>
          Retry
        </Button>
      </div>
    );
  if (!account.data) return null;

  return (
    <div className="space-y-3 px-3 pt-3">
      {/* Filter pills */}
      <div className="flex gap-1 overflow-x-auto rounded-full bg-card/40 p-1 scrollbar-none">
        {(
          [
            ['all', `All (${counts.all})`],
            ['pending', `Pending (${counts.pending})`],
            ['executed', `Executed (${counts.executed})`],
            ['cancelled', `Cancelled (${counts.cancelled})`],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setFilter(k)}
            className={cn(
              'min-h-9 shrink-0 rounded-full px-3 text-[11px] font-semibold transition-colors',
              filter === k ? 'bg-primary/20 text-primary' : 'text-muted-foreground',
            )}
          >
            {label}
          </button>
        ))}
      </div>

      {filter === 'all' || filter === 'pending' ? (
        <FnoOpenOrders orders={orders} marketOpen={marketOpen} />
      ) : (
        <>
          {visible.length === 0 ? (
            <div className="rounded-2xl bg-card/40 p-6 text-center text-sm text-muted-foreground">
              No {filter} orders.
            </div>
          ) : (
            <ul className="space-y-2">
              {visible.map(o => (
                <li
                  key={o.id}
                  className="rounded-2xl border border-border/40 bg-card/40 p-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-1.5 text-xs font-semibold">
                        <span className={o.side === 'buy' ? 'text-gain' : 'text-loss'}>
                          {o.side === 'buy' ? 'Buy' : 'Sell'}
                        </span>
                        <span className="text-foreground">{contractLabel(o)}</span>
                        <span className="text-muted-foreground">· {fmtExpiry(o.expiry)}</span>
                      </p>
                      <p className="mt-0.5 font-mono text-[11px] text-muted-foreground">
                        {o.lots} lot{o.lots > 1 ? 's' : ''}
                        {o.limit_price != null && <> @ {o.limit_price.toFixed(2)}</>}
                        {o.executed_price != null && <> · filled {o.executed_price.toFixed(2)}</>}
                      </p>
                    </div>
                    <span
                      className={cn(
                        'shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold capitalize',
                        STATUS_TONE[o.status] ?? 'bg-muted/40 text-muted-foreground',
                      )}
                    >
                      {o.status.replace('_', ' ')}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
