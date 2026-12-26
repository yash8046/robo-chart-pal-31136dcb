// Order sheet for one contract. An account has one net side per contract, so an order first closes
// what is held on the other side. The sheet shows the charges; the split is worked out by the server.
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Loader2, Minus, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { InstrumentLogo } from '@/components/fno/ContractLogo';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Segmented } from '@/components/ui/segmented';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';
import { haptics } from '@/lib/haptics';
import { findInstrument, instrumentForExpiry } from '../../../supabase/functions/_shared/options/instruments';
import { closableLots, createFnoAccount, legCharges, MAX_LOTS, openingLegs, priceLeg, requiredMargin, sameContract } from '../../../supabase/functions/_shared/options/ledger';
import { useUnifiedFnoCash } from '@/hooks/useUnifiedFnoCash';
import { orderLock, roundToTick, validateBracketLevels, type TimeInForce } from '../../../supabase/functions/_shared/options/orders';
import type { LegSpec, Side } from '../../../supabase/functions/_shared/options/strategy';
import { fmtExpiry, inr, marketInputs, useFnoAccount, useGttOrders, type FnoQuote, type GttLegInput } from '@/lib/fno/api';
import { useFnoSettings } from '@/lib/fno/config';
import { notifyFnoEvents, notifyFnoPlaced } from '@/lib/fno/notify';
import { isEstimate, usePricedQuote } from '@/lib/fno/contractPrices';
import { contractText, executionText, lotsText, rupees } from '@/lib/fno/positions';
import { useGamificationContext } from '@/contexts/GamificationContext';

export interface FnoTicket { kind: 'option' | 'future'; optionType?: 'CE' | 'PE'; strike?: number; expiry: string; side: Side; /** Order type to start with. */ type?: OrderType }
type OrderType = 'market' | 'limit' | 'bracket' | 'gtt';
type GttDir = 'above' | 'below';

interface Props { ticket: FnoTicket | null; quote: FnoQuote | undefined; onClose: () => void }

const NONE = createFnoAccount(0);
const fix = (n: number, tick = 0.05) => Number.isFinite(n) ? roundToTick(n, tick) : 0;
const positive = (v: string) => (Number(v) > 0 ? Number(v) : 0);

