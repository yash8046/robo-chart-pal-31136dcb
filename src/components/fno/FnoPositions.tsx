// Open and closed F&O practice positions, for phone and desktop. Every position is marked and closed
// by the hours of its own exchange, because MCX trades until late evening and NSE until 15:45.
import { useMemo, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ChevronDown, Download, Loader2, RotateCcw } from 'lucide-react';
import { toast } from 'sonner';
import AnimatedNumber from '@/components/AnimatedNumber';
import { ContractLogo, InstrumentLogo } from '@/components/fno/ContractLogo';
import FnoLoadFailed from '@/components/fno/FnoLoadFailed';
import { Button } from '@/components/ui/button';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { Segmented } from '@/components/ui/segmented';
import { Skeleton } from '@/components/ui/skeleton';
import { useGamificationContext } from '@/contexts/GamificationContext';
import { useUnifiedFnoCash } from '@/hooks/useUnifiedFnoCash';
import { haptics } from '@/lib/haptics';
import { cn } from '@/lib/utils';
import { fmtExpiry, inr, marketInputs, useFnoAccount, useFnoQuotes, type FnoQuote } from '@/lib/fno/api';
import { usePricedQuotes } from '@/lib/fno/contractPrices';
import { contractText, legText, lotsText, positionName, viewPosition, type PositionView } from '@/lib/fno/positions';
import { sessionOpenFor } from '@/lib/fno/session';
import { unmatchedPairs, type ClosedFnoPosition, type FnoPosition } from '../../../supabase/functions/_shared/options/ledger';
import { netGreeks } from '../../../supabase/functions/_shared/options/strategy';
import { ExitAllSwipe } from './ExitAllSwipe';
import FnoExitSheet from './FnoExitSheet';

const tone = (v: number | null) => (v === null || v === 0 ? 'text-foreground' : v > 0 ? 'text-gain' : 'text-loss');
const signed = (v: number, digits = 2) => `${v > 0 ? '+' : ''}${inr(v, digits)}`;
const REASON: Record<ClosedFnoPosition['reason'], string> = { square_off: '', expiry: 'Settled at expiry', stop_loss: 'Stop-loss', target: 'Target' };
const dayOf = (ms: number) => new Date(ms).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric' });

