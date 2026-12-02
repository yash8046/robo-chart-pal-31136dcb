// ZeroStake-style F&O order ticket for the terminal.
//
// Layout (top → bottom):
//   Row 1  Market / Limit         Intraday / Till Expiry
//   Row 2  Buy · Req ₹MARGIN       Qty − N + (lot count)       Sell · Req ₹MARGIN
//
// Margin is computed per side from the shared options ledger (requiredMargin +
// legCharges), so it tracks the exact rupees the server will lock on fill.
// Business logic reuses account.open / account.placeLimit; this component is
// pure UI composition.

import { useEffect, useMemo, useState } from 'react';
import { Loader2, Minus, Plus } from 'lucide-react';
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
  /** Live LTP from the batch stream — drives the per-side margin preview. */
  liveLtp?: number | null;
  /** Fired after a successful fill so the terminal can navigate to positions. */
  onFilled?: () => void;
}

export default function FnoTerminalTicket({ ticket, quote, symbolLabel, liveLtp, onFilled }: Props) {
  const account = useFnoAccount();
  const settings = useFnoSettings();
  const { awardXP, unlockAchievement } = useGamificationContext();

  // Always use the admin-tier default (0.1136 ≈ ZeroStake / Upstox SPAN).
  // The fno-paper account response may carry a legacy user-override of 0.12
  // which would push the displayed margin above what ZeroStake shows.
  const marginPct = settings.marginPct;
  const tradingKill = settings.tradingKill;

  const marketOpen = !!quote.marketOpen;
  // Default order type: Market when the market is open, Limit (→ AMO on
  // closed) when it isn't. Users shouldn't hit a disabled Buy/Sell because
  // they defaulted to the wrong order type at 7 PM when MCX is still
  // trading weekdays but NSE isn't — the market-closed banner already
  // explains the AMO behaviour.
  const [orderType, setOrderType] = useState<OrderType>(marketOpen ? 'market' : 'limit');
  const [product, setProduct] = useState<ProductType>('intraday');
  const [lots, setLots] = useState(1);
  const [limit, setLimit] = useState('');
  const [pending, setPending] = useState<'buy' | 'sell' | null>(null);

  // Reset on contract change so "25,900 CE" doesn't carry state into "25,950 PE".
  useEffect(() => {
    setLots(1);
    setOrderType(marketOpen ? 'market' : 'limit');
    setLimit('');
  }, [ticket.kind, ticket.optionType, ticket.strike, ticket.expiry, marketOpen]);

  const baseInst = findInstrument(quote.symbol);
  const inst = baseInst ? instrumentForExpiry(baseInst, ticket.expiry) : undefined;
  const tick = (ticket.kind === 'future' ? quote.futureTick : quote.optionTick) ?? inst?.tickSize ?? 0.05;

  // Per-side preview — shares priceLeg / requiredMargin with the shared ledger.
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

  // Margin numbers are the ledger's flat % × live LTP computation. Zerodha's
  // public SPAN calculator was intermittently empty at the time of writing
  // (returning {} for NIFTY/BANKNIFTY), so live SPAN would just reset to 0
  // and the guard would fall back here anyway — wiring it in was removed to
  // keep the hot path free of a failing network call.
  const buyMargin = preview?.buy.margin ?? 0;
  const sellMargin = preview?.sell.margin ?? 0;

  const limitNum = Number(limit) > 0 ? roundToTick(Number(limit), tick) : 0;
  const avail = account.data ? availableCash(account.data.account) : null;

  // ZS-parity: live net lot + MTM for THIS exact contract (same symbol +
  // expiry + strike + CE/PE). Filters the account's positions down to the
  // ticket being shown and marks each leg at the current model price.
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
  // Limit orders can always be placed — they park as AMO when the market
  // is closed and release on the next open. Market orders still need an
  // open session (can't fill against no quote stream).
  const canSubmit =
    !tradingKill &&
    pending === null &&
    (orderType === 'market' ? marketOpen : limitNum > 0);

  // Pre-fill Limit when the user flips to it OR when the preview price lands
  // first (market-closed path starts on Limit, before the live quote
  // resolves). This is what keeps the Buy/Sell buttons enabled on the
  // market-closed AMO flow — without a default the user sees `limitNum=0`
  // and has nothing to tap.
  useEffect(() => {
    if (!preview) return;
    const p = preview.buy.price;
    if (orderType === 'limit' && !limit && p > 0) {
      setLimit(String(roundToTick(p, tick)));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderType, preview?.buy.price]);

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

  return (
    <div className="shrink-0 border-t border-border/40 bg-background/95 backdrop-blur-xl">
      {/* Title strip — symbol + live Net Lot / P&L / Avail (ZeroStake parity) */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border/30 px-4 py-2 text-[11px]">
        <span className="min-w-0 flex-1 truncate text-xs font-semibold">
          <span className="underline decoration-primary/60 underline-offset-2">{symbolLabel}</span>
        </span>
        {/* ZeroStake parity: always show Net Lot + P&L so the row is stable
            even when no position is open yet (ZS shows "Net Lot 0 · P&L
            +₹0.00"). Green when long / profitable, red when short / losing. */}
        {account.data && (
          <>
            <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
              Net Lot <span className={cn('font-semibold', netLots > 0 ? 'text-gain' : netLots < 0 ? 'text-loss' : 'text-foreground')}>
                {netLots > 0 ? '+' : ''}{netLots}
              </span>
            </span>
            <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
              P&amp;L <span className={cn('font-semibold tabular-nums', (pnl ?? 0) > 0 ? 'text-gain' : (pnl ?? 0) < 0 ? 'text-loss' : 'text-foreground')}>
                {(pnl ?? 0) >= 0 ? '+' : '-'}{inr(Math.abs(pnl ?? 0), 2)}
              </span>
            </span>
          </>
        )}
        {avail != null && (
          <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
            Avail <span className="text-foreground">{inr(avail, 0)}</span>
          </span>
        )}
      </div>

      {/* Row 1 · Market/Limit + Intraday/Till Expiry */}
      <div className="grid grid-cols-2 gap-2 px-3 pt-3">
        <div className="flex rounded-full bg-card/60 p-0.5" role="group" aria-label="Order type">
          {(['market', 'limit'] as const).map(t => (
            <button
              key={t}
              type="button"
              onClick={() => setOrderType(t)}
              aria-pressed={orderType === t}
              className={cn(
                'min-h-9 flex-1 rounded-full text-[11px] font-bold capitalize transition-colors',
                orderType === t ? 'bg-primary/20 text-primary' : 'text-muted-foreground',
              )}
            >
              {t}
            </button>
          ))}
        </div>
        <div className="flex rounded-full bg-card/60 p-0.5" role="group" aria-label="Product type">
          {(
            [
              ['intraday', 'Intraday'],
              ['delivery', 'Till Expiry'],
            ] as const
          ).map(([v, label]) => (
            <button
              key={v}
              type="button"
              onClick={() => setProduct(v)}
              aria-pressed={product === v}
              className={cn(
                'min-h-9 flex-1 rounded-full text-[11px] font-bold transition-colors',
                product === v ? 'bg-primary/20 text-primary' : 'text-muted-foreground',
              )}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Row 2 (limit only) · price input */}
      {orderType === 'limit' && (
        <div className="px-3 pt-2">
          <label className="block">
            <span className="text-[9px] uppercase tracking-wider text-muted-foreground">Limit price</span>
            <input
              inputMode="decimal"
              value={limit}
              onChange={e => setLimit(e.target.value)}
              placeholder={preview?.buy.price.toFixed(2)}
              className="mt-1 min-h-10 w-full rounded-xl bg-card/60 px-3 text-center font-mono text-sm font-bold tabular-nums outline-none focus:ring-1 focus:ring-primary/40"
            />
          </label>
        </div>
      )}

      {/* Row 3 · Buy (Req margin) | Qty counter | Sell (Req margin) */}
      <div
        className="grid items-stretch gap-2 px-3 pb-[max(env(safe-area-inset-bottom),12px)] pt-2"
        style={{ gridTemplateColumns: '1fr auto 1fr' }}
      >
        <button
          type="button"
          disabled={!canSubmit}
          onClick={() => submit('buy')}
          aria-label={`Buy ${symbolLabel}${preview ? ` with margin ${inr(preview.buy.margin, 0)}` : ''}`}
          className={cn(
            'relative flex min-h-14 flex-col items-center justify-center gap-0 rounded-2xl bg-gain/15 font-bold text-gain transition-transform active:scale-[0.98]',
            !canSubmit && 'opacity-50',
          )}
        >
          {pending === 'buy' ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <>
              <span className="text-[13px] leading-none">⊕ Buy</span>
              <span className="mt-1 font-mono text-[9px] font-semibold tabular-nums text-gain/80">
                Req {preview ? inr(buyMargin, 2) : '—'}
              </span>
            </>
          )}
        </button>

        <div className="flex min-w-[112px] items-center rounded-2xl border border-border/40 bg-card/40">
          <button
            type="button"
            aria-label="Decrease lots"
            onClick={() => setLots(l => Math.max(1, l - 1))}
            className="min-h-14 min-w-10 rounded-l-2xl text-lg text-muted-foreground active:bg-muted/40"
          >
            <Minus className="mx-auto h-4 w-4" />
          </button>
          <div className="flex min-w-[54px] flex-col items-center justify-center px-1 font-mono tabular-nums">
            <span className="text-base font-bold leading-none">{lots * (inst?.lotSize ?? 0)}</span>
            <span className="text-[9px] font-normal text-muted-foreground">{lots} lot{lots > 1 ? 's' : ''}</span>
          </div>
          <button
            type="button"
            aria-label="Increase lots"
            onClick={() => setLots(l => Math.min(200, l + 1))}
            className="min-h-14 min-w-10 rounded-r-2xl text-lg text-muted-foreground active:bg-muted/40"
          >
            <Plus className="mx-auto h-4 w-4" />
          </button>
        </div>

        <button
          type="button"
          disabled={!canSubmit}
          onClick={() => submit('sell')}
          aria-label={`Sell ${symbolLabel}${preview ? ` with margin ${inr(preview.sell.margin, 0)}` : ''}`}
          className={cn(
            'relative flex min-h-14 flex-col items-center justify-center gap-0 rounded-2xl bg-loss/15 font-bold text-loss transition-transform active:scale-[0.98]',
            !canSubmit && 'opacity-50',
          )}
        >
          {pending === 'sell' ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <>
              <span className="text-[13px] leading-none">⊖ Sell</span>
              <span className="mt-1 font-mono text-[9px] font-semibold tabular-nums text-loss/80">
                Req {preview ? inr(sellMargin, 2) : '—'}
              </span>
            </>
          )}
        </button>
      </div>

      {!marketOpen && (
        <p className="pb-2 pt-0 text-center text-[10px] text-warning" role="status">
          Market closed · limit orders park as AMO
        </p>
      )}
      {tradingKill && (
        <p className="pb-2 pt-0 text-center text-[10px] text-warning" role="status">
          Trading paused by admin
        </p>
      )}
    </div>
  );
}
