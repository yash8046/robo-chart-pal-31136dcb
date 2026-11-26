// Inline Buy/Sell order ticket for the F&O terminal. Sits directly below the
// chart so users can submit without leaving the trading view. Reuses the
// SAME business logic as FnoTradeSheet (requiredMargin, legCharges, etc.) —
// this component is UI composition only.

import { useEffect, useMemo, useState } from 'react';
import { Info, Loader2, Minus, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  findInstrument,
  instrumentForExpiry,
} from '../../../../supabase/functions/_shared/options/instruments';
import {
  availableCash,
  legCharges,
  priceLeg,
  requiredMargin,
} from '../../../../supabase/functions/_shared/options/ledger';
import { roundToTick } from '../../../../supabase/functions/_shared/options/orders';
import type { LegSpec, Side } from '../../../../supabase/functions/_shared/options/strategy';
import { inr, marketInputs, useFnoAccount, type FnoQuote } from '@/lib/fno/api';
import { useFnoSettings } from '@/lib/fno/config';
import { useGamificationContext } from '@/contexts/GamificationContext';

type OrderType = 'market' | 'limit';

export interface FnoTerminalTicket {
  kind: 'option' | 'future';
  optionType?: 'CE' | 'PE';
  strike?: number;
  expiry: string;
}

interface Props {
  ticket: FnoTerminalTicket;
  quote: FnoQuote;
  symbolLabel: string;
  /** Called after a successful fill so the terminal can refetch positions / show toast. */
  onFilled?: () => void;
}

