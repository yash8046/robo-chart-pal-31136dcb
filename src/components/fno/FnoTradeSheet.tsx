import { useEffect, useMemo, useState } from 'react';
import { Loader2, Minus, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { findInstrument, instrumentForExpiry } from '../../../supabase/functions/_shared/options/instruments';
import { atmStrike } from '../../../supabase/functions/_shared/options/chain';
import { legCharges, priceLeg, requiredMargin } from '../../../supabase/functions/_shared/options/ledger';
import { useUnifiedFnoCash } from '@/hooks/useUnifiedFnoCash';
import { limitLock, roundToTick, validateBracketLevels, type TimeInForce } from '../../../supabase/functions/_shared/options/orders';
import type { LegSpec, Side } from '../../../supabase/functions/_shared/options/strategy';
import { fmtExpiry, inr, marketInputs, useFnoAccount, useGttOrders, type FnoQuote, type GttLegInput } from '@/lib/fno/api';
import { useFnoSettings } from '@/lib/fno/config';
import { notifyFnoEvents, notifyFnoPlaced } from '@/lib/fno/notify';
import { useGamificationContext } from '@/contexts/GamificationContext';

export interface FnoTicket { kind: 'option' | 'future'; optionType?: 'CE' | 'PE'; strike?: number; expiry: string; side: Side }
type OrderType = 'market' | 'limit' | 'bracket' | 'gtt';
type GttDir = 'above' | 'below';

interface Props { ticket: FnoTicket | null; quote: FnoQuote | undefined; onClose: () => void }

const fix = (n: number, tick = 0.05) => Number.isFinite(n) ? roundToTick(n, tick) : 0;

export default function FnoTradeSheet({ ticket, quote, onClose }: Props) {
  const account = useFnoAccount();
  const settings = useFnoSettings();
  const tradingKill = settings.tradingKill;
  const marginPct = settings.marginPct;
  const { awardXP, unlockAchievement } = useGamificationContext();
  const [side, setSide] = useState<Side>('buy');
  const [lots, setLots] = useState(1);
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
  const gtt = useGttOrders();
  useEffect(() => { if (ticket) { setSide(ticket.side); setLots(1); setType('market'); setTif('DAY'); setLimit(''); setSl(''); setTarget(''); setAmo(false); setGttDir('above'); setGttTrigger(''); setGttLimit(''); setGttOrderType('limit'); setOco(false); setOcoTrigger(''); setOcoLimit(''); } }, [ticket]);
  // Hide the floating nav and bot while the ticket is open (shared sheet-open contract).
  useEffect(() => {
    if (!ticket) return;
    document.body.classList.add('sheet-open');
    return () => { document.body.classList.remove('sheet-open'); };
  }, [ticket]);
  const baseInst = quote ? findInstrument(quote.symbol) : undefined;
  const inst = baseInst && ticket ? instrumentForExpiry(baseInst, ticket.expiry) : baseInst;

  const preview = useMemo(() => {
    if (!ticket || !quote || !inst) return null;
    const market = marketInputs(quote);
    const leg: LegSpec = { kind: ticket.kind, optionType: ticket.optionType, strike: ticket.strike, side, lots };
    const price = priceLeg(leg, inst, ticket.expiry, market);
    const units = lots * inst.lotSize;
    return {
      leg, price, units, market,
      value: price * units,
      margin: requiredMargin([{ ...leg, entryPrice: price }], inst.lotSize, ticket.expiry, market, marginPct),
      charges: legCharges(ticket.kind, side, price, units),
    };
  }, [ticket, quote, inst, side, lots, marginPct]);

  // Default levels when switching type: limit 5% better, bracket SL −20% / target +40% (inverted for sells).
  useEffect(() => {
    if (!preview) return;
    const p = preview.price, buy = side === 'buy', t = inst?.tickSize ?? 0.05;
    if (type === 'limit' && !limit) setLimit(String(fix(buy ? p * 0.95 : p * 1.05, t)));
    if (type === 'bracket') { if (!sl) setSl(String(fix(buy ? p * 0.8 : p * 1.2, t))); if (!target) setTarget(String(fix(buy ? p * 1.4 : p * 0.6, t))); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [type, side]);

  const tick = (ticket?.kind === 'future' ? quote?.futureTick : quote?.optionTick) ?? inst?.tickSize ?? 0.05;
  const limitNum = Number(limit) > 0 ? roundToTick(Number(limit), tick) : 0, slNum = Number(sl) > 0 ? roundToTick(Number(sl), tick) : 0, targetNum = Number(target) > 0 ? roundToTick(Number(target), tick) : 0;
  const lock = preview && inst && ticket && type === 'limit' && limitNum > 0 ? limitLock(preview.leg, limitNum, inst, ticket.expiry, preview.market, marginPct) : null;
  const bracketError = preview && type === 'bracket' ? validateBracketLevels(side, preview.price, slNum, targetNum) : null;

  const avail = useUnifiedFnoCash(account.data?.account ?? null);
  const title = ticket ? `${quote?.symbol ?? ''} ${fmtExpiry(ticket.expiry)} ${ticket.kind === 'future' ? 'FUT' : `${ticket.strike} ${ticket.optionType}`}` : '';
  const isAtm = ticket?.kind === 'option' && quote && ticket.strike === atmStrike(quote.spot, quote.strikeStep);
  const marketOpen = !!quote?.marketOpen;
  const pending = account.open.isPending || account.placeLimit.isPending || account.placeBracket.isPending || gtt.create.isPending;
  const gttTriggerNum = Number(gttTrigger) > 0 ? Number(gttTrigger) : 0;
  const gttLimitNum = Number(gttLimit) > 0 ? Number(gttLimit) : 0;
  const ocoTriggerNum = Number(ocoTrigger) > 0 ? Number(ocoTrigger) : 0;
  const ocoLimitNum = Number(ocoLimit) > 0 ? Number(ocoLimit) : 0;
  const ocoError = oco && gttTriggerNum > 0 && ocoTriggerNum > 0 && !(gttTriggerNum > ocoTriggerNum) ? 'The Above trigger must be higher than the Below trigger.' : null;
  const gttValid = gttTriggerNum > 0 && (gttOrderType === 'market' || gttLimitNum > 0) && (!oco || (ocoTriggerNum > 0 && (gttOrderType === 'market' || ocoLimitNum > 0) && !ocoError));
  const canSubmit = !tradingKill && !pending && (type === 'gtt' ? gttValid : type === 'limit' ? limitNum > 0 && (amo || tif === 'DAY' || marketOpen) : marketOpen) && !(type === 'bracket' && bracketError);

  const firstTrade = () => { awardXP('FNO_TRADE').catch(() => {}); unlockAchievement('fno_first_trade').catch(() => {}); };
  const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : 'Order failed');

  const submit = () => {
    if (!ticket || !quote || !preview) return;
    const base = { symbol: quote.symbol, expiry: ticket.expiry };
    if (type === 'gtt') {
      const legBase = { instrument: quote.symbol, expiry: ticket.expiry, kind: ticket.kind, optionType: ticket.optionType, strike: ticket.strike, side, lots };
      const leg: GttLegInput = { ...legBase, triggerPrice: gttTriggerNum, triggerDir: gttDir, orderType: gttOrderType, ...(gttOrderType === 'limit' ? { limitPrice: gttLimitNum } : {}) };
      const ocoLeg: GttLegInput | undefined = oco ? { ...legBase, triggerPrice: ocoTriggerNum, triggerDir: gttDir === 'above' ? 'below' : 'above', orderType: gttOrderType, ...(gttOrderType === 'limit' ? { limitPrice: ocoLimitNum } : {}) } : undefined;
      // OCO convention: the "above" leg is the target, the "below" leg the stop.
      const ordered = ocoLeg ? (leg.triggerDir === 'above' ? { leg, oco: ocoLeg } : { leg: ocoLeg, oco: leg }) : { leg };
      gtt.create.mutate(ordered, { onSuccess: () => onClose(), onError: fail });
      return;
    }
    if (type === 'market') {
      account.open.mutate({ ...base, legs: [preview.leg] }, {
        onSuccess: () => { toast.success(`${side === 'buy' ? 'Bought' : 'Sold'} ${lots} lot${lots > 1 ? 's' : ''} · ${title}`); firstTrade(); onClose(); },
        onError: fail,
      });
    } else if (type === 'limit') {
      account.placeLimit.mutate({ ...base, leg: preview.leg, limitPrice: limitNum, timeInForce: amo ? 'DAY' : tif, amo }, {
        onSuccess: r => {
          if (amo) { toast.success(`After-market order parked · releases at the next open`); onClose(); return; }
          const placed = r.orders?.[0];
          const filled = r.events?.some(e => e.type === 'filled');
          if (!r.events?.length && placed) notifyFnoPlaced(title, 'limit', limitNum, placed.id);
          notifyFnoEvents(r.events, []);
          if (filled) firstTrade();
          onClose();
        },
        onError: fail,
      });
    } else {
      account.placeBracket.mutate({ ...base, leg: preview.leg, stopLoss: slNum, target: targetNum }, {
        onSuccess: r => { const e = r.events?.[0]; notifyFnoPlaced(title, 'bracket', e?.price, e?.orderId ?? crypto.randomUUID()); firstTrade(); onClose(); },
        onError: fail,
      });
    }
  };

  const priceLabel = ticket?.kind === 'future' ? 'price' : 'premium';
  const cta = type === 'market' ? 'Market' : type === 'limit' ? (amo ? 'AMO · next open' : `Limit ${tif}`) : type === 'gtt' ? (oco ? 'GTT · OCO' : 'GTT') : 'Bracket';

  return (
    <Sheet open={!!ticket} onOpenChange={open => { if (!open) onClose(); }}>
      <SheetContent side="bottom" className="fno-workspace replay-workspace replay-glass z-[200] max-h-[88dvh] overflow-y-auto rounded-t-2xl pb-[calc(var(--app-safe-area-inset-bottom)+16px)]">
        <SheetHeader className="text-left">
          <SheetTitle className="flex items-center gap-2 font-mono">{title}{isAtm && <span className="rounded-full bg-primary/15 px-2 py-0.5 text-[10px] text-primary">ATM</span>}</SheetTitle>
          <SheetDescription>Virtual-money practice order at the server model price.</SheetDescription>
        </SheetHeader>
        {preview && inst && <div className="mt-3 space-y-3">
          <div className="flex items-baseline justify-between border-b border-border px-4 py-2.5">
            <span className="text-xs text-muted-foreground">{ticket?.kind === 'future' ? 'Futures price' : 'Premium'} now</span>
            <span className="font-mono text-xl font-semibold tabular-nums">{inr(preview.price)}</span>
          </div>
          <div className="grid grid-cols-2 gap-2" role="group" aria-label="Order side">
            {(['buy', 'sell'] as const).map(s => <Button key={s} variant="outline" aria-pressed={side === s} onClick={() => setSide(s)} className={cn('min-h-11 rounded-full', side === s && (s === 'buy' ? 'replay-buy' : 'replay-sell'))}>{s === 'buy' ? 'Buy' : 'Sell'}</Button>)}
          </div>
          <div className="glass-pill grid grid-cols-4 gap-1 rounded-full p-0.5" role="group" aria-label="Order type">
            {(['market', 'limit', 'bracket', 'gtt'] as const).map(t => <Button variant="ghost" key={t} type="button" aria-pressed={type === t} onClick={() => setType(t)} className={cn('min-h-11 rounded-full text-xs uppercase transition-colors', type === t ? 'bg-primary/20 font-semibold text-primary' : 'text-muted-foreground')}>{t}</Button>)}
          </div>
          <div className="flex items-center justify-between gap-3">
            <div><p className="text-xs text-muted-foreground">Quantity (lots)</p><p className="font-mono text-base font-semibold">{preview.units} units · {lots} lot{lots > 1 ? 's' : ''}</p></div>
            <div className="flex items-center gap-1"><Button variant="outline" size="icon" className="min-h-11 min-w-11 rounded-full" aria-label="Fewer lots" onClick={() => setLots(l => Math.max(1, l - 1))}><Minus /></Button><span className="w-8 text-center font-mono font-semibold">{lots}</span><Button variant="outline" size="icon" className="min-h-11 min-w-11 rounded-full" aria-label="More lots" onClick={() => setLots(l => Math.min(50, l + 1))}><Plus /></Button></div>
          </div>
          {type === 'limit' && <div className="space-y-2">
            <label className="block text-xs text-muted-foreground">Limit {priceLabel}
              <Input inputMode="decimal" value={limit} onChange={e => setLimit(e.target.value)} className="mt-1 min-h-11 rounded-xl font-mono" aria-label={`Limit ${priceLabel}`} />
            </label>
            <div className="glass-pill grid grid-cols-2 gap-1 rounded-full p-0.5" role="group" aria-label="Time in force">
              {(['DAY', 'IOC'] as const).map(t => <Button variant="ghost" key={t} type="button" aria-pressed={tif === t} onClick={() => setTif(t)} className={cn('min-h-11 rounded-full text-xs', tif === t ? 'bg-primary/20 font-semibold text-primary' : 'text-muted-foreground')}>{t === 'DAY' ? 'DAY · till 3:30 PM' : 'IOC · now or cancel'}</Button>)}
            </div>
            <p className="text-[11px] text-muted-foreground">{side === 'buy' ? `Fills when the model ${priceLabel} falls to ${limitNum ? limitNum.toFixed(2) : '—'} or below.` : `Fills when the model ${priceLabel} rises to ${limitNum ? limitNum.toFixed(2) : '—'} or above.`} {!marketOpen && !amo && tif === 'DAY' && 'Market closed — queued for the next trading session.'}</p>
            {!marketOpen && <Button variant="ghost" type="button" role="switch" aria-checked={amo} onClick={() => setAmo(v => !v)} className={cn('flex min-h-11 w-full items-center justify-between gap-2 rounded-xl border px-3 text-xs', amo ? 'border-primary bg-primary/10 text-primary' : 'border-border text-muted-foreground')}>
              <span className="font-medium">After-market order (AMO)</span>
              <span className={cn('rounded-full px-2 py-0.5 text-[10px] font-semibold', amo ? 'bg-primary/20' : 'bg-muted')}>{amo ? 'ON' : 'OFF'}</span>
            </Button>}
            {amo && !marketOpen && <p className="text-[11px] text-muted-foreground">Parked now — the server re-validates and places it at the next session open. You can modify or cancel it until then.</p>}
          </div>}
          {type === 'bracket' && <div className="space-y-2">
            <div className="grid grid-cols-2 gap-2">
              <label className="block text-xs text-muted-foreground">Stop-loss {priceLabel}<Input inputMode="decimal" value={sl} onChange={e => setSl(e.target.value)} className="mt-1 min-h-11 rounded-xl font-mono" aria-label="Stop-loss premium" /></label>
              <label className="block text-xs text-muted-foreground">Target {priceLabel}<Input inputMode="decimal" value={target} onChange={e => setTarget(e.target.value)} className="mt-1 min-h-11 rounded-xl font-mono" aria-label="Target premium" /></label>
            </div>
            <p className={cn('text-[11px]', bracketError ? 'text-warning' : 'text-muted-foreground')}>{bracketError ?? 'Enters at market; the first of stop-loss or target squares off the position and cancels the other.'}</p>
          </div>}
          {type === 'gtt' && <div className="space-y-2">
            <div className="glass-pill grid grid-cols-2 gap-1 rounded-full p-0.5" role="group" aria-label="Trigger direction">
              {(['above', 'below'] as const).map(d => <Button variant="ghost" key={d} type="button" aria-pressed={gttDir === d} onClick={() => setGttDir(d)} className={cn('min-h-11 rounded-full text-xs capitalize', gttDir === d ? 'bg-primary/20 font-semibold text-primary' : 'text-muted-foreground')}>{d === 'above' ? 'Trigger Above' : 'Trigger Below'}</Button>)}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="block text-xs text-muted-foreground">Trigger {priceLabel}<Input inputMode="decimal" value={gttTrigger} onChange={e => setGttTrigger(e.target.value)} className="mt-1 min-h-11 rounded-xl font-mono" aria-label="Trigger price" /></label>
              {gttOrderType === 'limit' ? <label className="block text-xs text-muted-foreground">Limit {priceLabel}<Input inputMode="decimal" value={gttLimit} onChange={e => setGttLimit(e.target.value)} className="mt-1 min-h-11 rounded-xl font-mono" aria-label="GTT limit price" /></label>
                : <div className="flex items-end pb-1 text-[11px] text-muted-foreground">Places a market order on trigger.</div>}
            </div>
            <div className="glass-pill grid grid-cols-2 gap-1 rounded-full p-0.5" role="group" aria-label="GTT order type">
              {(['limit', 'market'] as const).map(t => <Button variant="ghost" key={t} type="button" aria-pressed={gttOrderType === t} onClick={() => setGttOrderType(t)} className={cn('min-h-11 rounded-full text-xs capitalize', gttOrderType === t ? 'bg-primary/20 font-semibold text-primary' : 'text-muted-foreground')}>{t}</Button>)}
            </div>
            <Button variant="ghost" type="button" role="switch" aria-checked={oco} onClick={() => setOco(v => !v)} className={cn('flex min-h-11 w-full items-center justify-between gap-2 rounded-xl border px-3 text-xs', oco ? 'border-primary bg-primary/10 text-primary' : 'border-border text-muted-foreground')}>
              <span className="font-medium">OCO — second leg (target + stop)</span>
              <span className={cn('rounded-full px-2 py-0.5 text-[10px] font-semibold', oco ? 'bg-primary/20' : 'bg-muted')}>{oco ? 'ON' : 'OFF'}</span>
            </Button>
            {oco && <div className="grid grid-cols-2 gap-2">
              <label className="block text-xs text-muted-foreground">{gttDir === 'above' ? 'Below' : 'Above'} trigger<Input inputMode="decimal" value={ocoTrigger} onChange={e => setOcoTrigger(e.target.value)} className="mt-1 min-h-11 rounded-xl font-mono" aria-label="OCO trigger price" /></label>
              {gttOrderType === 'limit' && <label className="block text-xs text-muted-foreground">OCO limit<Input inputMode="decimal" value={ocoLimit} onChange={e => setOcoLimit(e.target.value)} className="mt-1 min-h-11 rounded-xl font-mono" aria-label="OCO limit price" /></label>}
            </div>}
            <p className={cn('text-[11px]', ocoError ? 'text-warning' : 'text-muted-foreground')}>{ocoError ?? `Watches the model ${priceLabel} server-side for up to a year — even while the app is closed. ${oco ? 'When one leg triggers, the other cancels.' : ''}`}</p>
          </div>}
          <dl className="space-y-1.5 border-y border-border p-3 text-sm">
            <Row label={ticket?.kind === 'future' ? 'Futures price (now)' : 'Premium (now)'} value={inr(preview.price)} />
            {type !== 'limit' && <Row label={ticket?.kind === 'future' ? 'Contract value' : side === 'buy' ? 'Premium paid' : 'Premium received'} value={inr(preview.value)} />}
            {type !== 'limit' && preview.margin > 0 && !(ticket?.kind === 'option' && side === 'buy') && <Row label="Margin blocked (est.)" value={inr(preview.margin)} />}
            {type === 'limit' && lock !== null && <Row label="Funds locked until fill/cancel" value={inr(lock)} />}
            <Row label="Charges (est.)" value={inr(type === 'limit' && limitNum > 0 ? legCharges(preview.leg.kind, side, limitNum, preview.units) : preview.charges)} />
            <Row label="Available virtual cash" value={avail === null ? '—' : inr(avail)} />
          </dl>
          {tradingKill && <p className="text-xs text-warning">New F&O practice orders are paused by the admin. The chain stays available.</p>}
          {!tradingKill && !marketOpen && type !== 'limit' && type !== 'gtt' && <p className="text-xs text-warning">Market closed. Market and bracket orders are accepted 9:15 AM – 3:30 PM IST on trading days; a DAY limit, AMO or GTT can be queued now.</p>}
          <Button className={cn('min-h-12 w-full rounded-full text-base font-semibold', side === 'buy' ? 'replay-buy' : 'replay-sell')} variant="outline" disabled={!canSubmit} onClick={submit}>
            {pending && <Loader2 className="animate-spin" />}{side === 'buy' ? 'Buy' : 'Sell'} {lots} lot{lots > 1 ? 's' : ''} · {cta}
          </Button>
          <p className="text-[11px] leading-snug text-muted-foreground">Practice with virtual money only. Server-priced model premiums use the underlying and its volatility, not exchange quotes. Not SEBI/SEC registered; not investment advice.</p>
        </div>}
      </SheetContent>
    </Sheet>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return <div className="flex justify-between gap-3"><dt className="text-muted-foreground">{label}</dt><dd className="font-mono tabular-nums">{value}</dd></div>;
}
