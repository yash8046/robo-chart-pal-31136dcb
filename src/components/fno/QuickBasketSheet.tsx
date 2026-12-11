// Quick Basket sheet — ZeroStake-style multi-leg order composer.
//
// Opens from a floating basket button (count badge) on F&O routes. Lets the
// user review every staged leg, bump lots globally or per-leg, tweak order
// type + validity, see the SPAN-estimated total (via fno-span-margin), and
// swipe to execute — all legs open sequentially through `account.open`.

import { useMemo, useRef, useState } from 'react';
import { ChevronRight, Loader2, Minus, Plus, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { fmtExpiry, inr, useFnoAccount } from '@/lib/fno/api';
import { useFnoBasket, type BasketLeg } from '@/lib/fno/basket';
import { useSpanMargin, zerodhaExchange, zerodhaScrip, type SpanLeg } from '@/lib/fno/spanMargin';
import { findInstrument, instrumentForExpiry } from '../../../supabase/functions/_shared/options/instruments';
import { availableCash } from '../../../supabase/functions/_shared/options/ledger';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export default function QuickBasketSheet({ open, onOpenChange }: Props) {
  const { legs, removeLeg, clear, setLotsAll, updateLeg } = useFnoBasket();
  const account = useFnoAccount();
  const [sending, setSending] = useState(false);

  const avail = account.data ? availableCash(account.data.account) : null;

  // Build SpanLeg[] for the whole basket so Zerodha applies spread benefits.
  const spanLegs = useMemo<SpanLeg[] | null>(() => {
    if (!legs.length) return null;
    const out: SpanLeg[] = [];
    for (const l of legs) {
      const inst = findInstrument(l.symbol);
      if (!inst) return null;
      const perExpiry = instrumentForExpiry(inst, l.expiry);
      const kind = inst.kind as 'index' | 'stock' | 'commodity' | 'currency';
      out.push({
        exchange: zerodhaExchange(l.symbol, kind),
        product: l.kind === 'future' ? 'FUT' : 'OPT',
        scrip: zerodhaScrip(l.symbol, l.expiry),
        option_type: l.kind === 'option' ? l.optionType : undefined,
        strike_price: l.kind === 'option' ? l.strike : undefined,
        qty: l.lots * perExpiry.lotSize,
        trade: l.side,
        symbol: l.symbol,
        expiry: l.expiry,
      });
    }
    return out;
  }, [legs]);

  const span = useSpanMargin(spanLegs);
  const estRequired = span.data?.total.total ?? 0;
  const remaining = avail != null ? avail - estRequired : null;
  const insufficient = remaining != null && remaining < 0;

  // Submit legs one at a time — each groups into its own position (ZS parity).
  // Open as spread combos later; today the ledger validates 1 leg per open
  // call and the user wants each leg to show independently in positions.
  const execute = async () => {
    if (!legs.length || sending || insufficient) return;
    setSending(true);
    try {
      for (const l of legs) {
        // Use the account mutation's imperative mutateAsync so errors surface.
        await account.open.mutateAsync({
          symbol: l.symbol,
          expiry: l.expiry,
          legs: [{ kind: l.kind, optionType: l.optionType, strike: l.strike, side: l.side, lots: l.lots }],
        });
      }
      toast.success(`${legs.length} leg${legs.length > 1 ? 's' : ''} executed`);
      clear();
      onOpenChange(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Basket execution failed');
    } finally {
      setSending(false);
    }
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="flex max-h-[92dvh] flex-col rounded-t-3xl p-0">
        <SheetHeader className="shrink-0 border-b border-border/40 px-4 py-3">
          <div className="flex items-center justify-between">
            <SheetTitle className="flex items-baseline gap-2 text-left text-lg">
              Quick Basket
              {legs.length > 0 && (
                <span className="rounded-full bg-muted/60 px-2 py-0.5 text-xs font-semibold text-muted-foreground">
                  {legs.length}
                </span>
              )}
            </SheetTitle>
            <div className="flex items-center gap-1">
              <Button
                variant="ghost"
                size="icon"
                className="h-9 w-9 text-loss hover:bg-loss/10"
                disabled={!legs.length || sending}
                onClick={clear}
                aria-label="Clear basket"
              >
                <Trash2 className="h-4 w-4" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="h-9 w-9"
                onClick={() => onOpenChange(false)}
                aria-label="Close basket"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </SheetHeader>

        {legs.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center text-sm text-muted-foreground">
            <div className="rounded-full bg-muted/40 p-4">
              <Plus className="h-6 w-6" />
            </div>
            <p>Your basket is empty.</p>
            <p className="text-xs">Tap <span className="font-bold text-gain">B</span> or <span className="font-bold text-loss">S</span> on any option in the chain to add it here.</p>
          </div>
        ) : (
          <>
            <div className="flex-1 space-y-3 overflow-y-auto px-4 py-3">
              {/* Global lots control */}
              <GlobalLotsCard current={legs[0]?.lots ?? 1} onChange={setLotsAll} />

              {/* Per-leg cards */}
              {legs.map((leg) => (
                <LegCard
                  key={leg.id}
                  leg={leg}
                  onRemove={() => removeLeg(leg.id)}
                  onLots={(lots) => updateLeg(leg.id, { lots: Math.max(1, Math.min(50, lots)) })}
                  onValidity={(validity) => updateLeg(leg.id, { validity })}
                  onOrderType={(orderType) => updateLeg(leg.id, { orderType })}
                />
              ))}

              {/* Funds equation (ZS parity) */}
              <div className="rounded-xl bg-card/40 p-3 text-xs">
                <div className="flex items-baseline justify-between">
                  <span className="text-muted-foreground">Final required:</span>
                  <span className="font-mono font-semibold tabular-nums">
                    {span.isFetching ? '…' : inr(estRequired, 0)}
                    <span className="ml-1 text-[10px] font-normal text-muted-foreground">(Est.)</span>
                  </span>
                </div>
                {avail != null && (
                  <div className="mt-1 flex items-baseline justify-between text-[11px] text-muted-foreground tabular-nums">
                    <span>Funds:</span>
                    <span>
                      <span className="text-gain">{inr(avail, 0)}</span>
                      <span className="mx-1">−</span>
                      <span className="text-loss">{inr(estRequired, 0)}</span>
                      <span className="mx-1">=</span>
                      <span className={cn('font-semibold', insufficient ? 'text-loss' : 'text-gain')}>
                        {inr(remaining ?? 0, 0)}
                      </span>
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* Swipe-to-execute */}
            <div className="shrink-0 border-t border-border/40 bg-background/95 p-4">
              <SwipeToExecute
                sending={sending}
                disabled={insufficient || sending}
                label={insufficient ? 'INSUFFICIENT FUNDS' : sending ? 'EXECUTING…' : 'SWIPE TO EXECUTE'}
                onExecute={execute}
              />
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}

function GlobalLotsCard({ current, onChange }: { current: number; onChange: (n: number) => void }) {
  return (
    <div className="flex items-center justify-between rounded-xl bg-card/60 p-3">
      <div>
        <p className="text-sm font-semibold">Number of Lots</p>
        <p className="text-[11px] text-muted-foreground">Applies to all selected legs.</p>
      </div>
      <LotsStepper value={current} onChange={onChange} />
    </div>
  );
}

function LegCard({
  leg,
  onRemove,
  onLots,
  onValidity,
  onOrderType,
}: {
  leg: BasketLeg;
  onRemove: () => void;
  onLots: (n: number) => void;
  onValidity: (v: BasketLeg['validity']) => void;
  onOrderType: (t: BasketLeg['orderType']) => void;
}) {
  const label = leg.kind === 'future'
    ? `${leg.symbol} ${fmtExpiry(leg.expiry)} FUT`
    : `${leg.symbol} ${fmtExpiry(leg.expiry)} ${leg.strike} ${leg.optionType}`;
  return (
    <div className="space-y-2 rounded-xl border border-border/40 bg-card/40 p-3">
      <div className="flex items-start gap-3">
        <div
          className={cn(
            'grid h-10 w-10 shrink-0 place-items-center rounded-full font-bold',
            leg.side === 'buy' ? 'bg-gain/15 text-gain' : 'bg-loss/15 text-loss',
          )}
        >
          {leg.side === 'buy' ? 'B' : 'S'}
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">{label}</p>
          <p className="mt-0.5 text-[11px] text-muted-foreground tabular-nums">
            {leg.lots} Lot{leg.lots > 1 ? 's' : ''} · {inr(leg.snapPrice, 2)}
          </p>
        </div>
        <Button variant="ghost" size="icon" className="h-8 w-8 text-loss hover:bg-loss/10" onClick={onRemove} aria-label="Remove leg">
          <Trash2 className="h-4 w-4" />
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Chip
          label={leg.validity === 'DAY' ? 'DAY' : leg.validity === 'IOC' ? 'IOC' : 'Till Expiry'}
          onClick={() => onValidity(leg.validity === 'EXPIRY' ? 'DAY' : leg.validity === 'DAY' ? 'IOC' : 'EXPIRY')}
        />
        <Chip
          label={leg.orderType === 'market' ? 'Market' : 'Limit'}
          onClick={() => onOrderType(leg.orderType === 'market' ? 'limit' : 'market')}
        />
        <div className="ml-auto">
          <LotsStepper value={leg.lots} onChange={onLots} compact />
        </div>
      </div>
    </div>
  );
}

function Chip({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="rounded-full border border-border/60 bg-background/60 px-3 py-1 text-[11px] font-medium text-muted-foreground active:scale-95"
    >
      {label}
    </button>
  );
}

function LotsStepper({ value, onChange, compact }: { value: number; onChange: (n: number) => void; compact?: boolean }) {
  return (
    <div className={cn('flex items-center rounded-full bg-background/80', compact ? 'h-8' : 'h-10')}>
      <button
        type="button"
        aria-label="Decrease lots"
        onClick={() => onChange(value - 1)}
        className={cn('grid place-items-center text-muted-foreground active:bg-muted/40', compact ? 'h-8 w-8' : 'h-10 w-10')}
      >
        <Minus className="h-3.5 w-3.5" />
      </button>
      <span className={cn('min-w-[2.5rem] text-center font-mono text-sm font-semibold tabular-nums', compact && 'text-xs')}>
        {value} {compact ? '' : 'Lot'}
      </span>
      <button
        type="button"
        aria-label="Increase lots"
        onClick={() => onChange(value + 1)}
        className={cn('grid place-items-center text-muted-foreground active:bg-muted/40', compact ? 'h-8 w-8' : 'h-10 w-10')}
      >
        <Plus className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

function SwipeToExecute({
  onExecute,
  disabled,
  sending,
  label,
}: {
  onExecute: () => void;
  disabled: boolean;
  sending: boolean;
  label: string;
}) {
  const track = useRef<HTMLDivElement>(null);
  const [x, setX] = useState(0);
  const startX = useRef(0);
  const maxX = useRef(0);

  const begin = (clientX: number) => {
    if (disabled) return;
    const rect = track.current?.getBoundingClientRect();
    if (!rect) return;
    maxX.current = rect.width - 56; // thumb width
    startX.current = clientX;
  };
  const move = (clientX: number) => {
    if (disabled || !maxX.current) return;
    const dx = Math.max(0, Math.min(maxX.current, clientX - startX.current));
    setX(dx);
  };
  const end = () => {
    if (disabled || !maxX.current) return;
    // Fire when the thumb has crossed ~88 % of the track.
    if (x > maxX.current * 0.88) {
      setX(maxX.current);
      onExecute();
      // Snap back after a moment so the user sees it moved.
      setTimeout(() => setX(0), 300);
    } else {
      setX(0);
    }
  };

  return (
    <div
      ref={track}
      role="button"
      aria-disabled={disabled}
      aria-label={label}
      className={cn(
        'relative h-14 w-full select-none overflow-hidden rounded-2xl border border-gain/40',
        disabled ? 'bg-muted/20 opacity-70' : 'bg-gradient-to-r from-gain/20 to-gain/10 shadow-inner',
      )}
      onPointerDown={(e) => { (e.target as HTMLElement).setPointerCapture(e.pointerId); begin(e.clientX); }}
      onPointerMove={(e) => move(e.clientX)}
      onPointerUp={end}
      onPointerCancel={() => setX(0)}
    >
      <div
        className={cn(
          'pointer-events-none absolute inset-0 grid place-items-center text-sm font-bold tracking-wider',
          disabled ? 'text-muted-foreground' : 'text-gain',
        )}
      >
        {label}
      </div>
      <div
        className="absolute top-1 left-1 grid h-12 w-12 place-items-center rounded-xl bg-gain text-white shadow-lg transition-transform"
        style={{ transform: `translateX(${x}px)` }}
      >
        {sending ? <Loader2 className="h-5 w-5 animate-spin" /> : <ChevronRight className="h-5 w-5" />}
      </div>
    </div>
  );
}