export default function FnoTerminalOrderTicket({ ticket, quote, symbolLabel, onFilled }: Props) {
  const account = useFnoAccount();
  const settings = useFnoSettings();
  const { awardXP, unlockAchievement } = useGamificationContext();

  const marginPct = account.data?.settings?.marginPct ?? settings.marginPct;
  const tradingKill = settings.tradingKill;

  const [side, setSide] = useState<Side>('buy');
  const [lots, setLots] = useState(1);
  const [orderType, setOrderType] = useState<OrderType>('market');
  const [limit, setLimit] = useState('');

  // Reset state when the contract (strike/expiry/kind) changes so an open
  // ticket for 25900 CE does not carry over to 25950 PE accidentally.
  useEffect(() => {
    setSide('buy');
    setLots(1);
    setOrderType('market');
    setLimit('');
  }, [ticket.kind, ticket.optionType, ticket.strike, ticket.expiry]);

  const baseInst = findInstrument(quote.symbol);
  const inst = baseInst ? instrumentForExpiry(baseInst, ticket.expiry) : undefined;

  const preview = useMemo(() => {
    if (!inst) return null;
    const market = marketInputs(quote);
    const leg: LegSpec = {
      kind: ticket.kind,
      optionType: ticket.optionType,
      strike: ticket.strike,
      side,
      lots,
    };
    const price = priceLeg(leg, inst, ticket.expiry, market);
    const units = lots * inst.lotSize;
    return {
      leg,
      price,
      units,
      market,
      margin: requiredMargin([{ ...leg, entryPrice: price }], inst.lotSize, ticket.expiry, market, marginPct),
      charges: legCharges(ticket.kind, side, price, units),
    };
  }, [inst, quote, ticket, side, lots, marginPct]);

  // Pre-fill the limit price when the user flips to Limit — 0.5 % through for
  // buys, 0.5 % above for sells, just like FnoTradeSheet uses.
  useEffect(() => {
    if (!preview) return;
    const p = preview.price;
    const t = inst?.tickSize ?? 0.05;
    if (orderType === 'limit' && !limit) {
      setLimit(String(roundToTick(side === 'buy' ? p * 0.995 : p * 1.005, t)));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderType, side]);

  const tick = (ticket.kind === 'future' ? quote.futureTick : quote.optionTick) ?? inst?.tickSize ?? 0.05;
  const limitNum = Number(limit) > 0 ? roundToTick(Number(limit), tick) : 0;
  const avail = account.data ? availableCash(account.data.account) : null;
  const marketOpen = !!quote.marketOpen;
  const pending = account.open.isPending || account.placeLimit.isPending;

  const canSubmit =
    !tradingKill &&
    !pending &&
    (orderType === 'market' ? marketOpen : limitNum > 0);

  const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : 'Order failed');

  const submit = () => {
    if (!preview) return;
    const base = { symbol: quote.symbol, expiry: ticket.expiry };
    if (orderType === 'market') {
      account.open.mutate(
        { ...base, legs: [preview.leg] },
        {
          onSuccess: () => {
            toast.success(`${side === 'buy' ? 'Bought' : 'Sold'} ${lots} lot${lots > 1 ? 's' : ''} · ${symbolLabel}`);
            awardXP('FNO_TRADE').catch(() => {});
            unlockAchievement('fno_first_trade').catch(() => {});
            onFilled?.();
          },
          onError: fail,
        },
      );
      return;
    }
    account.placeLimit.mutate(
      { ...base, leg: preview.leg, limitPrice: limitNum, timeInForce: 'DAY', amo: !marketOpen },
      {
        onSuccess: () => {
          toast.success(`Limit ${side === 'buy' ? 'buy' : 'sell'} placed at ${limitNum.toFixed(2)}`);
          awardXP('FNO_TRADE').catch(() => {});
          onFilled?.();
        },
        onError: fail,
      },
    );
  };

  const totalCost =
    orderType === 'market'
      ? (preview?.margin ?? 0) + (preview?.charges ?? 0)
      : limitNum * (lots * (inst?.lotSize ?? 0)) + (preview?.charges ?? 0);
  const remaining = avail != null ? avail - totalCost : null;
  const insufficient = remaining != null && remaining < 0;

  return (
    <div className="space-y-2.5 rounded-2xl border border-border/40 bg-card/40 p-3">
      {/* Side + order type */}
      <div className="grid grid-cols-2 gap-2">
        <div className="flex rounded-full bg-background/60 p-0.5">
          {(['buy', 'sell'] as const).map(s => (
            <button
              key={s}
              type="button"
              onClick={() => setSide(s)}
              className={cn(
                'min-h-9 flex-1 rounded-full text-xs font-bold uppercase transition-colors',
                side === s
                  ? s === 'buy'
                    ? 'bg-gain text-white shadow-sm'
                    : 'bg-loss text-white shadow-sm'
                  : 'text-muted-foreground',
              )}
            >
              {s}
            </button>
          ))}
        </div>
        <div className="flex rounded-full bg-background/60 p-0.5">
          {(['market', 'limit'] as const).map(t => (
            <button
              key={t}
              type="button"
              onClick={() => setOrderType(t)}
              className={cn(
                'min-h-9 flex-1 rounded-full text-xs font-bold capitalize transition-colors',
                orderType === t ? 'bg-primary/20 text-primary' : 'text-muted-foreground',
              )}
            >
              {t}
            </button>
          ))}
        </div>
      </div>

      {/* Qty + limit price */}
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="text-[10px] uppercase tracking-wider text-muted-foreground">
            Quantity (Lots)
          </label>
          <div className="mt-1 flex items-center rounded-xl bg-background/60">
            <button
              type="button"
              aria-label="Decrease lots"
              onClick={() => setLots(l => Math.max(1, l - 1))}
              className="min-h-11 min-w-11 rounded-l-xl text-lg text-muted-foreground active:bg-muted/40"
            >
              <Minus className="mx-auto h-4 w-4" />
            </button>
            <input
              type="number"
              min={1}
              max={200}
              value={lots}
              onChange={e => {
                const n = Number(e.target.value);
                if (Number.isFinite(n) && n >= 1) setLots(Math.min(200, Math.floor(n)));
              }}
              className="min-h-11 w-full bg-transparent text-center font-mono text-base font-bold tabular-nums outline-none"
            />
            <button
              type="button"
              aria-label="Increase lots"
              onClick={() => setLots(l => Math.min(200, l + 1))}
              className="min-h-11 min-w-11 rounded-r-xl text-lg text-muted-foreground active:bg-muted/40"
            >
              <Plus className="mx-auto h-4 w-4" />
            </button>
          </div>
          <p className="mt-0.5 text-center text-[10px] text-muted-foreground">
            1 Lot = {inst?.lotSize ?? 0} Qty
          </p>
        </div>
        <div>
          <label className="text-[10px] uppercase tracking-wider text-muted-foreground">
            {orderType === 'limit' ? 'Limit Price' : 'Market Price'}
          </label>
          {orderType === 'limit' ? (
            <Input
              inputMode="decimal"
              value={limit}
              onChange={e => setLimit(e.target.value)}
              placeholder={preview?.price.toFixed(2)}
              className="mt-1 min-h-11 rounded-xl bg-background/60 text-center font-mono text-base font-bold tabular-nums"
            />
          ) : (
            <div className="mt-1 flex min-h-11 items-center justify-center rounded-xl bg-background/60 font-mono text-base font-bold tabular-nums">
              ₹{preview?.price.toFixed(2) ?? '—'}
            </div>
          )}
          <p className="mt-0.5 text-center text-[10px] text-muted-foreground">
            {orderType === 'limit' ? `Tick ${tick}` : 'live model price'}
          </p>
        </div>
      </div>

      {/* Cost breakdown */}
      <div className="grid grid-cols-3 gap-2 border-y border-border/30 py-2.5">
        <Cell label="Margin Req" value={preview ? inr(preview.margin, 0) : '—'} />
        <Cell label="Est. Charges" value={preview ? inr(preview.charges, 2) : '—'} />
        <Cell
          label="Virtual Balance"
          value={avail != null ? inr(avail, 0) : '—'}
          tone={insufficient ? 'loss' : undefined}
        />
      </div>

      {/* Big CTA — Buy green, Sell red */}
      <button
        type="button"
        disabled={!canSubmit}
        onClick={submit}
        className={cn(
          'relative flex min-h-14 w-full items-center justify-center gap-2 overflow-hidden rounded-2xl font-bold text-white transition-transform active:scale-[0.98]',
          side === 'buy'
            ? 'bg-gradient-to-r from-gain to-emerald-500 shadow-lg shadow-gain/20'
            : 'bg-gradient-to-r from-loss to-rose-500 shadow-lg shadow-loss/20',
          !canSubmit && 'opacity-50',
        )}
      >
        {pending && <Loader2 className="h-4 w-4 animate-spin" />}
        <span className="text-base">{side === 'buy' ? 'Buy' : 'Sell'}</span>
        {preview && (
          <span className="font-mono text-sm opacity-90">
            {orderType === 'limit' && limitNum > 0 ? `₹${limitNum.toFixed(2)}` : `₹${preview.price.toFixed(2)}`}
          </span>
        )}
      </button>

      {!marketOpen && (
        <p className="flex items-start gap-1.5 text-[10px] leading-snug text-warning">
          <Info className="mt-0.5 h-3 w-3 shrink-0" />
          Market closed — market orders disabled. Limit orders park as AMO and release on the next open.
        </p>
      )}
      {tradingKill && (
        <p className="text-[10px] text-warning">Trading paused by admin.</p>
      )}
      {insufficient && (
        <p className="text-[10px] text-loss">
          Not enough virtual balance. Lower lots or add funds from Account.
        </p>
      )}
    </div>
  );
}

function Cell({ label, value, tone }: { label: string; value: string; tone?: 'loss' }) {
  return (
    <div>
      <p className="truncate text-[9px] uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className={cn('mt-0.5 truncate font-mono text-xs font-bold tabular-nums', tone === 'loss' ? 'text-loss' : 'text-foreground')}>
        {value}
      </p>
    </div>
  );
}
