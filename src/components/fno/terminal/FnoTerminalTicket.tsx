// F&O order ticket. Renders in two layouts:
//
//   layout="bottom" (mobile) — compact 2-row ticket pinned under the chart:
//     Row 1  Market/Limit  |  Intraday/Till expiry       (toggle group)
//     Row 2  [limit input, only when Limit selected]
//     Row 3  Buy   |   Qty − N +   |   Sell              (prominent CTAs)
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
import { ChevronDown, Loader2, Minus, Plus, SlidersHorizontal } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import {
  findInstrument,
  instrumentForExpiry,
} from '../../../../supabase/functions/_shared/options/instruments';
import {
  availableCash,
  legCharges,
  positionMtm,
  priceLeg,
  requiredMargin,
} from '../../../../supabase/functions/_shared/options/ledger';
import { roundToTick } from '../../../../supabase/functions/_shared/options/orders';
import type { LegSpec } from '../../../../supabase/functions/_shared/options/strategy';
import { inr, marketInputs, useFnoAccount, type FnoQuote } from '@/lib/fno/api';
import { useFnoSettings } from '@/lib/fno/config';
import { useGamificationContext } from '@/contexts/GamificationContext';
import type { FnoTerminalTicket as TicketPayload } from './FnoTerminalOrderTicket';

type OrderType = 'market' | 'limit';
type ProductType = 'intraday' | 'delivery';

interface Props {
  ticket: TicketPayload;
  quote: FnoQuote;
  symbolLabel: string;
  liveLtp?: number | null;
  onFilled?: () => void;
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

  const marginPct = settings.marginPct;
  const tradingKill = settings.tradingKill;

  const marketOpen = !!quote.marketOpen;
  const [orderType, setOrderType] = useState<OrderType>(marketOpen ? 'market' : 'limit');
  const [product, setProduct] = useState<ProductType>('intraday');
  const [lots, setLots] = useState(1);
  const [limit, setLimit] = useState('');
  const [pending, setPending] = useState<'buy' | 'sell' | null>(null);
  const [showAdvanced, setShowAdvanced] = useState(false);

  useEffect(() => {
    setLots(1);
    setOrderType(marketOpen ? 'market' : 'limit');
    setLimit('');
  }, [ticket.kind, ticket.optionType, ticket.strike, ticket.expiry, marketOpen]);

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

  const buyMargin = preview?.buy.margin ?? 0;
  const sellMargin = preview?.sell.margin ?? 0;

  const limitNum = Number(limit) > 0 ? roundToTick(Number(limit), tick) : 0;
  const avail = account.data ? availableCash(account.data.account) : null;

