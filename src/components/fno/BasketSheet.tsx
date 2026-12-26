// One basket: its orders, what they need, and one swipe that sends them. The quick basket of the option
// chain and the saved baskets both open here.
import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeftRight, Check, ChevronRight, Loader2, Minus, Pencil, Plus, Search, ShoppingBasket, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import BasketSearch from '@/components/fno/BasketSearch';
import { InstrumentLogo } from '@/components/fno/ContractLogo';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { haptics } from '@/lib/haptics';
import { cn } from '@/lib/utils';
import { displayStockSymbol } from '@/lib/displaySymbols';
import { fmtExpiry, inr, marketInputs, useFnoAccount, useFnoQuotes } from '@/lib/fno/api';
import { basketRequired, flipLeg, isStockLeg, legExpired, legPrice, legUnits, needsMargin, type BasketItem, type BasketLeg } from '@/lib/fno/basket';
import { useContractPrices } from '@/lib/fno/contractPrices';
import { sessionOpenFor } from '@/lib/fno/session';
import { amoMarketLimit } from '@/lib/fno/terminalFormat';
import { useSpanMargin, zerodhaExchange, zerodhaScrip, type SpanLeg } from '@/lib/fno/spanMargin';
import { findInstrument } from '../../../supabase/functions/_shared/options/instruments';
import { MAX_LOTS } from '../../../supabase/functions/_shared/options/ledger';
import { isStockSessionOpen } from '../../../supabase/functions/_shared/tradingCalendar';
import { useUnifiedFnoCash } from '@/hooks/useUnifiedFnoCash';
import { useLiveStockPrices } from '@/hooks/useLivePrice';
import { useTradingStore } from '@/stores/tradingStore';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  legs: BasketItem[];
  maxLegs: number;
  onLegs: (legs: BasketItem[]) => void;
  /** A saved basket keeps its legs after sending; the quick basket gives each one up as it is placed. */
  keep?: boolean;
  onRename?: () => void;
  emptyHint?: string;
}

const isOpen = (l: BasketItem) => (isStockLeg(l) ? isStockSessionOpen(Date.now(), 'IN') : sessionOpenFor(l.symbol));
const legName = (l: BasketItem) => (isStockLeg(l) ? displayStockSymbol(l.symbol) : l.kind === 'future' ? `${l.symbol} ${fmtExpiry(l.expiry)} Fut` : `${l.symbol} ${fmtExpiry(l.expiry)} ${l.strike} ${l.optionType === 'CE' ? 'Call' : 'Put'}`);

/** The legs with the newest price. The saved price only fills the time until that arrives. */
function useLivePrices(legs: BasketItem[], active: boolean): BasketItem[] {
  const contracts = active ? legs.filter((l): l is BasketLeg => !isStockLeg(l) && !legExpired(l)) : [];
  const priceOf = useContractPrices(contracts.map(l => ({ instrument: l.symbol, expiry: l.expiry, kind: l.kind, strike: l.strike, optionType: l.optionType })));
  const shares = useLiveStockPrices((active ? legs.filter(isStockLeg) : []).map(l => ({ key: l.symbol.toUpperCase(), meta: { yahooSymbol: l.yahooSymbol, region: 'IN' as const, symbolIsYahoo: true } })));
  return legs.map(l => {
    const now = isStockLeg(l) ? shares[l.symbol.toUpperCase()]?.price : priceOf({ instrument: l.symbol, expiry: l.expiry, kind: l.kind, strike: l.strike, optionType: l.optionType })?.ltp;
    return now && now > 0 ? { ...l, snapPrice: now } : l;
  });
}

