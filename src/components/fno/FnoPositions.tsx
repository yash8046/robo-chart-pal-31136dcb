import { useState } from 'react';
import { ChevronDown, Download, Loader2, RotateCcw, Layers, History } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { findInstrument } from '../../../supabase/functions/_shared/options/instruments';
import { availableCash, positionMtm, priceLeg, type ClosedFnoPosition, type FnoPosition } from '../../../supabase/functions/_shared/options/ledger';
import { netGreeks } from '../../../supabase/functions/_shared/options/strategy';
import { fmtExpiry, inr, marketInputs, useFnoAccount, useFnoQuote } from '@/lib/fno/api';
import { useGamificationContext } from '@/contexts/GamificationContext';

const legLabel = (l: FnoPosition['legs'][number]) => `${l.side === 'buy' ? 'B' : 'S'} ${l.lots}× ${l.kind === 'future' ? 'FUT' : `${l.strike} ${l.optionType}`}`;
const pnlCls = (v: number) => v > 0 ? 'text-gain' : v < 0 ? 'text-loss' : 'text-muted-foreground';

function PositionCard({ position, onClose, closing, marketOpen }: { position: FnoPosition; onClose: () => void; closing: boolean; marketOpen: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const { data } = useFnoQuote(position.instrument);
  const inst = findInstrument(position.instrument);
  const quote = data?.status === 'available' ? data.quote : undefined;
  const market = quote ? marketInputs(quote) : null;
  const marks = market && inst ? position.legs.map(l => priceLeg(l, inst, position.expiry, market)) : null;
  const mtm = marks ? positionMtm(position, marks) : null;
  const g = market ? netGreeks(position.legs, position.lotSize, position.expiry, market) : null;
  return (
    <article className="rounded-lg border border-border/60 bg-card/60 p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0"><h3 className="break-words text-sm font-semibold text-foreground">{position.strategyName ?? position.instrument}</h3><p className="mt-1 text-[11px] text-muted-foreground">{position.instrument} · {fmtExpiry(position.expiry)}</p></div>
        <div className="shrink-0 text-right"><p className={cn('font-mono text-sm font-semibold tabular-nums', mtm === null ? 'text-muted-foreground' : pnlCls(mtm))}>{mtm === null ? '—' : inr(mtm)}</p><p className="mt-1 text-[10px] text-muted-foreground">Unrealized P&L</p></div>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2 text-[11px]">
        {position.legs.map(l => <span key={l.id} className={cn('rounded-md px-2 py-1', l.side === 'buy' ? 'bg-gain/10 text-gain' : 'bg-loss/10 text-loss')}>{l.side === 'buy' ? 'Buy' : 'Sell'} · {l.lots} {l.lots === 1 ? 'lot' : 'lots'} · {l.kind === 'future' ? 'Future' : `${l.strike} ${l.optionType === 'CE' ? 'Call' : 'Put'}`}</span>)}
      </div>
      {expanded && <div className="mt-3 border-t border-border/50 pt-3">
        <div className="mb-2 flex justify-between text-[10px] text-muted-foreground"><span>Contract · Lot size {position.lotSize}</span><span>Entry → Current</span></div>
        <ul className="space-y-2 font-mono text-[11px]">
          {position.legs.map((l, i) => <li key={l.id} className="flex flex-wrap justify-between gap-2"><span className={l.side === 'buy' ? 'text-gain' : 'text-loss'}>{legLabel(l)}</span><span className="tabular-nums text-foreground">{inr(l.entryPrice)} → {marks ? inr(marks[i]) : '—'}</span></li>)}
        </ul>
        {g && <div className="mt-3 grid grid-cols-4 gap-2 border-t border-border/50 pt-3">{[['Delta', g.delta.toFixed(1)], ['Gamma', g.gamma.toFixed(3)], ['Theta/day', g.theta.toFixed(0)], ['Vega', g.vega.toFixed(0)]].map(([label, value]) => <div key={label}><p className="text-[10px] text-muted-foreground">{label}</p><p className="font-mono text-xs tabular-nums text-foreground">{value}</p></div>)}</div>}
      </div>}
      <div className="mt-3 flex items-center justify-between gap-2 border-t border-border/50 pt-2">
        <Button variant="ghost" aria-expanded={expanded} onClick={() => setExpanded(v => !v)} className="min-h-11 gap-1 px-0 text-[11px] text-muted-foreground hover:bg-transparent"><span>{position.margin > 0 ? `Margin ${inr(position.margin, 0)}` : 'Premium paid'}</span><ChevronDown className={cn('transition-transform motion-reduce:transition-none', expanded && 'rotate-180')} /></Button>
        <Button variant="outline" className="min-h-11 shrink-0 rounded-lg text-xs text-foreground" disabled={closing || !marketOpen} onClick={onClose}>{closing && <Loader2 className="animate-spin" />}Square off</Button>
      </div>
    </article>
  );
}

function exportCsv(history: ClosedFnoPosition[]) {
  const rows = [['Closed', 'Instrument', 'Expiry', 'Strategy', 'Legs', 'Charges', 'Realized P&L', 'Reason'], ...history.map(h => [new Date(h.closedAt).toISOString(), h.instrument, h.expiry, h.strategyName ?? '', h.legs.map(legLabel).join(' | '), (h.entryCharges + h.exitCharges).toFixed(2), h.realized.toFixed(2), h.reason])];
  const blob = new Blob([rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n')], { type: 'text/csv' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'fno-practice-history.csv'; a.click(); URL.revokeObjectURL(a.href);
}

export default function FnoPositions({ marketOpen }: { marketOpen: boolean }) {
  const account = useFnoAccount();
  const { awardXP, unlockAchievement, trackFeatureUse } = useGamificationContext();
  const [closingId, setClosingId] = useState<string | null>(null);
  if (account.isLoading) return <p className="flex items-center gap-2 p-4 text-sm text-muted-foreground"><Loader2 className="animate-spin" />Loading practice account…</p>;
  if (account.error) return <div className="p-4 text-sm text-loss">{account.error.message} <Button variant="link" onClick={() => account.refetch()}>Retry</Button></div>;
  if (!account.data) return null;
  const a = account.data.account;
  const realized = a.history.reduce((s, h) => s + h.realized, 0);
  const close = (id: string) => {
    setClosingId(id);
    account.close.mutate(id, {
      onSuccess: r => {
        toast.success('Position squared off');
        if ((r.closed?.realized ?? 0) > 0) { awardXP('FNO_PROFIT_SQUARE_OFF').catch(() => {}); unlockAchievement('fno_profit_squareoff').catch(() => {}); }
      },
      onError: e => toast.error(e.message), onSettled: () => setClosingId(null),
    });
  };
  const csv = () => { exportCsv(a.history); trackFeatureUse('export_uses').catch(() => {}); };
  return (
    <div className="space-y-7">
      <div className="flex items-center justify-between"><h2 className="text-base font-semibold text-foreground">Positions</h2><span className="text-[11px] text-muted-foreground">Virtual money</span></div>
      <div className="grid grid-cols-2 gap-x-5 gap-y-4 border-y border-border/60 py-4 sm:grid-cols-4">
        {[['Available cash', availableCash(a)], ['Margin & locks', a.blocked], ['Realized P&L', realized], ['Starting cash', a.initialCash]].map(([label, v]) => <div key={label as string} className="min-w-0"><p className="text-[10px] text-muted-foreground">{label}</p><p className={cn('mt-1 break-words font-mono text-sm font-semibold tabular-nums text-foreground', label === 'Realized P&L' && pnlCls(v as number))}>{inr(v as number, 0)}</p></div>)}
      </div>
      <section aria-label="Open positions" className="space-y-2">
        <div className="flex items-center gap-2 pb-1"><Layers className="h-4 w-4 text-muted-foreground" /><h2 className="text-[13px] font-semibold text-foreground">Open positions</h2><span className="text-xs tabular-nums text-muted-foreground">{a.positions.length}</span></div>
        {a.positions.length === 0 ? <div className="flex flex-col items-center py-8 text-center"><Layers className="mb-3 h-7 w-7 text-muted-foreground/60" /><p className="text-sm font-medium text-foreground">No open positions</p></div> : <div className="grid gap-3 lg:grid-cols-2">{a.positions.map(p => <PositionCard key={p.id} position={p} closing={closingId === p.id} marketOpen={marketOpen} onClose={() => close(p.id)} />)}</div>}
        {!marketOpen && a.positions.length > 0 && <p className="text-xs text-warning">Square-off is available during market hours. Expired positions settle automatically on the server at the expiry-day close, even with the app closed.</p>}
      </section>
      <section aria-label="History" className="space-y-2">
        <div className="flex items-center justify-between"><div className="flex items-center gap-2"><History className="h-4 w-4 text-muted-foreground" /><h2 className="text-[13px] font-semibold text-foreground">Closed positions</h2></div><div className="flex gap-1">{a.history.length > 0 && <Button variant="ghost" size="icon" title="Export history" aria-label="Export history" className="h-11 w-11" onClick={csv}><Download /></Button>}{a.positions.length === 0 && a.history.length > 0 && <Button variant="ghost" size="icon" title="Reset practice account" aria-label="Reset practice account" className="h-11 w-11" disabled={account.reset.isPending} onClick={() => account.reset.mutate(undefined, { onSuccess: () => toast.success('Practice account reset'), onError: e => toast.error(e.message) })}><RotateCcw /></Button>}</div></div>
        {a.history.length === 0 ? <p className="text-sm text-muted-foreground">No closed positions yet.</p> : a.history.slice(0, 30).map(h => (
          <div key={h.id} className="flex items-start justify-between gap-3 border-b border-border/50 py-3 text-xs">
            <div className="min-w-0"><p className="break-words font-semibold text-foreground">{h.strategyName ?? `${h.instrument} ${fmtExpiry(h.expiry)}`}{h.reason !== 'square_off' && <span className="ml-1 text-muted-foreground">· {h.reason === 'expiry' ? 'settled at expiry' : h.reason === 'stop_loss' ? 'stop-loss hit' : 'target reached'}</span>}</p><p className="mt-1 truncate font-mono text-muted-foreground">{h.legs.map(legLabel).join(' · ')}</p><p className="mt-1 text-[10px] text-muted-foreground">Charges {inr(h.entryCharges + h.exitCharges)} · {new Date(h.closedAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</p></div>
            <p className={cn('shrink-0 font-mono font-semibold tabular-nums', pnlCls(h.realized))}>{inr(h.realized)}</p>
          </div>
        ))}
      </section>
    </div>
  );
}
