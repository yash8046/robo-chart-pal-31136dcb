// F&O order ticket. Renders in two layouts:
//
//   layout="bottom" (mobile) — compact order hub under the chart:
//     Row 1  back · contract · net lots and P&L
//     Row 2  Market/Limit  |  Intraday/Till expiry
//     Row 3  [limit price, only when Limit is selected]
//     Row 4  Buy  |  − lots +  |  Sell
//
//   layout="rail" (desktop) — a vertical ticket sitting in the right rail.
//     Includes the kind + expiry + CE/PE + strike selectors inside (since
//     the layout's own strip is hidden on desktop), then the same order
//     controls stacked, with a thin fills/positions summary at the top.
//
// Shares all trading logic with the rest of the F&O surface — this file
// is UI composition only. Business rules (requiredMargin, legCharges,
// account.open / account.placeLimit) are untouched.

import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ChevronDown, CircleMinus, CirclePlus, Loader2, Minus, Plus, SlidersHorizontal } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import {
  findInstrument,
  instrumentForExpiry,
} from '../../../../supabase/functions/_shared/options/instruments';
import {
  legCharges,
  marginPctFor,
  positionMtm,
  priceLeg,
  requiredMargin,
} from '../../../../supabase/functions/_shared/options/ledger';
import { useUnifiedFnoCash } from '@/hooks/useUnifiedFnoCash';
import { roundToTick } from '../../../../supabase/functions/_shared/options/orders';
import type { LegSpec } from '../../../../supabase/functions/_shared/options/strategy';
import { inr, marketInputs, useFnoAccount, type FnoQuote } from '@/lib/fno/api';
import { useFnoSettings } from '@/lib/fno/config';
import { useSpanMargin, zerodhaExchange, zerodhaScrip, type SpanLeg } from '@/lib/fno/spanMargin';
import { useGamificationContext } from '@/contexts/GamificationContext';
import { isGuestMode, promptAuth } from '@/lib/guestMode';
import { amoMarketLimit } from '@/lib/fno/terminalFormat';
import type { FnoTerminalTicket as TicketPayload } from './FnoTerminalOrderTicket';

export type OrderType = 'market' | 'limit';
type ProductType = 'intraday' | 'delivery';

interface Props {
  ticket: TicketPayload;
  quote: FnoQuote;
  symbolLabel: string;
  liveLtp?: number | null;
  onFilled?: () => void;
  /** Order type and limit price live in the layout so the chart can show the
   *  same price as a draggable line. */
  orderType: OrderType;
  onOrderTypeChange: (t: OrderType) => void;
  limit: string;
  onLimitChange: (v: string) => void;
  /** Mobile hub header: contract picker, back and positions. */
  title?: React.ReactNode;
  onBack?: () => void;
  onOpenPositions?: () => void;
  /** 'bottom' pins the ticket to the bottom of the viewport (mobile). 'rail'
   *  stacks it vertically for a desktop right-rail column. */
  layout?: 'bottom' | 'rail';
  /** Desktop-rail helpers — the controls that live outside the ticket on
   *  mobile need to live inside it on desktop since the expiry strip is
   *  hidden there. These props are optional and ignored on mobile. */
  ticketSide?: 'CE' | 'PE';
  onTicketSideChange?: (s: 'CE' | 'PE') => void;
  kind?: 'futures' | 'options';
  onKindChange?: (k: 'futures' | 'options') => void;
  strike?: number | null;
  onOpenExpiry?: () => void;
  onOpenStrike?: () => void;
  expiryLabel?: string;
}

