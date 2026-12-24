// Mobile positions: summary band + expandable cards. Reuses the same data
// from useFnoAccount; no new business logic.

import { useState } from 'react';
import { ChevronDown, Download, Loader2, RotateCcw } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { findInstrument } from '../../../../supabase/functions/_shared/options/instruments';
import {
  positionMtm,
  priceLeg,
  type ClosedFnoPosition,
  type FnoPosition,
} from '../../../../supabase/functions/_shared/options/ledger';
import { useUnifiedFnoCash } from '@/hooks/useUnifiedFnoCash';
import { netGreeks } from '../../../../supabase/functions/_shared/options/strategy';
import { fmtExpiry, inr, marketInputs, useFnoAccount, useFnoQuote } from '@/lib/fno/api';
import { useGamificationContext } from '@/contexts/GamificationContext';
import { ExitAllSwipe } from '../ExitAllSwipe';

const legLabel = (l: FnoPosition['legs'][number]) =>
  `${l.side === 'buy' ? 'B' : 'S'} ${l.lots}× ${l.kind === 'future' ? 'FUT' : `${l.strike} ${l.optionType}`}`;
const pnlCls = (v: number) => (v > 0 ? 'text-gain' : v < 0 ? 'text-loss' : 'text-muted-foreground');

function exportCsv(history: ClosedFnoPosition[]) {
  const rows = [
    ['Closed', 'Instrument', 'Expiry', 'Strategy', 'Legs', 'Charges', 'Realized P&L', 'Reason'],
    ...history.map(h => [
      new Date(h.closedAt).toISOString(),
      h.instrument,
      h.expiry,
      h.strategyName ?? '',
      h.legs.map(legLabel).join(' | '),
      (h.entryCharges + h.exitCharges).toFixed(2),
      h.realized.toFixed(2),
      h.reason,
    ]),
  ];
  const blob = new Blob(
    [rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n')],
    { type: 'text/csv' },
  );
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'fno-practice-history.csv';
  a.click();
  URL.revokeObjectURL(a.href);
}

function PositionCard({
  position,
  onClose,
  closing,
  marketOpen,
}: {
  position: FnoPosition;
  onClose: () => void;
  closing: boolean;
  marketOpen: boolean;
}) {
  const [open, setOpen] = useState(false);
  const { data } = useFnoQuote(position.instrument);
  const inst = findInstrument(position.instrument);
  const quote = data?.status === 'available' ? data.quote : undefined;
  const market = quote ? marketInputs(quote) : null;
  const marks = market && inst ? position.legs.map(l => priceLeg(l, inst, position.expiry, market)) : null;
  const mtm = marks ? positionMtm(position, marks) : null;
  const g = market ? netGreeks(position.legs, position.lotSize, position.expiry, market) : null;
  const isGain = (mtm ?? 0) > 0;
  const isLoss = (mtm ?? 0) < 0;
  return (
    <article className={cn(
      'glass-card relative overflow-hidden rounded-2xl',
      isGain && 'border-gain/25',
      isLoss && 'border-loss/25',
    )}>
      {(isGain || isLoss) && (
        <span aria-hidden className={cn(
          'pointer-events-none absolute inset-y-0 left-0 w-0.5',
          isGain ? 'bg-gain/70' : 'bg-loss/70',
        )} />
      )}
      <button
        type="button"
        onClick={() => setOpen(v => !v)}
        className="flex w-full items-start justify-between gap-3 p-3 text-left active:bg-card/60"
      >
        <div className="min-w-0 flex-1">
          <h3 className="truncate font-semibold">
            {position.strategyName ?? `${position.instrument} ${fmtExpiry(position.expiry)}`}
          </h3>
          <p className="truncate text-[11px] text-muted-foreground">
            {position.instrument} · {fmtExpiry(position.expiry)} · Lot {position.lotSize}
          </p>
        </div>
        <div className="flex items-center gap-2 text-right">
          <div>
            <p className={cn('font-mono text-base font-bold tabular-nums', mtm === null ? 'text-muted-foreground' : pnlCls(mtm))}>
              {mtm === null ? '—' : inr(mtm)}
            </p>
            <p className="text-[10px] uppercase tracking-wider text-muted-foreground">MTM</p>
          </div>
          <ChevronDown className={cn('h-4 w-4 text-muted-foreground transition-transform', open && 'rotate-180')} />
        </div>
      </button>
      {open && (
        <div className="space-y-2 border-t border-border/30 bg-background/30 p-3">
          <ul className="space-y-1 font-mono text-xs">
            {position.legs.map((l, i) => (
              <li key={l.id} className="flex justify-between gap-2">
                <span className={l.side === 'buy' ? 'text-gain' : 'text-loss'}>{legLabel(l)}</span>
                <span className="tabular-nums text-muted-foreground">
                  {l.entryPrice.toFixed(2)} → {marks ? marks[i].toFixed(2) : '—'}
                </span>
              </li>
            ))}
          </ul>
          {g && (
            <p className="font-mono text-[11px] text-muted-foreground">
              Δ {g.delta.toFixed(1)} · Γ {g.gamma.toFixed(3)} · Θ {g.theta.toFixed(0)}/day · ν {g.vega.toFixed(0)}
            </p>
          )}
          <div className="flex items-center justify-between gap-2 pt-1">
            <span className="text-[11px] text-muted-foreground">
              {position.margin > 0 ? `Margin ${inr(position.margin, 0)}` : 'Premium paid'}
            </span>
            <Button
              variant="outline"
              className="min-h-11 rounded-full"
              disabled={closing || !marketOpen}
              onClick={onClose}
            >
              {closing && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}
              Square off
            </Button>
          </div>
        </div>
      )}
    </article>
  );
}

export default function FnoMobilePositions({ marketOpen }: { marketOpen: boolean }) {
  const account = useFnoAccount();
  const { awardXP, unlockAchievement, trackFeatureUse } = useGamificationContext();
  const [closingId, setClosingId] = useState<string | null>(null);
  const [exitingAll, setExitingAll] = useState(false);
  const [filter, setFilter] = useState<'open' | 'closed'>('open');
  const avail = useUnifiedFnoCash(account.data?.account);

  if (account.isLoading)
    return (
      <p className="flex items-center gap-2 p-4 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading practice account…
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
  const a = account.data.account;
  const realized = a.history.reduce((s, h) => s + h.realized, 0);
  const openPositionsMtmLabel = inr(realized, 0);

  const close = (id: string) => {
    setClosingId(id);
    account.close.mutate(id, {
      onSuccess: r => {
        toast.success('Position squared off');
        if ((r.closed?.realized ?? 0) > 0) {
          awardXP('FNO_PROFIT_SQUARE_OFF').catch(() => {});
          unlockAchievement('fno_profit_squareoff').catch(() => {});
        }
      },
      onError: e => toast.error(e.message),
      onSettled: () => setClosingId(null),
    });
  };
  const csv = () => {
    exportCsv(a.history);
    trackFeatureUse('export_uses').catch(() => {});
  };
  // Sequential close — the account's version CAS rejects parallel writes.
  const closeAll = async () => {
    if (exitingAll || !marketOpen || a.positions.length === 0) return;
    setExitingAll(true);
    const ids = a.positions.map(p => p.id);
    let closed = 0, failed = 0;
    for (const id of ids) {
      try { await account.close.mutateAsync(id); closed += 1; }
      catch { failed += 1; }
    }
    setExitingAll(false);
    if (failed === 0) toast.success(`Exited ${closed} position${closed === 1 ? '' : 's'}`);
    else toast.warning(`Exited ${closed}, ${failed} failed`);
  };

  return (
    <div className="space-y-3 px-3 pt-3">
      {/* Summary card */}
      <div className="glass-card rounded-2xl p-4">
        <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Realized P&L</p>
        <p className={cn('mt-0.5 font-mono text-2xl font-bold tabular-nums', pnlCls(realized))}>
          {realized >= 0 ? '+' : ''}
          {openPositionsMtmLabel}
        </p>
        <div className="mt-3 grid grid-cols-3 gap-2 border-t border-border/30 pt-3">
          <SummaryCell label="Available" value={inr(avail ?? 0, 0)} />
          <SummaryCell label="Locked" value={inr(a.blocked, 0)} />
          <SummaryCell label="Start cash" value={inr(a.initialCash, 0)} />
        </div>
      </div>

      {/* Open/Closed filter */}
      <div className="glass-pill flex rounded-full p-1">
        <button
          type="button"
          onClick={() => setFilter('open')}
          className={cn(
            'min-h-10 flex-1 rounded-full text-xs font-semibold transition-colors',
            filter === 'open' ? 'bg-primary/20 text-primary' : 'text-muted-foreground',
          )}
        >
          Open ({a.positions.length})
        </button>
        <button
          type="button"
          onClick={() => setFilter('closed')}
          className={cn(
            'min-h-10 flex-1 rounded-full text-xs font-semibold transition-colors',
            filter === 'closed' ? 'bg-primary/20 text-primary' : 'text-muted-foreground',
          )}
        >
          Closed ({a.history.length})
        </button>
      </div>

      {filter === 'open' ? (
        <>
          {a.positions.length === 0 ? (
            <div className="rounded-2xl bg-card/40 p-6 text-center text-sm text-muted-foreground">
              No open F&O positions. Tap a premium in the option chain to place a practice order.
            </div>
          ) : (
            <div className="space-y-2">
              {a.positions.map(p => (
                <PositionCard
                  key={p.id}
                  position={p}
                  closing={closingId === p.id || exitingAll}
                  marketOpen={marketOpen}
                  onClose={() => close(p.id)}
                />
              ))}
              {a.positions.length > 1 && (
                <ExitAllSwipe
                  count={a.positions.length}
                  busy={exitingAll}
                  marketOpen={marketOpen}
                  onConfirm={closeAll}
                />
              )}
            </div>
          )}
          {!marketOpen && a.positions.length > 0 && (
            <p className="rounded-xl bg-warning/10 p-3 text-xs text-warning">
              Square-off is available during market hours. Expired positions settle automatically on the
              server at the expiry-day close.
            </p>
          )}
        </>
      ) : (
        <>
          <div className="flex items-center justify-end gap-1">
            {a.history.length > 0 && (
              <Button variant="ghost" size="sm" className="min-h-9" onClick={csv}>
                <Download className="mr-1 h-4 w-4" />
                CSV
              </Button>
            )}
            {a.positions.length === 0 && a.history.length > 0 && (
              <Button
                variant="ghost"
                size="sm"
                className="min-h-9"
                disabled={account.reset.isPending}
                onClick={() =>
                  account.reset.mutate(undefined, {
                    onSuccess: () => toast.success('Practice account reset'),
                    onError: e => toast.error(e.message),
                  })
                }
              >
                <RotateCcw className="mr-1 h-4 w-4" />
                Reset
              </Button>
            )}
          </div>
          {a.history.length === 0 ? (
            <div className="rounded-2xl bg-card/40 p-6 text-center text-sm text-muted-foreground">
              No closed positions yet.
            </div>
          ) : (
            <div className="space-y-2">
              {a.history.slice(0, 30).map(h => (
                <div
                  key={h.id}
                  className="flex items-center justify-between gap-2 rounded-2xl border border-border/40 bg-card/40 p-3 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">
                      {h.strategyName ?? `${h.instrument} ${fmtExpiry(h.expiry)}`}
                      {h.reason !== 'square_off' && (
                        <span className="ml-1 font-normal text-muted-foreground">
                          · {h.reason === 'expiry' ? 'expiry' : h.reason === 'stop_loss' ? 'stop-loss' : 'target'}
                        </span>
                      )}
                    </p>
                    <p className="mt-0.5 truncate font-mono text-[11px] text-muted-foreground">
                      {h.legs.map(legLabel).join(' · ')}
                    </p>
                    <p className="text-[10px] text-muted-foreground">
                      {new Date(h.closedAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}
                    </p>
                  </div>
                  <p className={cn('shrink-0 font-mono font-bold tabular-nums', pnlCls(h.realized))}>
                    {h.realized >= 0 ? '+' : ''}
                    {inr(h.realized)}
                  </p>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function SummaryCell({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className="mt-0.5 truncate font-mono text-xs font-bold tabular-nums">{value}</p>
    </div>
  );
}