  const { netLots, pnl } = useMemo(() => {
    if (!account.data) return { netLots: 0, pnl: null as number | null };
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
      const marks = pos.legs.map(l => priceLeg(l, specInst, pos.expiry, market));
      const m = positionMtm(pos, marks);
      if (m !== null) mtmSum += m;
      for (const l of pos.legs) {
        if (ticket.kind === 'future' && l.kind === 'future') net += l.lots * (l.side === 'buy' ? 1 : -1);
        if (ticket.kind === 'option' && l.kind === 'option' && l.optionType === ticket.optionType && Number(l.strike) === Number(ticket.strike)) {
          net += l.lots * (l.side === 'buy' ? 1 : -1);
        }
      }
    }
    return { netLots: net, pnl: matching.length ? mtmSum : null };
  }, [account.data, quote, ticket]);

  const canSubmit =
    !tradingKill &&
    pending === null &&
    (orderType === 'market' ? marketOpen : limitNum > 0);

  useEffect(() => {
    if (!preview) return;
    const p = preview.buy.price;
    if (orderType === 'limit' && !limit && p > 0) {
      setLimit(String(roundToTick(p, tick)));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderType, preview?.buy.price]);

  // Estimated order value — shown as a thin line without filler copy.
  const orderValue = useMemo(() => {
    if (!preview || !inst) return null;
    const unit = lots * inst.lotSize;
    const px = orderType === 'limit' && limitNum > 0 ? limitNum : preview.buy.price;
    return px * unit;
  }, [preview, inst, lots, orderType, limitNum]);

  const submit = (side: 'buy' | 'sell') => {
    if (!preview) return;
    setPending(side);
    const base = { symbol: quote.symbol, expiry: ticket.expiry };
    const leg = preview[side].leg;
    const done = () => {
      toast.success(`${side === 'buy' ? 'Buy' : 'Sell'} order executed successfully`);
      awardXP('FNO_TRADE').catch(() => {});
      unlockAchievement('fno_first_trade').catch(() => {});
      onFilled?.();
      setPending(null);
    };
    const fail = (e: unknown) => {
      toast.error(e instanceof Error ? e.message : 'Order failed');
      setPending(null);
    };
    if (orderType === 'market') {
      account.open.mutate({ ...base, legs: [leg] }, { onSuccess: done, onError: fail });
      return;
    }
    account.placeLimit.mutate(
      { ...base, leg, limitPrice: limitNum, timeInForce: 'DAY', amo: !marketOpen },
      { onSuccess: done, onError: fail },
    );
  };

  // Buy / Sell row. Solid green / red, nothing else inside — the required
  // margin and estimated order value live on a single line above this block,
  // so the CTA stays pure. The quantity stepper is its own row above.
  const buySellRow = (
    <div className="grid grid-cols-2 gap-2">
      <button
        type="button"
        disabled={!canSubmit}
        onClick={() => submit('buy')}
        aria-label={`Buy ${symbolLabel}${preview ? ` with margin ${inr(preview.buy.margin, 0)}` : ''}`}
        className={cn(
          'flex min-h-12 items-center justify-center rounded-md bg-gain text-[14px] font-semibold tracking-wide text-white transition-colors active:bg-gain/90',
          !canSubmit && 'opacity-40',
        )}
      >
        {pending === 'buy' ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Buy'}
      </button>
      <button
        type="button"
        disabled={!canSubmit}
        onClick={() => submit('sell')}
        aria-label={`Sell ${symbolLabel}${preview ? ` with margin ${inr(preview.sell.margin, 0)}` : ''}`}
        className={cn(
          'flex min-h-12 items-center justify-center rounded-md bg-loss text-[14px] font-semibold tracking-wide text-white transition-colors active:bg-loss/90',
          !canSubmit && 'opacity-40',
        )}
      >
        {pending === 'sell' ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Sell'}
      </button>
    </div>
  );

  // Quantity stepper — own row, full width, tap targets 44×44. The number is
  // the contract-unit count (lots × lotSize); "N lot(s)" is a hint, not a
  // separate row.
  const qtyRow = (
    <div className="flex items-center justify-between gap-2">
      <button
        type="button"
        aria-label="Decrease lots"
        onClick={() => setLots(l => Math.max(1, l - 1))}
        className="flex min-h-11 min-w-11 items-center justify-center text-muted-foreground transition-colors hover:text-foreground"
      >
        <Minus className="h-4 w-4" />
      </button>
      <div className="flex flex-col items-center font-mono tabular-nums leading-none">
        <span className="text-[17px] font-semibold text-foreground">{lots * (inst?.lotSize ?? 0)}</span>
        <span className="mt-1 text-[10px] font-normal text-muted-foreground">
          {lots} lot{lots > 1 ? 's' : ''}
        </span>
      </div>
      <button
        type="button"
        aria-label="Increase lots"
        onClick={() => setLots(l => Math.min(200, l + 1))}
        className="flex min-h-11 min-w-11 items-center justify-center text-muted-foreground transition-colors hover:text-foreground"
      >
        <Plus className="h-4 w-4" />
      </button>
    </div>
  );

  const typeTogglePair = (
    <>
      <div className="flex border-b border-border/50" role="group" aria-label="Order type">
        <SegItem active={orderType === 'market'} onClick={() => setOrderType('market')}>Market</SegItem>
        <SegItem active={orderType === 'limit'} onClick={() => setOrderType('limit')}>Limit</SegItem>
      </div>
      <div className="flex border-b border-border/50" role="group" aria-label="Product type">
        <SegItem active={product === 'intraday'} onClick={() => setProduct('intraday')} ariaLabel="Intraday">Intraday</SegItem>
        <SegItem active={product === 'delivery'} onClick={() => setProduct('delivery')} ariaLabel="Till expiry">Till expiry</SegItem>
      </div>
    </>
  );

  const limitRow = orderType === 'limit' ? (
    <label className="flex items-center gap-3">
      <span className="text-[11px] font-medium text-muted-foreground">Limit</span>
      <input
        inputMode="decimal"
        value={limit}
        onChange={e => setLimit(e.target.value)}
        placeholder={preview?.buy.price.toFixed(2)}
        className="min-h-10 flex-1 border-b border-border/60 bg-transparent text-right font-mono text-[15px] font-semibold tabular-nums outline-none focus:border-[color:hsl(var(--primary))]"
      />
    </label>
  ) : null;

  // ── BOTTOM (mobile) layout ──────────────────────────────────────────────
  // One continuous surface, hairline rules between rows (not boxed cards).
  // Order of information: order type → product → [limit price if Limit] →
  // quantity → one-line req summary → Buy / Sell. The symbol + LTP live in
  // the top header, so nothing is repeated here.
  if (layout === 'bottom') {
    return (
      <div className="shrink-0 border-t border-border/60 bg-background">
        <div className="grid grid-cols-2 gap-x-3 px-3" role="group" aria-label="Order settings">
          {typeTogglePair}
        </div>

        {/* Limit price — shown only for Limit orders. Kept out of DOM when
         *  Market is active so the qty row sits right under the segmented
         *  controls; the few px of layout shift on toggle is intentional and
         *  gives a visible confirmation that Limit was selected. */}
        {orderType === 'limit' && <div className="px-3 pt-2">{limitRow}</div>}

        <div className="px-3 pt-2">{qtyRow}</div>

        {/* Req. margin (both sides) + estimated value — single compact line. */}
        <div className="flex items-baseline justify-between gap-3 border-t border-border/40 px-3 pt-2 text-[11px] text-muted-foreground">
          <span className="flex items-baseline gap-2">
            <span>Req</span>
            <span className="font-mono tabular-nums text-foreground">
              {preview ? inr(buyMargin, 0) : '—'}
            </span>
            <span className="opacity-60">/</span>
            <span className="font-mono tabular-nums text-foreground">
              {preview ? inr(sellMargin, 0) : '—'}
            </span>
          </span>
          {orderValue != null && (
            <span className="flex items-baseline gap-2">
              <span>Value</span>
              <span className="font-mono tabular-nums text-foreground">{inr(orderValue, 0)}</span>
            </span>
          )}
        </div>

        <div className="px-3 pb-[max(env(safe-area-inset-bottom),12px)] pt-2">
          {buySellRow}
        </div>

        {!marketOpen && (
          <p className="pb-2 text-center text-[10px] text-warning" role="status">
            Market closed · limit orders park as AMO
          </p>
        )}
        {tradingKill && (
          <p className="pb-2 text-center text-[10px] text-warning" role="status">
            Trading paused by admin
          </p>
        )}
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
            <div className="flex rounded-md border border-border/60 bg-card p-0.5">
              {(['futures', 'options'] as const).map(k => (
                <button
                  key={k}
                  type="button"
                  aria-pressed={kind === k}
                  onClick={() => onKindChange(k)}
                  className={cn(
                    'min-h-9 rounded-sm px-3 text-[11px] font-bold uppercase tracking-wider',
                    kind === k ? 'bg-primary/15 text-primary' : 'text-muted-foreground',
                  )}
                >
                  {k === 'futures' ? 'FUT' : 'OPT'}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={onOpenExpiry}
              className="flex min-h-9 items-center justify-between gap-2 rounded-md border border-border/60 bg-card px-3"
            >
              <span className="text-[9px] uppercase tracking-wider text-muted-foreground">Expiry</span>
              <span className="font-mono text-xs font-semibold tabular-nums">{expiryLabel ?? '—'}</span>
              <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
            </button>
          </div>
        )}

        {kind === 'options' && onTicketSideChange && (
          <div className="grid grid-cols-[1fr_1fr] gap-2">
            <div className="flex rounded-md border border-border/60 bg-card p-0.5">
              {(['CE', 'PE'] as const).map(s => (
                <button
                  key={s}
                  type="button"
                  aria-pressed={ticketSide === s}
                  onClick={() => onTicketSideChange(s)}
                  className={cn(
                    'min-h-9 flex-1 rounded-sm text-[11px] font-bold tabular-nums transition-colors',
                    ticketSide === s
                      ? s === 'CE' ? 'bg-gain/10 text-gain' : 'bg-loss/10 text-loss'
                      : 'text-muted-foreground',
                  )}
                >
                  {s}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={onOpenStrike}
              className="flex min-h-9 items-center justify-between gap-2 rounded-md border border-border/60 bg-card px-3"
            >
              <span className="text-[9px] uppercase tracking-wider text-muted-foreground">Strike</span>
              <span className="font-mono text-xs font-semibold tabular-nums">{strike ?? '—'}</span>
              <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
            </button>
          </div>
        )}
      </div>

      <div className="h-px shrink-0 bg-border/60" />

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
        <div className="space-y-1 rounded-md border border-border/60 bg-card p-3 text-[11px]">
          <Row label="Margin (buy)" value={preview ? inr(buyMargin, 0) : '—'} />
          <Row label="Margin (sell)" value={preview ? inr(sellMargin, 0) : '—'} />
          <Row label="Est. charges" value={preview ? inr(preview.buy.charges, 2) : '—'} />
          <Row label="Tick" value={String(tick)} />
          <Row label="Lot size" value={String(inst?.lotSize ?? 0)} />
        </div>
      )}

      {/* Push Buy/Sell to the bottom of the rail so there's never empty space. */}
      <div className="mt-auto space-y-2 pt-2">
        {qtyRow}
        {buySellRow}
        {!marketOpen && (
          <p className="text-center text-[10px] text-warning" role="status">
            Market closed · limit orders park as AMO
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

// Flat segmented item — no fill tint on active, 2-px accent underline on
// the active item, muted text on the inactive. Hoisted to module scope so
// React keeps the DOM node across the parent's quote-tick re-renders
// (defining it inline would create a new component type every render and
// remount every button).
function SegItem({ active, onClick, children, ariaLabel }: { active: boolean; onClick: () => void; children: React.ReactNode; ariaLabel?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      aria-label={ariaLabel}
      className={cn(
        'relative min-h-9 flex-1 text-[12px] font-medium transition-colors',
        active ? 'text-foreground' : 'text-muted-foreground',
      )}
    >
      {children}
      {active && (
        <span
          className="pointer-events-none absolute inset-x-3 -bottom-px h-px bg-[color:hsl(var(--primary))]"
          aria-hidden
        />
      )}
    </button>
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