export default function BasketSheet({ open, onOpenChange, title, legs: saved, maxLegs, onLegs, keep, onRename, emptyHint }: Props) {
  const account = useFnoAccount();
  const executeTrade = useTradingStore(s => s.executeTrade);
  const [sending, setSending] = useState(false);
  const [searching, setSearching] = useState(false);
  const [clearing, setClearing] = useState(false);
  // Sent since the sheet was opened. Swiping again after an error must not place these twice.
  const [placed, setPlaced] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => { if (open) setPlaced(new Set()); }, [open]);

  const legs = useLivePrices(saved, open);
  const contracts = legs.filter((l): l is BasketLeg => !isStockLeg(l));
  const avail = useUnifiedFnoCash(account.data?.account ?? null);
  const quotes = useFnoQuotes(open ? contracts.map(l => l.symbol) : []);

  // Bought options only cost their premium, so margin is asked for the other legs alone.
  const marginKey = JSON.stringify(contracts.filter(needsMargin).map(l => [l.id, l.symbol, l.expiry, l.kind, l.optionType, l.strike, l.side, l.lots]));
  const marginLegs = useMemo(() => contracts.filter(needsMargin), [marginKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const spanLegs = useMemo<SpanLeg[] | null>(() => {
    const out = marginLegs.flatMap((l): SpanLeg[] => {
      const kind = findInstrument(l.symbol)?.kind;
      const qty = legUnits(l);
      if (!kind || qty === null) return [];
      return [{
        exchange: zerodhaExchange(l.symbol, kind), product: l.kind === 'future' ? 'FUT' : 'OPT', scrip: zerodhaScrip(l.symbol, l.expiry),
        option_type: l.kind === 'option' ? l.optionType : undefined, strike_price: l.kind === 'option' ? l.strike : undefined,
        qty, trade: l.side, symbol: l.symbol, expiry: l.expiry,
      }];
    });
    return out.length && out.length === marginLegs.length ? out : null;
  }, [marginLegs]);
  const span = useSpanMargin(open ? spanLegs : null);
  const margins = new Map(marginLegs.map((l, i) => [l.id, span.data?.per_leg[i]?.total ?? 0]));
  const marketOf = (symbol: string) => { const quote = quotes.get(symbol); return quote ? marketInputs(quote) : null; };
  const needed = (l: BasketItem) => basketRequired([l], margins, marketOf, account.data?.account);

  const waiting = legs.filter(l => !placed.has(l.id));
  const required = basketRequired(waiting, margins, marketOf, account.data?.account);
  const remaining = avail != null && required != null ? avail - required : null;
  const short = remaining != null && remaining < 0;
  const expired = legs.filter(l => legExpired(l));
  const priceMissing = legs.some(l => !isStockLeg(l) && l.orderType === 'limit' && !((l.limitPrice ?? 0) > 0));
  const afterHours = waiting.some(l => !isOpen(l));

  const patch = (id: string, change: Partial<BasketLeg> | { quantity: number }) => onLegs(saved.map(l => (l.id === id ? { ...l, ...change } as BasketItem : l)));
  const remove = (id: string) => onLegs(saved.filter(l => l.id !== id));

  /** One leg through the same server-priced paths the order tickets use. */
  const place = async (l: BasketItem) => {
    if (isStockLeg(l)) {
      if (!await executeTrade(l.symbol, l.side, l.snapPrice, l.quantity, l.yahooSymbol)) throw new Error(l.side === 'buy' ? `Not enough cash for ${legName(l)}.` : `You do not hold ${l.quantity} ${legName(l)}.`);
      return;
    }
    const base = { symbol: l.symbol, expiry: l.expiry };
    const leg = { kind: l.kind, optionType: l.optionType, strike: l.strike, side: l.side, lots: l.lots };
    const marketOpen = sessionOpenFor(l.symbol);
    if (l.orderType === 'limit') { await account.placeLimit.mutateAsync({ ...base, leg, limitPrice: l.limitPrice!, timeInForce: marketOpen ? l.validity : 'DAY', amo: !marketOpen }); return; }
    if (marketOpen) { await account.open.mutateAsync({ ...base, legs: [leg] }); return; }
    if (!(l.snapPrice > 0)) throw new Error(`There is no price for ${legName(l)} yet. Try again in a moment.`);
    await account.placeLimit.mutateAsync({ ...base, leg, limitPrice: amoMarketLimit(l.side, l.kind, l.snapPrice, findInstrument(l.symbol)?.tickSize ?? 0.05), timeInForce: 'DAY', amo: true });
  };

  const execute = async () => {
    if (!waiting.length || sending || short || priceMissing || expired.length) return;
    setSending(true);
    const done = new Set(placed);
    let left = saved;
    try {
      for (const l of waiting) {
        await place(l);
        done.add(l.id);
        if (keep) setPlaced(new Set(done));
        else { left = left.filter(x => x.id !== l.id); onLegs(left); }
      }
      haptics.success();
      toast.success(`${waiting.length} order${waiting.length > 1 ? 's' : ''} ${afterHours ? 'queued for the next session' : 'sent'}`);
      onOpenChange(false);
    } catch (e) {
      const sent = done.size - placed.size;
      const why = e instanceof Error ? e.message : 'The order could not be placed.';
      haptics.error();
      toast.error(sent ? `${sent} of ${waiting.length} orders placed. ${why}` : why);
    } finally { setSending(false); }
  };

  const action = 'grid h-10 w-10 shrink-0 place-items-center rounded-full border border-border/50 bg-card/70 active:scale-95 disabled:opacity-40';
  const label = expired.length ? 'Remove expired contracts first' : short ? 'Not enough funds' : priceMissing ? 'Enter a limit price' : sending ? 'Placing orders…' : afterHours ? 'Swipe to queue orders' : 'Swipe to place orders';
  return (
    <>
      <Sheet open={open} onOpenChange={next => { if (!sending) onOpenChange(next); }}>
        <SheetContent side="bottom" className="z-[210] mx-auto flex max-h-[92dvh] max-w-lg flex-col gap-0 rounded-t-3xl border-x border-border/50 p-0">
          <SheetHeader className="shrink-0 space-y-0 px-4 pb-3 pt-4 text-left">
            <div className="flex items-center gap-2 pr-11">
              <SheetTitle className="min-w-0 truncate text-lg">{title}</SheetTitle>
              <span className="mr-auto shrink-0 rounded-full bg-muted/60 px-2 py-0.5 text-[11px] font-medium tabular-nums text-muted-foreground">{legs.length}/{maxLegs}</span>
              <button type="button" aria-label="Add legs" disabled={sending} onClick={() => setSearching(true)} className={cn(action, 'text-primary')}><Search className="h-4 w-4" /></button>
              {onRename && <button type="button" aria-label={`Rename ${title}`} disabled={sending} onClick={onRename} className={action}><Pencil className="h-4 w-4" /></button>}
              {legs.length > 0 && <button type="button" aria-label="Remove all legs" disabled={sending} onClick={() => setClearing(true)} className={cn(action, 'text-loss')}><Trash2 className="h-4 w-4" /></button>}
            </div>
            <SheetDescription className="sr-only">Orders in this basket. Swipe to send them together.</SheetDescription>
          </SheetHeader>

          {legs.length === 0 ? (
            <div className="flex flex-col items-center gap-3 px-8 pb-[calc(var(--app-safe-area-inset-bottom)+32px)] pt-6 text-center">
              <span className="grid h-14 w-14 place-items-center rounded-full bg-primary/10 text-primary"><ShoppingBasket className="h-6 w-6" /></span>
              <p className="text-sm font-semibold">No orders yet</p>
              <p className="text-[12px] leading-relaxed text-muted-foreground">{emptyHint ?? 'Add shares, futures or options and send them together.'}</p>
              <Button className="mt-2 min-h-11 rounded-full px-6" onClick={() => setSearching(true)}><Search className="h-4 w-4" />Find contracts</Button>
            </div>
          ) : (
            <>
              <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-4 pb-3">
                {contracts.length > 1 && (
                  <div className="flex items-center justify-between gap-3 rounded-2xl border border-border/40 bg-card/70 px-3.5 py-2.5">
                    <div><p className="text-[13px] font-semibold">Lots for all</p><p className="text-[11px] text-muted-foreground">Sets every futures and options leg.</p></div>
                    <Stepper label="lots for all legs" value={contracts[0].lots} max={MAX_LOTS} unit="lot" onChange={lots => onLegs(saved.map(l => (isStockLeg(l) ? l : { ...l, lots })))} />
                  </div>
                )}
                {legs.map(l => (
                  <LegCard key={l.id} leg={l} done={placed.has(l.id)} expired={legExpired(l)} needed={needed(l)} estimating={span.isFetching}
                    onRemove={() => remove(l.id)} onPatch={change => patch(l.id, change)}
                    onFlip={() => { const next = flipLeg(saved, l.id); if (next) onLegs(next); else toast.error('The other side of this contract is in the basket already.'); }} />
                ))}
              </div>

              <div className="shrink-0 space-y-3 border-t border-border/40 bg-background px-4 pb-[calc(var(--app-safe-area-inset-bottom)+16px)] pt-3">
                {expired.length > 0 && <div className="flex items-center justify-between gap-3 text-[12px] text-warning"><span>{expired.length === 1 ? 'One contract has' : `${expired.length} contracts have`} expired.</span><Button variant="outline" size="sm" className="min-h-9 rounded-full" onClick={() => onLegs(saved.filter(l => !legExpired(l)))}>Remove</Button></div>}
                <dl className="space-y-1 text-[12px] tabular-nums">
                  <div className="flex justify-between"><dt className="text-muted-foreground">Needed, about</dt><dd className="text-[13px] font-semibold">{required != null ? inr(required, 0) : span.isFetching ? '…' : '—'}</dd></div>
                  <div className="flex justify-between"><dt className="text-muted-foreground">Left of {avail == null ? '—' : inr(avail, 0)}</dt><dd className={cn('font-medium', short ? 'text-loss' : 'text-gain')}>{remaining == null ? '—' : inr(remaining, 0)}</dd></div>
                </dl>
                {afterHours && !expired.length && <p className="text-[11px] leading-snug text-muted-foreground">The market is closed. These orders wait and are placed when it opens.</p>}
                <SwipeToExecute sending={sending} disabled={short || sending || priceMissing || expired.length > 0 || !waiting.length} label={label} onExecute={execute} />
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>
      <BasketSearch open={open && searching} onClose={() => setSearching(false)} legs={saved} maxLegs={maxLegs} onLegs={onLegs} />
      <ConfirmDialog open={clearing} tone="danger" icon={<Trash2 className="h-6 w-6" />} title="Remove all legs?" description={`This empties “${title}”. No order is sent.`} confirmLabel="Remove" onClose={() => setClearing(false)} onConfirm={() => { onLegs([]); setClearing(false); }} />
    </>
  );
}

function LegCard({ leg, done, expired, needed, estimating, onRemove, onPatch, onFlip }: {
  leg: BasketItem; done: boolean; expired: boolean; needed: number | null; estimating: boolean;
  onRemove: () => void; onPatch: (change: Partial<BasketLeg> | { quantity: number }) => void; onFlip: () => void;
}) {
  const buy = leg.side === 'buy', tone = buy ? 'text-gain' : 'text-loss';
  const stock = isStockLeg(leg);
  const price = legPrice(leg);
  return (
    <article aria-label={`${buy ? 'Buy' : 'Sell'} ${legName(leg)}`} className={cn('rounded-2xl border bg-card/70 p-3', buy ? 'border-gain/25' : 'border-loss/25', done && 'opacity-60')}>
      <div className="flex items-start gap-3">
        <div className="flex shrink-0 flex-col gap-1">
          <span className={cn('grid h-9 w-12 place-items-center rounded-xl text-[15px] font-semibold', buy ? 'bg-gain/15' : 'bg-loss/15', tone)}>{buy ? 'B' : 'S'}</span>
          <button type="button" disabled={done} onClick={onFlip} aria-label={`Change to ${buy ? 'sell' : 'buy'}`} className={cn('grid h-9 w-12 place-items-center rounded-xl border active:scale-95', buy ? 'border-gain/25' : 'border-loss/25', tone)}><ArrowLeftRight className="h-4 w-4" /></button>
        </div>
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2 text-[14px] font-semibold"><InstrumentLogo symbol={leg.symbol} size="xs" /><span className="truncate">{legName(leg)}</span></p>
          <p className="mt-0.5 truncate text-[12px] tabular-nums text-muted-foreground">
            {stock ? leg.name : `${legUnits(leg) ?? '—'} units`} · {leg.snapPrice > 0 ? inr(leg.snapPrice) : 'Loading price…'}
          </p>
          <p className="mt-1.5 text-[12px] tabular-nums">
            {done ? <span className="inline-flex items-center gap-1 font-medium text-gain"><Check className="h-3.5 w-3.5" />Placed</span>
              : expired ? <span className="font-medium text-warning">Expired</span>
              : <><span className="text-muted-foreground">{!stock && needsMargin(leg) ? 'Margin, about ' : 'Costs about '}</span><span className="font-medium">{needed != null ? inr(needed, 0) : estimating && price > 0 ? '…' : '—'}</span></>}
          </p>
        </div>
        <button type="button" onClick={onRemove} aria-label={`Remove ${legName(leg)}`} className="-mr-1 -mt-1 grid h-10 w-10 shrink-0 place-items-center rounded-full text-loss active:scale-95"><Trash2 className="h-4 w-4" /></button>
      </div>
      {!done && !expired && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {stock ? <span className="text-[12px] text-muted-foreground">Delivery · market price</span> : (
            <>
              <div role="group" aria-label="Order type" className="flex rounded-full bg-muted/50 p-0.5">
                {(['market', 'limit'] as const).map(type => (
                  <button key={type} type="button" aria-pressed={leg.orderType === type} onClick={() => onPatch({ orderType: type, ...(type === 'limit' && !leg.limitPrice && leg.snapPrice > 0 ? { limitPrice: leg.snapPrice } : {}) })}
                    className={cn('min-h-9 rounded-full px-3 text-[12px] font-medium', leg.orderType === type ? 'bg-primary/15 text-primary' : 'text-muted-foreground')}>{type === 'market' ? 'Market' : 'Limit'}</button>
                ))}
              </div>
              {leg.orderType === 'limit' && <LimitInput value={leg.limitPrice} onChange={limitPrice => onPatch({ limitPrice })} />}
              {leg.orderType === 'limit' && <button type="button" onClick={() => onPatch({ validity: leg.validity === 'DAY' ? 'IOC' : 'DAY' })} aria-label={`${leg.validity === 'DAY' ? 'Waits until the close' : 'Now or cancel'}, change`} className="min-h-9 rounded-full border border-border/60 px-3 text-[12px] font-medium">{leg.validity === 'DAY' ? 'Until close' : 'Now or cancel'}</button>}
            </>
          )}
          <div className="ml-auto">
            {stock ? <Stepper label="shares" value={leg.quantity} max={100_000} unit="" onChange={quantity => onPatch({ quantity })} /> : <Stepper label="lots" value={leg.lots} max={MAX_LOTS} unit="lot" onChange={lots => onPatch({ lots })} />}
          </div>
        </div>
      )}
    </article>
  );
}

function Stepper({ value, max, unit, label, onChange }: { value: number; max: number; unit: string; label: string; onChange: (n: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const set = (n: number) => onChange(Math.max(1, Math.min(max, Math.round(n))));
  const commit = () => { const n = Number(draft); if (draft && Number.isFinite(n) && n > 0) set(n); setDraft(null); };
  return (
    <div className="flex h-10 items-center rounded-full border border-border/50 bg-background/70">
      <button type="button" aria-label={`Fewer ${label}`} disabled={value <= 1} onClick={() => set(value - 1)} className="grid h-10 w-10 place-items-center text-muted-foreground disabled:opacity-40"><Minus className="h-4 w-4" /></button>
      <input inputMode="numeric" aria-label={`Number of ${label}`} value={draft ?? String(value)} onFocus={e => { setDraft(String(value)); const el = e.currentTarget; requestAnimationFrame(() => el.select()); }}
        onChange={e => setDraft(e.target.value.replace(/\D/g, '').slice(0, String(max).length))} onBlur={commit} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }}
        className={cn('bg-transparent text-center text-[13px] font-semibold tabular-nums outline-none', unit ? 'w-7' : 'w-14')} />
      {unit && <span className="text-[12px] text-muted-foreground">{value === 1 ? unit : `${unit}s`}</span>}
      <button type="button" aria-label={`More ${label}`} disabled={value >= max} onClick={() => set(value + 1)} className="grid h-10 w-10 place-items-center text-muted-foreground disabled:opacity-40"><Plus className="h-4 w-4" /></button>
    </div>
  );
}

function LimitInput({ value, onChange }: { value: number | undefined; onChange: (price: number | undefined) => void }) {
  const [text, setText] = useState(value ? String(value) : '');
  return (
    <label className="flex min-h-9 items-center gap-1 rounded-full border border-border/60 bg-background/60 px-3 text-xs">
      ₹
      <input
        value={text}
        inputMode="decimal"
        aria-label="Limit price"
        className="w-16 bg-transparent font-mono tabular-nums outline-none"
        onChange={e => {
          const next = e.target.value.replace(/[^0-9.]/g, '');
          setText(next);
          const price = Number(next);
          onChange(next && Number.isFinite(price) && price > 0 ? price : undefined);
        }}
      />
    </label>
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
      tabIndex={0}
      aria-disabled={disabled}
      aria-label={label}
      onKeyDown={(e) => { if (e.key === 'Enter' && !disabled) { e.preventDefault(); onExecute(); } }}
      className={cn(
        'relative h-14 w-full touch-none select-none overflow-hidden rounded-2xl border border-gain/40',
        disabled ? 'bg-muted/20 opacity-70' : 'bg-gradient-to-r from-gain/20 to-gain/10 shadow-inner',
      )}
      onPointerDown={(e) => { (e.target as HTMLElement).setPointerCapture(e.pointerId); begin(e.clientX); }}
      onPointerMove={(e) => move(e.clientX)}
      onPointerUp={end}
      onPointerCancel={() => setX(0)}
    >
      <div
        className={cn(
          'pointer-events-none absolute inset-0 grid place-items-center text-sm font-semibold',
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