export default function FnoTradeSheet({ ticket, quote: underlying, onClose }: Props) {
  const quote = usePricedQuote(ticket ? underlying : undefined, ticket ? [ticket] : []);
  const account = useFnoAccount();
  const { tradingKill, marginPct } = useFnoSettings();
  const { awardXP, unlockAchievement } = useGamificationContext();
  const [side, setSide] = useState<Side>('buy');
  const [lots, setLots] = useState(1);
  const [lotsDraft, setLotsDraft] = useState<string | null>(null);
  const [type, setType] = useState<OrderType>('market');
  const [tif, setTif] = useState<TimeInForce>('DAY');
  const [limit, setLimit] = useState('');
  const [sl, setSl] = useState('');
  const [target, setTarget] = useState('');
  const [amo, setAmo] = useState(false);
  const [gttDir, setGttDir] = useState<GttDir>('above');
  const [gttTrigger, setGttTrigger] = useState('');
  const [gttLimit, setGttLimit] = useState('');
  const [gttOrderType, setGttOrderType] = useState<'limit' | 'market'>('limit');
  const [oco, setOco] = useState(false);
  const [ocoTrigger, setOcoTrigger] = useState('');
  const [ocoLimit, setOcoLimit] = useState('');
  const gtt = useGttOrders(!!ticket);
  useEffect(() => { if (ticket) { setSide(ticket.side); setLots(1); setLotsDraft(null); setType(ticket.type ?? 'market'); setTif('DAY'); setLimit(''); setSl(''); setTarget(''); setAmo(false); setGttDir('above'); setGttTrigger(''); setGttLimit(''); setGttOrderType('limit'); setOco(false); setOcoTrigger(''); setOcoLimit(''); } }, [ticket]);
  // Hide the floating nav and bot while the ticket is open (shared sheet-open contract).
  useEffect(() => {
    if (!ticket) return;
    document.body.classList.add('sheet-open');
    return () => { document.body.classList.remove('sheet-open'); };
  }, [ticket]);
  const baseInst = quote ? findInstrument(quote.symbol) : undefined;
  const inst = baseInst && ticket ? instrumentForExpiry(baseInst, ticket.expiry) : baseInst;
  const book = account.data?.account ?? NONE;

  const preview = useMemo(() => {
    if (!ticket || !quote || !inst) return null;
    const market = marketInputs(quote);
    const leg: LegSpec = { kind: ticket.kind, optionType: ticket.optionType, strike: ticket.strike, side, lots };
    const price = priceLeg(leg, inst, ticket.expiry, market);
    const ref = { instrument: inst.symbol, expiry: ticket.expiry, lotSize: inst.lotSize };
    const opening = openingLegs(book, ref, [leg]);
    const openLots = opening[0]?.lots ?? 0;
    // Net holding of this contract, as the positions screen shows it.
    const held = book.positions.filter(p => p.instrument === ref.instrument && p.expiry === ref.expiry)
      .flatMap(p => p.legs).filter(l => sameContract(l, leg)).reduce((sum, l) => sum + (l.side === 'buy' ? l.lots : -l.lots), 0);
    return {
      leg, price, estimated: isEstimate(quote, leg, ticket.expiry), market, held, openLots, closing: Math.min(lots, closableLots(book, ref, leg)),
      units: lots * inst.lotSize, openValue: price * openLots * inst.lotSize,
      margin: openLots ? requiredMargin([{ ...opening[0], entryPrice: price }], inst.lotSize, ticket.expiry, market, marginPct) : 0,
      charges: legCharges(ticket.kind, side, price, lots * inst.lotSize),
    };
  }, [ticket, quote, inst, side, lots, marginPct, book]);

  // Default levels when switching type: limit 5% better, bracket SL −20% / target +40% (inverted for sells).
  useEffect(() => {
    if (!preview) return;
    const p = preview.price, buy = side === 'buy', t = inst?.tickSize ?? 0.05;
    if (type === 'limit' && !limit) setLimit(String(fix(buy ? p * 0.95 : p * 1.05, t)));
    if (type === 'bracket') { if (!sl) setSl(String(fix(buy ? p * 0.8 : p * 1.2, t))); if (!target) setTarget(String(fix(buy ? p * 1.4 : p * 0.6, t))); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [type, side, !!preview]);

  const tick = (ticket?.kind === 'future' ? quote?.futureTick : quote?.optionTick) ?? inst?.tickSize ?? 0.05;
  const level = (v: string) => (positive(v) ? roundToTick(positive(v), tick) : 0);
  const limitNum = level(limit), slNum = level(sl), targetNum = level(target);
  const lock = preview && inst && ticket && type === 'limit' && limitNum > 0 ? orderLock(book, account.data?.orders ?? [], preview.leg, limitNum, inst, ticket.expiry, preview.market, marginPct) : null;
  const bracketError = preview && type === 'bracket' ? (preview.closing ? 'You hold the other side of this contract. Exit it first, then place a bracket order.' : validateBracketLevels(side, preview.price, slNum, targetNum)) : null;

  const avail = useUnifiedFnoCash(account.data?.account ?? null);
  const name = ticket && underlying ? `${underlying.symbol} ${contractText({ kind: ticket.kind, optionType: ticket.optionType, strike: ticket.strike, side, lots })}` : '';
  const marketOpen = !!quote?.marketOpen;
  const pending = account.open.isPending || account.placeLimit.isPending || account.placeBracket.isPending || gtt.create.isPending;
  const gttTriggerNum = positive(gttTrigger), gttLimitNum = positive(gttLimit), ocoTriggerNum = positive(ocoTrigger), ocoLimitNum = positive(ocoLimit);
  const above = gttDir === 'above' ? gttTriggerNum : ocoTriggerNum, below = gttDir === 'above' ? ocoTriggerNum : gttTriggerNum;
  const ocoError = oco && above > 0 && below > 0 && above <= below ? 'The upper trigger must be higher than the lower one.' : null;
  const gttValid = gttTriggerNum > 0 && (gttOrderType === 'market' || gttLimitNum > 0) && (!oco || (ocoTriggerNum > 0 && (gttOrderType === 'market' || ocoLimitNum > 0) && !ocoError));
  const canSubmit = !!preview && !tradingKill && !pending && (type === 'gtt' ? gttValid : type === 'limit' ? limitNum > 0 && (amo || tif === 'DAY' || marketOpen) : marketOpen) && !bracketError;

  const firstTrade = () => { awardXP('FNO_TRADE').catch(() => {}); unlockAchievement('fno_first_trade').catch(() => {}); };
  const fail = (e: unknown) => { haptics.error(); toast.error(e instanceof Error ? e.message : 'Order failed'); };

  const submit = () => {
    if (!ticket || !quote || !preview || pending) return;
    const base = { symbol: quote.symbol, expiry: ticket.expiry };
    if (type === 'gtt') {
      const legBase = { instrument: quote.symbol, expiry: ticket.expiry, kind: ticket.kind, optionType: ticket.optionType, strike: ticket.strike, side, lots };
      const leg: GttLegInput = { ...legBase, triggerPrice: gttTriggerNum, triggerDir: gttDir, orderType: gttOrderType, ...(gttOrderType === 'limit' ? { limitPrice: gttLimitNum } : {}) };
      const ocoLeg: GttLegInput | undefined = oco ? { ...legBase, triggerPrice: ocoTriggerNum, triggerDir: gttDir === 'above' ? 'below' : 'above', orderType: gttOrderType, ...(gttOrderType === 'limit' ? { limitPrice: ocoLimitNum } : {}) } : undefined;
      // OCO convention: the "above" leg is the target, the "below" leg the stop.
      const ordered = ocoLeg ? (leg.triggerDir === 'above' ? { leg, oco: ocoLeg } : { leg: ocoLeg, oco: leg }) : { leg };
      gtt.create.mutate(ordered, { onSuccess: () => { haptics.success(); onClose(); }, onError: () => haptics.error() });
      return;
    }
    if (type === 'market') {
      account.open.mutate({ ...base, legs: [preview.leg] }, {
        onSuccess: r => {
          const text = executionText(side, lots, name, r.execution);
          haptics.success();
          toast.success(text.title, { description: text.description });
          firstTrade(); onClose();
        },
        onError: fail,
      });
    } else if (type === 'limit') {
      account.placeLimit.mutate({ ...base, leg: preview.leg, limitPrice: limitNum, timeInForce: amo ? 'DAY' : tif, amo }, {
        onSuccess: r => {
          haptics.success();
          if (amo) { toast.success('After-market order saved', { description: 'It is placed when the market opens next.' }); onClose(); return; }
          if (!r.events?.length) notifyFnoPlaced(name, 'limit', limitNum);
          notifyFnoEvents(r.events, []);
          if (r.events?.some(e => e.type === 'filled')) firstTrade();
          onClose();
        },
        onError: fail,
      });
    } else {
      account.placeBracket.mutate({ ...base, leg: preview.leg, stopLoss: slNum, target: targetNum }, {
        onSuccess: r => { haptics.success(); notifyFnoPlaced(name, 'bracket', r.events?.[0]?.price); firstTrade(); onClose(); },
        onError: fail,
      });
    }
  };

  const commitLots = () => {
    const n = Math.round(Number(lotsDraft));
    if (Number.isFinite(n) && n > 0) setLots(Math.min(MAX_LOTS, n));
    setLotsDraft(null);
  };
  const priceLabel = ticket?.kind === 'future' ? 'price' : 'premium';
  const buysOption = ticket?.kind === 'option' && side === 'buy';
  const needed = !preview ? 0 : type === 'limit' ? lock?.lock ?? 0 : preview.openLots ? preview.margin + preview.charges : 0;
  const short = type !== 'gtt' && avail !== null && preview && preview.openLots > 0 && needed > avail;

  return (
    <Sheet open={!!ticket} onOpenChange={open => { if (!open && !pending) onClose(); }}>
      <SheetContent side="bottom" overlayClassName="z-[195]" className="z-[200] mx-auto flex max-h-[90dvh] w-full max-w-lg flex-col gap-0 rounded-t-3xl border-x border-border/60 p-0">
        <SheetHeader className="shrink-0 px-5 pb-4 pr-14 pt-5 text-left">
          <SheetTitle className="flex items-center gap-2 text-lg leading-tight">{underlying && <InstrumentLogo symbol={underlying.symbol} size="xs" />}<span className="truncate">{name}</span></SheetTitle>
          <SheetDescription className="tabular-nums">
            {ticket ? fmtExpiry(ticket.expiry) : ''} · {preview ? <>{preview.estimated && 'about '}<span className="font-medium text-foreground">{inr(preview.price)}</span></> : 'Loading price…'}
            {preview && preview.held !== 0 && <> · You hold <span className={preview.held > 0 ? 'text-gain' : 'text-loss'}>{lotsText(Math.abs(preview.held))} {preview.held > 0 ? 'bought' : 'sold'}</span></>}
          </SheetDescription>
        </SheetHeader>

        {preview && inst && <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-5 pb-4">
          <div className="grid grid-cols-2 gap-2" role="group" aria-label="Order side">
            {(['buy', 'sell'] as const).map(s => <Button key={s} variant="outline" aria-pressed={side === s} onClick={() => setSide(s)} className={cn('min-h-11 rounded-full text-[15px]', side === s ? (s === 'buy' ? 'replay-buy' : 'replay-sell') : 'text-muted-foreground')}>{s === 'buy' ? 'Buy' : 'Sell'}</Button>)}
          </div>

          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0"><p className="text-sm">Lots</p><p className="text-xs tabular-nums text-muted-foreground">{preview.units} quantity, {inst.lotSize} a lot</p></div>
            <div className="flex items-center gap-1">
              <Button variant="outline" size="icon" className="h-11 w-11 rounded-full" aria-label="Fewer lots" disabled={lots <= 1} onClick={() => setLots(l => Math.max(1, l - 1))}><Minus /></Button>
              <input
                inputMode="numeric" aria-label="Number of lots" value={lotsDraft ?? String(lots)}
                onFocus={e => { setLotsDraft(String(lots)); const el = e.currentTarget; requestAnimationFrame(() => el.select()); }}
                onChange={e => setLotsDraft(e.target.value.replace(/\D/g, '').slice(0, 2))}
                onBlur={commitLots} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }}
                className="h-11 w-14 rounded-xl bg-transparent text-center text-lg font-semibold tabular-nums outline-none focus:bg-muted/60"
              />
              <Button variant="outline" size="icon" className="h-11 w-11 rounded-full" aria-label="More lots" disabled={lots >= MAX_LOTS} onClick={() => setLots(l => Math.min(MAX_LOTS, l + 1))}><Plus /></Button>
            </div>
          </div>

          <Segmented label="Order type" value={type} onChange={setType} options={[{ key: 'market', label: 'Market' }, { key: 'limit', label: 'Limit' }, { key: 'bracket', label: 'Bracket' }, { key: 'gtt', label: 'GTT' }]} />

          {type === 'limit' && <div className="space-y-3">
            <Field label={`Limit ${priceLabel}`} value={limit} onChange={setLimit} />
            {!amo && <Segmented compact label="How long the order waits" value={tif} onChange={setTif} options={[{ key: 'DAY', label: 'Until close' }, { key: 'IOC', label: 'Now or cancel' }]} />}
            {!marketOpen && <Toggle label="After-market order" hint="Placed at the next open. You can change or cancel it until then." checked={amo} onChange={setAmo} />}
            <p className="text-xs text-muted-foreground">{side === 'buy' ? `Fills at ${limitNum ? rupees(limitNum) : '—'} or lower.` : `Fills at ${limitNum ? rupees(limitNum) : '—'} or higher.`}{!marketOpen && !amo && tif === 'DAY' && ' The market is closed, so it waits for the next session.'}</p>
          </div>}

          {type === 'bracket' && <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Stop-loss" value={sl} onChange={setSl} />
              <Field label="Target" value={target} onChange={setTarget} />
            </div>
            <p className={cn('text-xs', bracketError ? 'text-warning' : 'text-muted-foreground')}>{bracketError ?? 'Enters now. Whichever level is reached first closes the position and cancels the other.'}</p>
          </div>}

          {type === 'gtt' && <div className="space-y-3">
            <Segmented compact label="Trigger direction" value={gttDir} onChange={setGttDir} options={[{ key: 'above', label: 'Rises to' }, { key: 'below', label: 'Falls to' }]} />
            <div className="grid grid-cols-2 gap-3">
              <Field label={`Trigger ${priceLabel}`} value={gttTrigger} onChange={setGttTrigger} />
              {gttOrderType === 'limit' && <Field label="Limit" value={gttLimit} onChange={setGttLimit} />}
            </div>
            <Toggle label="Order at market price" hint="Off: the order uses your limit." checked={gttOrderType === 'market'} onChange={on => setGttOrderType(on ? 'market' : 'limit')} />
            <Toggle label="Add a second trigger" hint={`For a target and a stop-loss together. When one triggers, the other is cancelled.`} checked={oco} onChange={setOco} />
            {oco && <div className="grid grid-cols-2 gap-3">
              <Field label={gttDir === 'above' ? 'Or falls to' : 'Or rises to'} value={ocoTrigger} onChange={setOcoTrigger} />
              {gttOrderType === 'limit' && <Field label="Limit" value={ocoLimit} onChange={setOcoLimit} />}
            </div>}
            <p className={cn('text-xs', ocoError ? 'text-warning' : 'text-muted-foreground')}>{ocoError ?? 'Watched for up to a year, also while the app is closed.'}</p>
          </div>}

          <dl className="space-y-2 border-t border-border/60 pt-4 text-sm tabular-nums">
            {/* An order that only leaves a position ties up no money, so the charges are all there is to show. */}
            {type === 'limit' ? preview.openLots > 0 && <Row label="Set aside until filled">{lock ? inr(lock.lock) : '—'}</Row> : type !== 'gtt' && preview.openLots > 0 && <>
              {ticket?.kind === 'option' && <Row label={buysOption ? 'You pay' : 'You receive'}>{inr(preview.openValue)}</Row>}
              {!buysOption && <Row label="Margin, about">{inr(preview.margin)}</Row>}
            </>}
            {type !== 'gtt' && <Row label="Charges, about">{inr(type === 'limit' && limitNum > 0 ? legCharges(preview.leg.kind, side, limitNum, preview.units) : preview.charges)}</Row>}
            <Row label="Available">{avail === null ? '—' : inr(avail)}</Row>
          </dl>
        </div>}

        <div className="shrink-0 border-t border-border/60 px-5 pb-[calc(var(--app-safe-area-inset-bottom)+14px)] pt-3">
          {(tradingKill || short || (!marketOpen && (type === 'market' || type === 'bracket'))) && <p className="mb-2.5 text-xs text-warning" role="status">
            {tradingKill ? 'New practice orders are paused right now.' : !marketOpen && (type === 'market' || type === 'bracket') ? 'The market is closed. Use a limit order or GTT to queue one now.' : `This order needs about ${inr(needed - (avail ?? 0))} more than you have.`}
          </p>}
          <Button className={cn('min-h-12 w-full rounded-full text-base font-semibold', side === 'buy' ? 'replay-buy' : 'replay-sell')} variant="outline" disabled={!canSubmit} onClick={submit}>
            {pending && <Loader2 className="animate-spin" />}
            {type === 'gtt' ? 'Set trigger' : `${side === 'buy' ? 'Buy' : 'Sell'} ${lotsText(lots)}`}{type === 'limit' && limitNum > 0 ? ` at ${rupees(limitNum)}` : ''}
          </Button>
          <p className="mt-2 text-center text-[11px] text-muted-foreground">Practice with virtual money. Not investment advice.</p>
        </div>
      </SheetContent>
    </Sheet>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return <div className="flex justify-between gap-3"><dt className="text-muted-foreground">{label}</dt><dd className="text-right">{children}</dd></div>;
}
function Field({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return <label className="block text-xs text-muted-foreground">{label} (₹)<Input inputMode="decimal" autoComplete="off" value={value} onChange={e => onChange(e.target.value)} className="mt-1 min-h-11 rounded-xl text-base tabular-nums text-foreground" /></label>;
}
function Toggle({ label, hint, checked, onChange }: { label: string; hint: string; checked: boolean; onChange: (on: boolean) => void }) {
  return <label className="flex min-h-11 items-center justify-between gap-4"><span><span className="block text-sm">{label}</span><span className="block text-xs text-muted-foreground">{hint}</span></span><Switch checked={checked} onCheckedChange={onChange} aria-label={label} /></label>;
}