export default function FnoTerminalTicket({
  ticket,
  quote,
  symbolLabel,
  liveLtp,
  onFilled,
  orderType,
  onOrderTypeChange: setOrderType,
  limit,
  onLimitChange: setLimit,
  title,
  onBack,
  onOpenPositions,
  layout = 'bottom',
  ticketSide,
  onTicketSideChange,
  kind,
  onKindChange,
  strike,
  onOpenExpiry,
  onOpenStrike,
  expiryLabel,
}: Props) {
  const account = useFnoAccount();
  const settings = useFnoSettings();
  const { awardXP, unlockAchievement } = useGamificationContext();

  // Per-asset-class margin tuning (index 10.2 %, equity 18 %, commodity
  // 10 %). The flat 11.36 % used previously made NIFTY previews land at
  // ₹2.03 L vs Groww's ₹1.93 L and ZeroStake's ₹1.91 L; this per-kind
  // default closes that gap. The admin `fno_margin_pct` flag is ignored
  // when F&O is on a separate project (per FNO_SPLIT_IGNORED_FLAGS), so
  // we don't honour the settings override here either.
  const baseInstForPct = findInstrument(quote.symbol);
  const marginPct = marginPctFor(baseInstForPct);
  const tradingKill = settings.tradingKill;

  const marketOpen = !!quote.marketOpen;
  const [product, setProduct] = useState<ProductType>('intraday');
  const [lots, setLots] = useState(1);
  const [pending, setPending] = useState<'buy' | 'sell' | null>(null);
  const [lotsDraft, setLotsDraft] = useState<string | null>(null);
  const [showAdvanced, setShowAdvanced] = useState(false);

  useEffect(() => {
    setLots(1);
    setOrderType('market');
    setLimit('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quote.symbol, ticket.kind, ticket.optionType, ticket.strike, ticket.expiry]);

  const baseInst = findInstrument(quote.symbol);
  const inst = baseInst ? instrumentForExpiry(baseInst, ticket.expiry) : undefined;
  const tick = (ticket.kind === 'future' ? quote.futureTick : quote.optionTick) ?? inst?.tickSize ?? 0.05;

  const preview = useMemo(() => {
    if (!inst) return null;
    const market = marketInputs(quote);
    const unit = lots * inst.lotSize;

    const sides: Array<'buy' | 'sell'> = ['buy', 'sell'];
    const perSide = Object.fromEntries(
      sides.map(side => {
        const leg: LegSpec = {
          kind: ticket.kind,
          optionType: ticket.optionType,
          strike: ticket.strike,
          side,
          lots,
        };
        const modelPrice = priceLeg(leg, inst, ticket.expiry, market);
        const price = liveLtp != null && liveLtp > 0 ? liveLtp : modelPrice;
        const margin = requiredMargin([{ ...leg, entryPrice: price }], inst.lotSize, ticket.expiry, market, marginPct);
        const charges = legCharges(ticket.kind, side, price, unit);
        return [side, { leg, price, margin, charges }];
      }),
    ) as Record<'buy' | 'sell', { leg: LegSpec; price: number; margin: number; charges: number }>;
    return perSide;
  }, [inst, quote, ticket, lots, marginPct, liveLtp]);

  // Live Upstox SPAN per side — same source ZeroStake displays. Each side
  // is its own basket (buy and sell of the same future would delta-hedge
  // and the calculator would return ~0). React Query caches each side 60 s;
  // the server caches 10 min, so repeat quotes are free.
  const marketKind = baseInst?.kind as 'index' | 'stock' | 'commodity' | 'currency' | undefined;
  const buySpanLeg = useMemo<SpanLeg | null>(() => {
    if (!inst || !preview) return null;
    // Option BUY: the premium IS the cash — SPAN returns 0, skip the call.
    if (ticket.kind === 'option') return null;
    return {
      exchange: zerodhaExchange(quote.symbol, marketKind),
      product: 'FUT',
      scrip: zerodhaScrip(quote.symbol, ticket.expiry),
      qty: lots * inst.lotSize,
      trade: 'buy',
      symbol: quote.symbol,
      expiry: ticket.expiry,
    };
  }, [inst, preview, ticket, lots, quote.symbol, marketKind]);
  const sellSpanLeg = useMemo<SpanLeg | null>(() => {
    if (!inst || !preview) return null;
    return {
      exchange: zerodhaExchange(quote.symbol, marketKind),
      product: ticket.kind === 'future' ? 'FUT' : 'OPT',
      scrip: zerodhaScrip(quote.symbol, ticket.expiry),
      option_type: ticket.kind === 'option' ? ticket.optionType : undefined,
      strike_price: ticket.kind === 'option' ? ticket.strike : undefined,
      qty: lots * inst.lotSize,
      trade: 'sell',
      symbol: quote.symbol,
      expiry: ticket.expiry,
    };
  }, [inst, preview, ticket, lots, quote.symbol, marketKind]);
  const buySpan = useSpanMargin(buySpanLeg ? [buySpanLeg] : null);
  const sellSpan = useSpanMargin(sellSpanLeg ? [sellSpanLeg] : null);

  // Prefer live Upstox SPAN (already includes the broker cash-margin
  // buffer applied server-side in spanMargin.ts) when available; fall
  // back to the ledger's flat-% heuristic (handles mid-flight queries
  // + outages) so the ticket never shows a blank Margin value.
  const buySpanTotal = buySpan.data?.total.total ?? 0;
  const sellSpanTotal = sellSpan.data?.total.total ?? 0;
  const buyMargin = buySpanTotal > 0 ? buySpanTotal : (preview?.buy.margin ?? 0);
  const sellMargin = sellSpanTotal > 0 ? sellSpanTotal : (preview?.sell.margin ?? 0);

  const limitNum = Number(limit) > 0 ? roundToTick(Number(limit), tick) : 0;
  const avail = useUnifiedFnoCash(account.data?.account ?? null);

  // `matchingPositions` is the slice of open positions for THIS exact
  // contract (symbol + expiry, same future / same strike+CE/PE). When
  // the user clicks the opposite side with lots ≤ |netLots|, we close
  // those positions instead of opening a new opposite leg — same
  // behaviour Zerodha/Groww call "exit / square off". Oversized orders
  // (lots > |netLots|) still open a new leg for the excess.
  const { netLots, pnl, matchingPositions } = useMemo(() => {
    if (!account.data) return { netLots: 0, pnl: null as number | null, matchingPositions: [] as typeof account.data.account.positions };
    const market = marketInputs(quote);
    const matching = account.data.account.positions.filter(p => {
      if (p.instrument !== quote.symbol || p.expiry !== ticket.expiry) return false;
      if (ticket.kind === 'future') return p.legs.every(l => l.kind === 'future');
      return p.legs.some(
        l => l.kind === 'option' && l.optionType === ticket.optionType && Number(l.strike) === Number(ticket.strike),
      );
    });
    let net = 0;
    let mtmSum = 0;
    for (const pos of matching) {
      const posInst = findInstrument(pos.instrument);
      if (!posInst) continue;
      const specInst = instrumentForExpiry(posInst, pos.expiry);
      // The contract on screen is marked at its live price, like the chart.
      const isThis = (l: (typeof pos.legs)[number]) => ticket.kind === 'future'
        ? l.kind === 'future'
        : l.kind === 'option' && l.optionType === ticket.optionType && Number(l.strike) === Number(ticket.strike);
      const marks = pos.legs.map(l => (liveLtp != null && liveLtp > 0 && isThis(l) ? liveLtp : priceLeg(l, specInst, pos.expiry, market)));
      const m = positionMtm(pos, marks);
      if (m !== null) mtmSum += m;
      for (const l of pos.legs) {
        if (ticket.kind === 'future' && l.kind === 'future') net += l.lots * (l.side === 'buy' ? 1 : -1);
        if (ticket.kind === 'option' && l.kind === 'option' && l.optionType === ticket.optionType && Number(l.strike) === Number(ticket.strike)) {
          net += l.lots * (l.side === 'buy' ? 1 : -1);
        }
      }
    }
    return { netLots: net, pnl: matching.length ? mtmSum : null, matchingPositions: matching };
  }, [account.data, quote, ticket, liveLtp]);

  const canSubmit =
    !tradingKill &&
    pending === null &&
    // Market works after hours too: it is parked as an AMO for the next open.
    (orderType === 'market' ? !!preview : limitNum > 0);

  // Seed the limit once when Limit is chosen; later ticks must not refill a
  // field the user is clearing.
  const referencePrice = preview?.buy.price ?? 0;
  const hasReference = referencePrice > 0;
  useEffect(() => {
    if (orderType === 'limit' && !limit && hasReference) setLimit(roundToTick(referencePrice, tick).toFixed(2));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderType, hasReference]);

  // Estimated order value — shown as a thin line without filler copy.
  const orderValue = useMemo(() => {
    if (!preview || !inst) return null;
    const unit = lots * inst.lotSize;
    const px = orderType === 'limit' && limitNum > 0 ? limitNum : preview.buy.price;
    return px * unit;
  }, [preview, inst, lots, orderType, limitNum]);

  const submit = (side: 'buy' | 'sell') => {
    if (!preview) return;
    // F&O orders need the server-side margin + fills pipeline. Prompt
    // guests to sign in instead of showing a cryptic 401 toast.
    if (isGuestMode()) {
      promptAuth('F&O Trading', 'Sign in to place futures and options orders. Market stock and crypto orders work without sign-in.');
      return;
    }
    setPending(side);
    const base = { symbol: quote.symbol, expiry: ticket.expiry };
    const leg = preview[side].leg;
    const fail = (e: unknown) => {
      toast.error(e instanceof Error ? e.message : 'Order failed');
      setPending(null);
    };
    const done = (verb: string, filled = true) => {
      toast.success(verb);
      awardXP('FNO_TRADE').catch(() => {});
      unlockAchievement('fno_first_trade').catch(() => {});
      if (filled) onFilled?.();
      setPending(null);
    };
    // Close-position path (market orders only — limit orders need to
    // be queued on the server, not matched against current holdings).
    // When the user clicks the opposite side with lots ≤ |netLots|,
    // close the oldest matching positions FIFO. If `lots` fully
    // consumes a position, close it; if `lots` would leave excess,
    // flip the oversized remainder to the regular open path so the
    // user gets both actions in one click.
    const reducing = orderType === 'market' && marketOpen
      && ((side === 'sell' && netLots > 0) || (side === 'buy' && netLots < 0));
    if (reducing) {
      const held = Math.abs(netLots);
      // Only single-leg positions: closing by id would also close the other
      // legs of a strategy that happens to contain this contract.
      const sorted = matchingPositions.filter(p => p.legs.length === 1).sort((a, b) => a.openedAt - b.openedAt);
      let remaining = Math.min(lots, held);
      const toClose: string[] = [];
      for (const p of sorted) {
        if (remaining <= 0) break;
        const posLots = p.legs.reduce((s, l) => s + l.lots, 0);
        if (posLots <= remaining) {
          toClose.push(p.id);
          remaining -= posLots;
        }
        // A position closes as a whole, so whatever is not covered here is
        // sent as an opposite order and nets against the holding.
      }
      const closeLots = Math.min(lots, held) - remaining;
      const openExcess = lots - closeLots;
      if (toClose.length === 0) {
        // No position is fully coverable by this size — fall through
        // to the regular open path so the user still gets an order.
      } else {
        const label = side === 'buy' ? 'Buy' : 'Sell';
        // Chain the close calls, then the excess open if any.
        const closeNext = (i: number) => {
          if (i >= toClose.length) {
            if (openExcess > 0) {
              const excessLeg = { ...leg, lots: openExcess } as typeof leg;
              account.open.mutate(
                { ...base, legs: [excessLeg] },
                { onSuccess: () => done(`${label} ${lots} lot${lots === 1 ? '' : 's'}: closed ${closeLots}, opened ${openExcess}`), onError: fail },
              );
            } else {
              done(`${label} ${closeLots} lot${closeLots === 1 ? '' : 's'}: position closed`);
            }
            return;
          }
          account.close.mutate(toClose[i], {
            onSuccess: () => closeNext(i + 1),
            onError: fail,
          });
        };
        closeNext(0);
        return;
      }
    }
    if (orderType === 'market') {
      // After hours a market order is parked as an AMO and fills at the opening
      // price. See amoMarketLimit for why it carries a price cap.
      if (!marketOpen) {
        const seedLtp = Number.isFinite(preview?.[side].price as number) && (preview?.[side].price ?? 0) > 0
          ? (preview![side].price as number)
          : (liveLtp ?? quote.spot);
        if (!seedLtp || seedLtp <= 0) {
          toast.error('No reference price yet — try again when the quote loads.');
          setPending(null);
          return;
        }
        const cap = amoMarketLimit(side, ticket.kind, seedLtp, tick);
        account.placeLimit.mutate(
          { ...base, leg, limitPrice: cap, timeInForce: 'DAY', amo: true },
          {
            onSuccess: () => done(
              side === 'sell' && ticket.kind === 'option'
                ? 'Sell AMO placed. It fills at the next opening price.'
                : `${side === 'buy' ? 'Buy' : 'Sell'} AMO placed. It fills at the next opening price, ${side === 'buy' ? 'up' : 'down'} to ${inr(cap, 2)}.`,
              false,
            ),
            onError: fail,
          },
        );
        return;
      }
      account.open.mutate(
        { ...base, legs: [leg] },
        { onSuccess: () => done(`${side === 'buy' ? 'Buy' : 'Sell'} order executed successfully`), onError: fail },
      );
      return;
    }
    account.placeLimit.mutate(
      { ...base, leg, limitPrice: limitNum, timeInForce: 'DAY', amo: !marketOpen },
      { onSuccess: () => done(`${side === 'buy' ? 'Buy' : 'Sell'} limit ${marketOpen ? 'order placed' : 'AMO placed for the next session'}`, false), onError: fail },
    );
  };

  const commitLots = () => {
    const n = Math.round(Number(lotsDraft));
    if (Number.isFinite(n) && n > 0) setLots(Math.min(200, n));
    setLotsDraft(null);
  };
  const sideButton = (side: 'buy' | 'sell') => {
    const buy = side === 'buy';
    const Icon = buy ? CirclePlus : CircleMinus;
    const margin = buy ? buyMargin : sellMargin;
    return (
      <button
        type="button"
        disabled={!canSubmit}
        onClick={() => submit(side)}
        aria-label={`${buy ? 'Buy' : 'Sell'} ${symbolLabel}${marketOpen ? '' : ' as an after-market order'}${preview ? `, requires ${inr(margin, 0)}` : ''}`}
        className={cn(
          'flex min-h-12 min-w-0 flex-col items-center justify-center rounded-full border transition-transform active:scale-[0.98]',
          buy ? 'border-gain/30 bg-gain/15 text-gain' : 'border-loss/40 bg-loss/20 text-[hsl(0_84%_66%)]',
          !canSubmit && 'opacity-50',
        )}
      >
        {pending === side ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : (
          <>
            <span className="flex items-center gap-1.5 text-[14px] font-semibold leading-none">
              <Icon className="h-3.5 w-3.5" aria-hidden />
              {buy ? 'Buy' : 'Sell'}{marketOpen ? '' : ' AMO'}
            </span>
            <span className="mt-1 max-w-full truncate px-2 text-[10px] font-medium leading-none tabular-nums">
              {preview ? `Req. ${inr(margin, 0)}` : '—'}
            </span>
          </>
        )}
      </button>
    );
  };
  // minmax(0, 1fr) lets Buy/Sell shrink below their margin text on narrow phones.
  const buySellRow = (
    <div className="grid w-full items-stretch gap-2" style={{ gridTemplateColumns: 'minmax(0,1fr) auto minmax(0,1fr)' }}>
      {sideButton('buy')}
      <div className="flex min-w-[112px] items-center rounded-2xl border border-white/5 bg-card/60">
        <button
          type="button"
          aria-label="Decrease lots"
          onClick={() => setLots(l => Math.max(1, l - 1))}
          className="min-h-12 min-w-9 rounded-l-2xl text-foreground active:bg-muted/40"
        >
          <Minus className="mx-auto h-4 w-4" />
        </button>
        {lotsDraft !== null ? (
          <input
            autoFocus
            inputMode="numeric"
            value={lotsDraft}
            onFocus={e => e.target.select()}
            onChange={e => setLotsDraft(e.target.value.replace(/\D/g, '').slice(0, 3))}
            onBlur={commitLots}
            onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setLotsDraft(null); }}
            aria-label="Number of lots"
            className="w-12 min-w-0 bg-transparent text-center text-[16px] font-bold tabular-nums outline-none"
          />
        ) : (
          <button
            type="button"
            onClick={() => setLotsDraft(String(lots))}
            aria-label={`${lots} lot${lots > 1 ? 's' : ''}, ${lots * (inst?.lotSize ?? 0)} quantity. Tap to type lots`}
            className="flex min-h-12 min-w-12 flex-1 flex-col items-center justify-center tabular-nums"
          >
            <span className="text-[16px] font-bold leading-none">{lots * (inst?.lotSize ?? 0)}</span>
            <span className="mt-1 text-[10px] leading-none text-muted-foreground">{lots} lot{lots > 1 ? 's' : ''}</span>
          </button>
        )}
        <button
          type="button"
          aria-label="Increase lots"
          onClick={() => setLots(l => Math.min(200, l + 1))}
          className="min-h-12 min-w-9 rounded-r-2xl text-foreground active:bg-muted/40"
        >
          <Plus className="mx-auto h-4 w-4" />
        </button>
      </div>
      {sideButton('sell')}
    </div>
  );

  const typeTogglePair = (
    <>
      <div
        className="flex shrink-0 rounded-full border border-white/5 bg-card/60 p-0.5 shadow-[0_1px_0_0_hsl(var(--foreground)/0.04)_inset,0_1px_2px_0_rgba(0,0,0,0.3)]"
        role="group"
        aria-label="Order type"
      >
        {(['market', 'limit'] as const).map(t => (
          <button
            key={t}
            type="button"
            onClick={() => setOrderType(t)}
            aria-pressed={orderType === t}
            className={cn(
              'min-h-8 flex-1 whitespace-nowrap rounded-full px-3 text-[12px] font-semibold capitalize transition-colors',
              orderType === t
                ? 'bg-primary/20 text-primary shadow-[0_1px_3px_0_rgba(0,0,0,0.25)]'
                : 'text-muted-foreground/70',
            )}
          >
            {t}
          </button>
        ))}
      </div>
      <div
        className="flex shrink-0 rounded-full border border-white/5 bg-card/60 p-0.5 shadow-[0_1px_0_0_hsl(var(--foreground)/0.04)_inset,0_1px_2px_0_rgba(0,0,0,0.3)]"
        role="group"
        aria-label="Product type"
      >
        {(
          [
            ['intraday', 'Intraday'],
            ['delivery', 'Till expiry'],
          ] as const
        ).map(([v, label]) => (
          <button
            key={v}
            type="button"
            onClick={() => setProduct(v)}
            aria-pressed={product === v}
            className={cn(
              'min-h-8 flex-1 whitespace-nowrap rounded-full px-3 text-[12px] font-semibold transition-colors',
              product === v
                ? 'bg-primary/20 text-primary shadow-[0_1px_3px_0_rgba(0,0,0,0.25)]'
                : 'text-muted-foreground/70',
            )}
          >
            {label}
          </button>
        ))}
      </div>
    </>
  );

  const nudgeLimit = (dir: 1 | -1) => {
    const base = limitNum || referencePrice;
    if (base > 0) setLimit(Math.max(tick, roundToTick(base + dir * tick, tick)).toFixed(2));
  };
  const limitRow = orderType === 'limit' ? (
    <div className="flex min-h-9 items-center rounded-full border border-white/5 bg-card/60 pl-3 text-[12px]">
      <label htmlFor="fno-limit-price" className="shrink-0 text-muted-foreground">Limit price</label>
      <button type="button" aria-label="Lower limit price" onClick={() => nudgeLimit(-1)} className="ml-auto min-h-9 min-w-10 active:text-primary"><Minus className="mx-auto h-3.5 w-3.5" /></button>
      <input
        id="fno-limit-price"
        inputMode="decimal"
        value={limit}
        onChange={e => setLimit(e.target.value)}
        placeholder={preview?.buy.price.toFixed(2)}
        className="w-24 min-w-0 bg-transparent text-center text-[14px] font-semibold tabular-nums outline-none"
      />
      <button type="button" aria-label="Raise limit price" onClick={() => nudgeLimit(1)} className="min-h-9 min-w-10 active:text-primary"><Plus className="mx-auto h-3.5 w-3.5" /></button>
    </div>
  ) : null;

  // ── BOTTOM (mobile) layout ──────────────────────────────────────────────
  if (layout === 'bottom') {
    return (
      <div className="w-full min-w-0 shrink-0 space-y-1.5 overflow-x-hidden bg-background px-3 pb-[max(var(--app-safe-area-inset-bottom),8px)]">
        <div className="flex min-h-9 items-center gap-2">
          {onBack && (
            <button type="button" onClick={onBack} aria-label="Back" className="-ml-2 flex h-9 w-9 shrink-0 items-center justify-center">
              <ArrowLeft className="h-4 w-4" />
            </button>
          )}
          <div className="min-w-0 flex-1">{title}</div>
          <button
            type="button"
            onClick={onOpenPositions}
            className="min-h-9 shrink-0 text-right text-[12px] tabular-nums text-muted-foreground"
            aria-label="Open positions"
          >
            {netLots !== 0 && <span className={cn('mr-2 font-medium', netLots > 0 ? 'text-gain' : 'text-loss')}>{netLots > 0 ? '+' : ''}{netLots} lot{Math.abs(netLots) === 1 ? '' : 's'}</span>}
            P&amp;L <span className={cn('font-medium underline decoration-dotted underline-offset-4', (pnl ?? 0) > 0 ? 'text-gain' : (pnl ?? 0) < 0 ? 'text-loss' : 'text-foreground')}>{(pnl ?? 0) < 0 ? '-' : ''}{inr(Math.abs(pnl ?? 0), 2)}</span>
          </button>
        </div>
        <div className="flex items-center justify-between gap-2">{typeTogglePair}</div>
        {limitRow}
        {(tradingKill || !marketOpen) && (
          <p className="text-center text-[11px] leading-tight text-warning" role="status">
            {tradingKill ? 'New orders are paused right now' : 'Market closed. Orders wait for the next open.'}
          </p>
        )}
        {buySellRow}
      </div>
    );
  }

  // ── RAIL (desktop) layout ───────────────────────────────────────────────
  // Full-height vertical ticket. Includes the kind / expiry / CE+PE / strike
  // selectors at the top (the chart column's own strip is hidden on md+).
  return (
    <div className="flex h-full min-h-0 flex-col gap-3 px-4 py-4">
      {/* Contract header */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h2 className="truncate text-sm font-semibold text-foreground">{symbolLabel}</h2>
          <span className={cn('font-mono text-[10px] tabular-nums', marketOpen ? 'text-gain' : 'text-warning')}>
            {marketOpen ? '● OPEN' : '● CLOSED'}
          </span>
        </div>

        {/* Fut / Opt + Expiry — one row */}
        {onKindChange && (
          <div className="grid grid-cols-[auto_1fr] gap-2">
            <div className="flex rounded-full border border-white/5 bg-card/60 p-0.5 shadow-[0_1px_0_0_hsl(var(--foreground)/0.04)_inset,0_1px_2px_0_rgba(0,0,0,0.3)]">
              {(['futures', 'options'] as const).map(k => (
                <button
                  key={k}
                  type="button"
                  aria-pressed={kind === k}
                  onClick={() => onKindChange(k)}
                  className={cn(
                    'min-h-9 rounded-full px-3 text-[11px] font-bold uppercase tracking-wider transition-all',
                    kind === k
                      ? 'bg-primary/20 text-primary shadow-[0_1px_3px_0_rgba(0,0,0,0.25)]'
                      : 'text-muted-foreground/70',
                  )}
                >
                  {k === 'futures' ? 'FUT' : 'OPT'}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={onOpenExpiry}
              className="flex min-h-9 items-center justify-between gap-2 rounded-xl border border-white/5 bg-card/60 px-3 shadow-[0_1px_0_0_hsl(var(--foreground)/0.04)_inset,0_1px_2px_0_rgba(0,0,0,0.3)] transition-colors active:bg-card/80"
            >
              <span className="text-[10px] uppercase tracking-wider text-muted-foreground/70">Expiry</span>
              <span className="font-mono text-xs font-semibold tabular-nums">{expiryLabel ?? '—'}</span>
              <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
            </button>
          </div>
        )}

        {kind === 'options' && onTicketSideChange && (
          <div className="grid grid-cols-[1fr_1fr] gap-2">
            <div className="flex rounded-full border border-white/5 bg-card/60 p-0.5 shadow-[0_1px_0_0_hsl(var(--foreground)/0.04)_inset,0_1px_2px_0_rgba(0,0,0,0.3)]">
              {(['CE', 'PE'] as const).map(s => (
                <button
                  key={s}
                  type="button"
                  aria-pressed={ticketSide === s}
                  onClick={() => onTicketSideChange(s)}
                  className={cn(
                    'min-h-9 flex-1 rounded-full text-[11px] font-bold tabular-nums transition-all',
                    ticketSide === s
                      ? s === 'CE'
                        ? 'bg-gain/20 text-gain shadow-[0_1px_3px_0_rgba(0,0,0,0.25)]'
                        : 'bg-loss/20 text-loss shadow-[0_1px_3px_0_rgba(0,0,0,0.25)]'
                      : 'text-muted-foreground/70',
                  )}
                >
                  {s}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={onOpenStrike}
              className="flex min-h-9 items-center justify-between gap-2 rounded-xl border border-white/5 bg-card/60 px-3 shadow-[0_1px_0_0_hsl(var(--foreground)/0.04)_inset,0_1px_2px_0_rgba(0,0,0,0.3)] transition-colors active:bg-card/80"
            >
              <span className="text-[10px] uppercase tracking-wider text-muted-foreground/70">Strike</span>
              <span className="font-mono text-xs font-semibold tabular-nums">{strike ?? '—'}</span>
              <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
            </button>
          </div>
        )}
      </div>

      <div className="h-px shrink-0 bg-border/40" />

      {/* Order type + product */}
      <div className="grid grid-cols-2 gap-2">
        {typeTogglePair}
      </div>

      {limitRow}

      {/* Qty is in the Buy/Sell row below; limit input above, nothing else. */}

      {/* Cost summary — compact, no filler. */}
      <div className="space-y-1 text-[11px]">
        <Row label="Order value" value={orderValue != null ? inr(orderValue, 0) : '—'} />
        <Row label="Avail." value={avail != null ? inr(avail, 0) : '—'} />
        {account.data && (
          <Row
            label="P&L (this contract)"
            value={pnl == null ? '—' : `${pnl >= 0 ? '+' : '-'}${inr(Math.abs(pnl), 2)}`}
            tone={(pnl ?? 0) > 0 ? 'gain' : (pnl ?? 0) < 0 ? 'loss' : undefined}
          />
        )}
      </div>

      {/* Advanced — progressive disclosure */}
      <button
        type="button"
        onClick={() => setShowAdvanced(s => !s)}
        className="flex items-center gap-1.5 text-[11px] font-semibold text-muted-foreground hover:text-foreground"
      >
        <SlidersHorizontal className="h-3 w-3" />
        Advanced
        <ChevronDown className={cn('h-3 w-3 transition-transform', showAdvanced && 'rotate-180')} />
      </button>
      {showAdvanced && (
        <div className="space-y-1 rounded-2xl border border-white/5 bg-card/60 p-3 text-[11px] shadow-[0_1px_0_0_hsl(var(--foreground)/0.04)_inset,0_1px_2px_0_rgba(0,0,0,0.3)]">
          <Row label="Margin (buy)" value={preview ? inr(buyMargin, 0) : '—'} />
          <Row label="Margin (sell)" value={preview ? inr(sellMargin, 0) : '—'} />
          <Row label="Est. charges" value={preview ? inr(preview.buy.charges, 2) : '—'} />
          <Row label="Tick" value={String(tick)} />
          <Row label="Lot size" value={String(inst?.lotSize ?? 0)} />
        </div>
      )}

      {/* Push Buy/Sell to the bottom of the rail so there's never empty space. */}
      <div className="mt-auto space-y-2 pt-2">
        {buySellRow}
        {!marketOpen && (
          <p className="text-center text-[10px] text-warning" role="status">
            Market closed. Orders wait for the next open.
          </p>
        )}
        {tradingKill && (
          <p className="text-center text-[10px] text-warning" role="status">
            Trading paused by admin
          </p>
        )}
      </div>
    </div>
  );
}

function Row({ label, value, tone }: { label: string; value: string; tone?: 'gain' | 'loss' }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="text-muted-foreground">{label}</span>
      <span className={cn(
        'font-mono font-semibold tabular-nums',
        tone === 'gain' ? 'text-gain' : tone === 'loss' ? 'text-loss' : 'text-foreground',
      )}>{value}</span>
    </div>
  );
}
