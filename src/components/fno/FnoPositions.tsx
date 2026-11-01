import { useState } from 'react';
import { Download, Loader2, RotateCcw } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { findInstrument } from '../../../supabase/functions/_shared/options/instruments';
import { availableCash, positionMtm, priceLeg, type ClosedFnoPosition, type FnoPosition } from '../../../supabase/functions/_shared/options/ledger';
import { netGreeks } from '../../../supabase/functions/_shared/options/strategy';
import { fmtExpiry, inr, marketInputs, useFnoAccount, useFnoQuote } from '@/lib/fno/api';
import { useGamificationContext } from '@/contexts/GamificationContext';
import FnoOpenOrders from './FnoOpenOrders';

const legLabel = (l: FnoPosition['legs'][number]) => `${l.side === 'buy' ? 'B' : 'S'} ${l.lots}× ${l.kind === 'future' ? 'FUT' : `${l.strike} ${l.optionType}`}`;
const pnlCls = (v: number) => v > 0 ? 'text-gain' : v < 0 ? 'text-loss' : 'text-muted-foreground';

function PositionCard({ position, onClose, closing, marketOpen }: { position: FnoPosition; onClose: () => void; closing: boolean; marketOpen: boolean }) {
  const { data } = useFnoQuote(position.instrument);
  const inst = findInstrument(position.instrument)!;
  const quote = data?.status === 'available' ? data.quote : undefined;
  const market = quote ? marketInputs(quote) : null;
  const marks = market ? position.legs.map(l => priceLeg(l, inst, position.expiry, market)) : null;
  const mtm = marks ? positionMtm(position, marks) : null;
  const g = market ? netGreeks(position.legs, position.lotSize, position.expiry, market) : null;
  return (
    <article className="glass-card rounded-2xl p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0"><h3 className="font-semibold">{position.strategyName ?? `${position.instrument} ${fmtExpiry(position.expiry)}`}</h3><p className="text-xs text-muted-foreground">{position.instrument} · {fmtExpiry(position.expiry)} · Lot {position.lotSize}</p></div>
        <div className="text-right"><p className={cn('font-mono text-base font-semibold tabular-nums', mtm === null ? 'text-muted-foreground' : pnlCls(mtm))}>{mtm === null ? '—' : inr(mtm)}</p><p className="text-[10px] text-muted-foreground">MTM</p></div>
      </div>
      <ul className="mt-2 space-y-1 font-mono text-xs">
        {position.legs.map((l, i) => <li key={l.id} className="flex justify-between gap-2"><span className={l.side === 'buy' ? 'text-gain' : 'text-loss'}>{legLabel(l)}</span><span className="tabular-nums text-muted-foreground">{l.entryPrice.toFixed(2)} → {marks ? marks[i].toFixed(2) : '—'}</span></li>)}
      </ul>
      {g && <p className="mt-2 font-mono text-[11px] text-muted-foreground">Δ {g.delta.toFixed(1)} · Γ {g.gamma.toFixed(3)} · Θ {g.theta.toFixed(0)}/day · ν {g.vega.toFixed(0)}</p>}
      <div className="mt-3 flex items-center justify-between gap-2"><span className="text-[11px] text-muted-foreground">{position.margin > 0 ? `Margin ${inr(position.margin, 0)}` : 'Premium paid'}</span><Button variant="outline" className="min-h-11 rounded-full" disabled={closing || !marketOpen} onClick={onClose}>{closing && <Loader2 className="animate-spin" />}Square off</Button></div>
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
    <div className="space-y-4 p-3">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[['Available', availableCash(a)], ['Margin & order locks', a.blocked], ['Realized P&L', realized], ['Starting cash', a.initialCash]].map(([label, v]) => <div key={label as string} className={cn('glass-card rounded-2xl p-3', label === 'Realized P&L' && (v as number) !== 0 && ((v as number) > 0 ? 'border-gain/40' : 'border-loss/40'))}><p className="text-[11px] text-muted-foreground">{label}</p><p className={cn('font-mono font-semibold tabular-nums', label === 'Realized P&L' && pnlCls(v as number))}>{inr(v as number, 0)}</p></div>)}
      </div>
      <FnoOpenOrders orders={account.data.orders ?? []} marketOpen={marketOpen} />
      <section aria-label="Open positions" className="space-y-2">
        <h2 className="text-sm font-semibold">Open positions ({a.positions.length})</h2>
        {a.positions.length === 0 ? <p className="text-sm text-muted-foreground">No open F&O positions. Tap a premium in the option chain to place a practice order.</p> : a.positions.map(p => <PositionCard key={p.id} position={p} closing={closingId === p.id} marketOpen={marketOpen} onClose={() => close(p.id)} />)}
        {!marketOpen && a.positions.length > 0 && <p className="text-xs text-warning">Square-off is available during market hours. Expired positions settle automatically on the server at the expiry-day close, even with the app closed.</p>}
      </section>
      <section aria-label="History" className="space-y-2">
        <div className="flex items-center justify-between"><h2 className="text-sm font-semibold">History</h2><div className="flex gap-1">{a.history.length > 0 && <Button variant="ghost" size="sm" className="min-h-11" onClick={csv}><Download />CSV</Button>}{a.positions.length === 0 && a.history.length > 0 && <Button variant="ghost" size="sm" className="min-h-11" disabled={account.reset.isPending} onClick={() => account.reset.mutate(undefined, { onSuccess: () => toast.success('Practice account reset'), onError: e => toast.error(e.message) })}><RotateCcw />Reset</Button>}</div></div>
        {a.history.length === 0 ? <p className="text-sm text-muted-foreground">No closed positions yet.</p> : a.history.slice(0, 30).map(h => (
          <div key={h.id} className="glass-card flex items-center justify-between gap-2 rounded-2xl p-3 text-xs">
            <div className="min-w-0"><p className="font-semibold">{h.strategyName ?? `${h.instrument} ${fmtExpiry(h.expiry)}`}{h.reason !== 'square_off' && <span className="ml-1 text-muted-foreground">· {h.reason === 'expiry' ? 'settled at expiry' : h.reason === 'stop_loss' ? 'stop-loss hit' : 'target reached'}</span>}</p><p className="truncate font-mono text-muted-foreground">{h.legs.map(legLabel).join(' · ')}</p><p className="text-muted-foreground">Charges {inr(h.entryCharges + h.exitCharges)} · {new Date(h.closedAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</p></div>
            <p className={cn('shrink-0 font-mono font-semibold tabular-nums', pnlCls(h.realized))}>{inr(h.realized)}</p>
          </div>
        ))}
      </section>
    </div>
  );
}