function exportCsv(history: ClosedFnoPosition[]) {
  const rows = [['Closed', 'Instrument', 'Expiry', 'Strategy', 'Legs', 'Charges', 'Realized P&L', 'Reason'], ...history.map(h => [new Date(h.closedAt).toISOString(), h.instrument, h.expiry, h.strategyName ?? '', h.legs.map(legText).join(' | '), (h.entryCharges + h.exitCharges).toFixed(2), h.realized.toFixed(2), h.reason])];
  const blob = new Blob([rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n')], { type: 'text/csv' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'fno-practice-history.csv';
  a.click();
  URL.revokeObjectURL(a.href);
}

function PositionRow({ position, view, quote, onExit, busy }: { position: FnoPosition; view: PositionView | null; quote: FnoQuote | undefined; onExit: () => void; busy: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const still = useReducedMotion();
  const single = position.legs.length === 1 ? position.legs[0] : null;
  const greeks = expanded && quote ? netGreeks(position.legs, position.lotSize, position.expiry, marketInputs(quote)) : null;
  return (
    <article className="rounded-2xl border border-border/60 bg-card">
      <button type="button" aria-expanded={expanded} onClick={() => setExpanded(v => !v)} className="flex w-full items-start justify-between gap-3 rounded-2xl px-4 pb-2 pt-3.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring">
        {single ? <ContractLogo symbol={position.instrument} type={single.kind === 'future' ? 'FUT' : single.optionType ?? 'CE'} /> : <InstrumentLogo symbol={position.instrument} />}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] font-semibold">{positionName(position)}</span>
          <span className="mt-0.5 block truncate text-xs text-muted-foreground">
            {single ? <><span className={single.side === 'buy' ? 'text-gain' : 'text-loss'}>{single.side === 'buy' ? 'Bought' : 'Sold'}</span> {lotsText(single.lots)} · {fmtExpiry(position.expiry)}</> : <>{position.legs.length} legs · {position.instrument} · {fmtExpiry(position.expiry)}</>}
          </span>
        </span>
        <span className="shrink-0 text-right tabular-nums">
          <span className={cn('block text-[15px] font-semibold', tone(view?.pnl ?? null))}>{view ? signed(view.pnl) : '—'}</span>
          <span className="mt-0.5 block text-xs text-muted-foreground">{view?.pct != null ? `${view.pct > 0 ? '+' : ''}${view.pct.toFixed(1)}%` : ' '}</span>
        </span>
      </button>
      <div className="flex items-center justify-between gap-3 px-4 pb-3">
        <button type="button" tabIndex={-1} aria-hidden onClick={() => setExpanded(v => !v)} className="flex min-h-9 min-w-0 items-center gap-1 text-xs tabular-nums text-muted-foreground">
          <span className="truncate">{single ? <>Avg {inr(single.entryPrice)} · {view?.estimated ? 'Estimate' : 'Now'} {view ? inr(view.marks[0]) : '—'}</> : position.legs.map(l => contractText(l)).join(', ')}</span>
          <ChevronDown className={cn('h-3.5 w-3.5 shrink-0 transition-transform motion-reduce:transition-none', expanded && 'rotate-180')} />
        </button>
        <Button variant="outline" className="min-h-9 shrink-0 rounded-full px-5 text-[13px]" disabled={busy} onClick={onExit} aria-label={`Exit ${positionName(position)}`}>{busy && <Loader2 className="animate-spin" />}Exit</Button>
      </div>
      <AnimatePresence initial={false}>
        {expanded && (
          <motion.div key="more" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: still ? 0 : 0.2, ease: [0.32, 0.72, 0, 1] }} className="overflow-hidden">
            <dl className="mx-4 space-y-2 border-t border-border/60 py-3 text-xs tabular-nums">
              {!single && position.legs.map((l, i) => (
                <div key={l.id} className="flex justify-between gap-3"><dt className={cn('truncate', l.side === 'buy' ? 'text-gain' : 'text-loss')}>{legText(l)}</dt><dd className="shrink-0">{inr(l.entryPrice)} → {view ? inr(view.marks[i]) : '—'}</dd></div>
              ))}
              <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Quantity</dt><dd>{position.legs.reduce((n, l) => n + l.lots, 0) * position.lotSize} ({position.lotSize} a lot)</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Margin blocked</dt><dd>{position.margin > 0 ? inr(position.margin, 0) : 'None, premium is paid'}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Entry charges</dt><dd>{inr(position.entryCharges)}</dd></div>
              {greeks && <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Delta · Theta a day · Vega</dt><dd>{greeks.delta.toFixed(1)} · {greeks.theta.toFixed(0)} · {greeks.vega.toFixed(0)}</dd></div>}
            </dl>
          </motion.div>
        )}
      </AnimatePresence>
    </article>
  );
}

