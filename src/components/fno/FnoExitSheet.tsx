// Leaving a position: how many lots, what it books after charges, one button. The price is the live
// practice price; the server prices the fill again when the order arrives.
import { useEffect, useState } from 'react';
import { Loader2, Minus, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { InstrumentLogo } from '@/components/fno/ContractLogo';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { cn } from '@/lib/utils';
import { fmtExpiry, inr } from '@/lib/fno/api';
import { exitEstimate, legText, lotsText, positionName, type PositionView } from '@/lib/fno/positions';
import { isBracketPosition, type FnoPosition } from '../../../supabase/functions/_shared/options/ledger';

const tone = (v: number) => (v > 0 ? 'text-gain' : v < 0 ? 'text-loss' : 'text-foreground');

export default function FnoExitSheet({ position, view, open, busy, onOpenChange, onExit }: {
  position: FnoPosition | null;
  view: PositionView | null;
  /** The market of this contract is open. */
  open: boolean;
  busy: boolean;
  onOpenChange: (open: boolean) => void;
  onExit: (position: FnoPosition, lots: number | undefined) => void;
}) {
  const single = position?.legs.length === 1 ? position.legs[0] : null;
  const held = single?.lots ?? 0;
  const [lots, setLots] = useState(1);
  useEffect(() => { setLots(Math.max(1, held)); }, [position?.id, held]);

  const partial = !!single && lots < held;
  const estimate = position && view ? exitEstimate(position, view.marks, single ? lots : undefined) : null;
  const choices = held > 1 ? [...new Set([1, Math.floor(held / 2), held])].filter(n => n > 0) : [];

  return (
    <Sheet open={!!position} onOpenChange={next => { if (!busy) onOpenChange(next); }}>
      <SheetContent side="bottom" overlayClassName="z-[205]" className="z-[210] mx-auto max-h-[86dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl border-x border-border/60 px-5 pb-[calc(var(--app-safe-area-inset-bottom)+20px)] pt-6">
        {position && <>
          <SheetHeader className="pr-10 text-left">
            <SheetTitle className="flex items-center gap-2 text-lg leading-tight"><InstrumentLogo symbol={position.instrument} size="xs" /><span>Exit {positionName(position)}</span></SheetTitle>
            <SheetDescription>{single ? `You hold ${lotsText(held)} ${single.side === 'buy' ? 'bought' : 'sold'}` : `All ${position.legs.length} legs close together`} · {fmtExpiry(position.expiry)}</SheetDescription>
          </SheetHeader>

          {held > 1 && (
            <div className="mt-5">
              <div className="flex items-center justify-between gap-3">
                <span className="text-sm text-muted-foreground" id="exit-lots">Lots to exit</span>
                <div className="flex items-center gap-1" role="group" aria-labelledby="exit-lots">
                  <Button variant="outline" size="icon" className="h-11 w-11 rounded-full" aria-label="Fewer lots" disabled={lots <= 1} onClick={() => setLots(n => Math.max(1, n - 1))}><Minus /></Button>
                  <span aria-live="polite" className="w-14 text-center text-lg font-semibold tabular-nums">{lots}</span>
                  <Button variant="outline" size="icon" className="h-11 w-11 rounded-full" aria-label="More lots" disabled={lots >= held} onClick={() => setLots(n => Math.min(held, n + 1))}><Plus /></Button>
                </div>
              </div>
              <div className="mt-3 flex gap-2">
                {choices.map(n => (
                  <Button key={n} variant="outline" aria-pressed={lots === n} onClick={() => setLots(n)} className={cn('min-h-10 flex-1 rounded-full text-[13px]', lots === n && 'border-primary/60 bg-primary/10 text-primary')}>
                    {n === held ? `All ${held}` : lotsText(n)}
                  </Button>
                ))}
              </div>
            </div>
          )}

          <dl className="mt-5 space-y-2.5 text-sm">
            {position.legs.map((leg, i) => (
              <div key={leg.id} className="flex items-baseline justify-between gap-3">
                <dt className="min-w-0 truncate text-muted-foreground">{single ? (view?.estimated ? 'Estimated price' : 'Price now') : legText(leg)}</dt>
                <dd className="shrink-0 tabular-nums">{view ? inr(view.marks[i]) : '—'}</dd>
              </div>
            ))}
            {single && <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Your average</dt><dd className="tabular-nums">{inr(single.entryPrice)}</dd></div>}
            {single && <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Quantity</dt><dd className="tabular-nums">{lots * position.lotSize}</dd></div>}
            <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Charges to exit</dt><dd className="tabular-nums">{estimate ? inr(estimate.charges) : '—'}</dd></div>
          </dl>
          <div className="mt-4 flex items-baseline justify-between gap-3 border-t border-border/60 pt-4">
            <span className="text-sm">Result after all charges</span>
            <span className={cn('text-xl font-semibold tabular-nums', estimate && tone(estimate.result))}>{estimate ? `${estimate.result > 0 ? '+' : ''}${inr(estimate.result)}` : '—'}</span>
          </div>

          {isBracketPosition(position) && <p className="mt-3 text-xs text-muted-foreground">{partial ? 'The stop-loss and target stay active for the rest.' : 'The stop-loss and target are cancelled with it.'}</p>}
          {!open && <p className="mt-3 text-xs text-warning">This market is closed. You can exit when it opens, or place an after-market order from the chart.</p>}

          <Button
            variant="outline"
            className={cn('mt-5 min-h-12 w-full rounded-full text-base font-semibold', single?.side === 'sell' ? 'replay-buy' : 'replay-sell')}
            disabled={busy || !open}
            onClick={() => onExit(position, partial ? lots : undefined)}
          >
            {busy && <Loader2 className="animate-spin" />}
            {single ? `${single.side === 'buy' ? 'Sell' : 'Buy'} ${lotsText(lots)} to exit` : 'Exit all legs'}
          </Button>
        </>}
      </SheetContent>
    </Sheet>
  );
}