export default function FnoPositions() {
  const account = useFnoAccount();
  const { awardXP, unlockAchievement, trackFeatureUse } = useGamificationContext();
  const [tab, setTab] = useState<'open' | 'closed'>('open');
  const [exitId, setExitId] = useState<string | null>(null);
  const [exitingAll, setExitingAll] = useState(false);
  const [ask, setAsk] = useState<'exit-all' | 'reset' | null>(null);
  const a = account.data?.account;
  const avail = useUnifiedFnoCash(a);
  const quotes = usePricedQuotes(
    useFnoQuotes(a?.positions.map(p => p.instrument) ?? []),
    a?.positions.flatMap(p => p.legs.map(l => ({ kind: l.kind, strike: l.strike, optionType: l.optionType, instrument: p.instrument, expiry: p.expiry }))) ?? [],
  );

  const days = useMemo(() => {
    const groups: { day: string; total: number; items: ClosedFnoPosition[] }[] = [];
    for (const h of (a?.history ?? []).slice(0, 50)) {
      const day = dayOf(h.closedAt);
      const last = groups[groups.length - 1];
      if (last?.day === day) { last.items.push(h); last.total += h.realized; } else groups.push({ day, total: h.realized, items: [h] });
    }
    return groups;
  }, [a?.history]);

  if (!a) {
    if (account.error) return <FnoLoadFailed what="positions" error={account.error} onRetry={() => account.refetch()} />;
    return <div className="space-y-3" role="status" aria-label="Loading positions"><Skeleton className="h-28 rounded-2xl" /><Skeleton className="h-11 rounded-full" /><Skeleton className="h-24 rounded-2xl" /><Skeleton className="h-24 rounded-2xl" /></div>;
  }

  const views = new Map(a.positions.map(p => [p.id, viewPosition(p, quotes.get(p.instrument))]));
  const priced = a.positions.filter(p => views.get(p.id));
  const openPnl = a.positions.length && priced.length === a.positions.length ? priced.reduce((sum, p) => sum + views.get(p.id)!.pnl, 0) : null;
  const booked = a.history.reduce((sum, h) => sum + h.realized, 0);
  const isOpen = (p: FnoPosition) => sessionOpenFor(p.instrument) && quotes.get(p.instrument)?.marketOpen !== false;
  const exitable = a.positions.filter(isOpen);
  const pairs = unmatchedPairs(a);
  const exiting = a.positions.find(p => p.id === exitId) ?? null;

  const rewardProfit = (realized: number) => {
    if (realized <= 0) return;
    awardXP('FNO_PROFIT_SQUARE_OFF').catch(() => {});
    unlockAchievement('fno_profit_squareoff').catch(() => {});
  };
  const exit = (p: FnoPosition, lots: number | undefined) => account.close.mutate({ positionId: p.id, lots }, {
    onSuccess: r => {
      const realized = r.closed?.realized;
      haptics.success();
      toast.success(`Exited ${lots ? `${lotsText(lots)} of ` : ''}${positionName(p)}`, realized === undefined ? undefined : { description: `Booked ${signed(realized)} after charges.` });
      rewardProfit(realized ?? 0);
      setExitId(null);
    },
    onError: e => { haptics.error(); toast.error(e.message); },
  });
  // One after the other: each close needs the account version the previous one produced.
  const exitAll = async () => {
    if (exitingAll || !exitable.length) return;
    setExitingAll(true);
    let closed = 0, failed = 0, realized = 0;
    for (const p of exitable) {
      try { realized += (await account.close.mutateAsync({ positionId: p.id })).closed?.realized ?? 0; closed += 1; } catch { failed += 1; }
    }
    setExitingAll(false);
    if (closed) { haptics.success(); rewardProfit(realized); }
    if (failed) toast.warning(`Exited ${closed}. ${failed} could not be closed, try again.`);
    else toast.success(`Exited ${closed} position${closed === 1 ? '' : 's'}`, { description: `Booked ${signed(realized)} after charges.` });
  };
  const match = () => account.matchPairs.mutate(undefined, {
    onSuccess: r => { haptics.success(); toast.success(r.matched ? 'Positions matched' : 'Nothing left to match', r.matched ? { description: 'The profit is booked and the margin is free again.' } : undefined); },
    onError: e => toast.error(e.message),
  });

  return (
    <div className="space-y-4">
      <section aria-label="Summary" className="rounded-2xl border border-border/60 bg-card p-4">
        <p className="text-xs text-muted-foreground">{a.positions.length ? 'Open profit and loss' : 'Booked profit and loss'}</p>
        <p className={cn('mt-1 text-[28px] font-semibold leading-none tracking-tight tabular-nums', tone(a.positions.length ? openPnl : booked))}>
          {a.positions.length ? (openPnl === null ? '—' : <AnimatedNumber value={openPnl} format={v => signed(v)} />) : signed(booked)}
        </p>
        <dl className="mt-4 grid grid-cols-3 gap-3 text-[13px] tabular-nums">
          <div className="min-w-0"><dt className="text-[11px] text-muted-foreground">Available</dt><dd className="mt-0.5 truncate font-medium">{avail === null ? '—' : inr(avail, 0)}</dd></div>
          <div className="min-w-0"><dt className="text-[11px] text-muted-foreground">Blocked</dt><dd className="mt-0.5 truncate font-medium">{inr(a.blocked, 0)}</dd></div>
          {a.positions.length > 0
            ? <div className="min-w-0"><dt className="text-[11px] text-muted-foreground">Booked</dt><dd className={cn('mt-0.5 truncate font-medium', tone(booked))}>{signed(booked, 0)}</dd></div>
            : <div className="min-w-0"><dt className="text-[11px] text-muted-foreground">Started with</dt><dd className="mt-0.5 truncate font-medium">{inr(a.initialCash, 0)}</dd></div>}
        </dl>
      </section>

      {pairs.length > 0 && (
        <section aria-label="Unmatched positions" className="flex items-center justify-between gap-3 rounded-2xl bg-warning/10 px-4 py-3">
          <p className="text-[13px] leading-snug">You hold {positionName(pairs[0].long)} both bought and sold{pairs.length > 1 ? `, and ${pairs.length - 1} more` : ''}. Match them to book the result and free the margin.</p>
          <Button variant="outline" className="min-h-10 shrink-0 rounded-full" disabled={account.matchPairs.isPending} onClick={match}>{account.matchPairs.isPending && <Loader2 className="animate-spin" />}Match</Button>
        </section>
      )}

      <Segmented label="Positions" value={tab} onChange={setTab} options={[{ key: 'open', label: 'Open', count: a.positions.length }, { key: 'closed', label: 'Closed', count: a.history.length }]} />

      {tab === 'open' ? (
        <section aria-label="Open positions" className="space-y-3">
          {!a.positions.length && <Empty title="No open positions" text="Buy or sell a contract from the option chain and it shows up here." />}
          <div className="grid gap-3 lg:grid-cols-2">
            <AnimatePresence initial={false}>
              {a.positions.map(p => (
                <motion.div key={p.id} layout="position" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, scale: 0.97 }} transition={{ duration: 0.2 }}>
                  <PositionRow position={p} view={views.get(p.id) ?? null} quote={quotes.get(p.instrument)} busy={exitingAll} onExit={() => setExitId(p.id)} />
                </motion.div>
              ))}
            </AnimatePresence>
          </div>
          {exitable.length > 1 && <ExitAllSwipe count={exitable.length} busy={exitingAll} onConfirm={() => { void exitAll(); }} onAsk={() => setAsk('exit-all')} />}
          {a.positions.length > exitable.length && <p className="text-xs text-muted-foreground">{exitable.length ? 'Positions in a closed market stay open.' : 'The market is closed.'} Contracts that expire are settled automatically.</p>}
        </section>
      ) : (
        <section aria-label="Closed positions" className="space-y-5">
          {!days.length && <Empty title="No closed positions" text="Trades you exit are listed here with their result after charges." />}
          {days.map(g => (
            <div key={g.day}>
              <div className="flex items-baseline justify-between px-1 pb-1.5 text-xs tabular-nums"><h3 className="text-muted-foreground">{g.day}</h3><span className={tone(g.total)}>{signed(g.total)}</span></div>
              <ul className="divide-y divide-border/60 rounded-2xl border border-border/60 bg-card">
                {g.items.map(h => (
                  <li key={h.id} className="flex items-start justify-between gap-3 px-4 py-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{positionName(h)}</p>
                      <p className="mt-0.5 text-xs tabular-nums text-muted-foreground">
                        {h.legs.length === 1 ? `${lotsText(h.legs[0].lots)} · ${inr(h.legs[0].entryPrice)} → ${inr(h.exitPrices[0])}` : h.legs.map(contractText).join(', ')}{REASON[h.reason] && ` · ${REASON[h.reason]}`}
                      </p>
                    </div>
                    <span className={cn('shrink-0 text-sm font-medium tabular-nums', tone(h.realized))}>{signed(h.realized)}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          {a.history.length > 0 && (
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" className="min-h-10 rounded-full text-[13px]" onClick={() => { exportCsv(a.history); trackFeatureUse('export_uses').catch(() => {}); }}><Download />Download list</Button>
              {!a.positions.length && <Button variant="ghost" className="min-h-10 rounded-full text-[13px] text-muted-foreground" onClick={() => setAsk('reset')}><RotateCcw />Start again</Button>}
            </div>
          )}
        </section>
      )}

      <FnoExitSheet position={exiting} view={exiting ? views.get(exiting.id) ?? null : null} open={!!exiting && isOpen(exiting)} busy={account.close.isPending} onOpenChange={next => { if (!next) setExitId(null); }} onExit={exit} />
      <ConfirmDialog
        open={ask === 'exit-all'} onClose={() => setAsk(null)} tone="danger" title={`Exit ${exitable.length} positions?`} description="Each one closes at its live practice price." confirmLabel="Exit all"
        onConfirm={() => { setAsk(null); void exitAll(); }}
      />
      <ConfirmDialog
        open={ask === 'reset'} onClose={() => setAsk(null)} tone="danger" title="Start again?" description="Your F&O practice account goes back to its starting cash and this list is cleared." confirmLabel="Start again" loading={account.reset.isPending}
        onConfirm={() => account.reset.mutate(undefined, { onSuccess: () => { setAsk(null); setTab('open'); toast.success('Practice account reset'); }, onError: e => toast.error(e.message) })}
      />
    </div>
  );
}

function Empty({ title, text }: { title: string; text: string }) {
  return <div className="flex flex-col items-center px-6 py-10 text-center"><p className="text-sm font-medium">{title}</p><p className="mt-1 max-w-xs text-[13px] leading-snug text-muted-foreground">{text}</p></div>;
}
