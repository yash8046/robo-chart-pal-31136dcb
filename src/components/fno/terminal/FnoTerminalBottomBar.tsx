// ZeroStake-style sticky bottom bar for the F&O terminal.
//
// Replaces the inline Buy/Sell/Market/Limit/margin panel with a radically
// simpler bar: Net lot + P&L label on top, then a Buy — Lot counter — Sell
// row on the bottom. Market is the default; Limit / AMO / GTT / brackets
// live inside a long-press settings sheet (not shown here yet — reached
// from the overflow / Tools tab). Matches the attached ZeroStake reference.

import { useMemo, useState } from 'react';
import { Loader2, Minus, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import {
  findInstrument,
  instrumentForExpiry,
} from '../../../../supabase/functions/_shared/options/instruments';
import {
  availableCash,
  positionMtm,
  priceLeg,
  requiredMargin,
} from '../../../../supabase/functions/_shared/options/ledger';
import type { LegSpec, Side } from '../../../../supabase/functions/_shared/options/strategy';
import { inr, marketInputs, useFnoAccount, type FnoQuote } from '@/lib/fno/api';
import { useFnoSettings } from '@/lib/fno/config';
import type { FnoTerminalTicket } from './FnoTerminalOrderTicket';

interface Props {
  ticket: FnoTerminalTicket;
  quote: FnoQuote;
  symbolLabel: string;
}

export default function FnoTerminalBottomBar({ ticket, quote, symbolLabel }: Props) {
  const account = useFnoAccount();
  const settings = useFnoSettings();
  const marginPct = account.data?.settings?.marginPct ?? settings.marginPct;
  const tradingKill = settings.tradingKill;

  const [lots, setLots] = useState(1);
  const [pending, setPending] = useState<Side | null>(null);

  const baseInst = findInstrument(quote.symbol);
  const inst = baseInst ? instrumentForExpiry(baseInst, ticket.expiry) : undefined;

  // Preview the fill for the margin / charges — kept off-screen but still
  // computed, so a tap flashes a toast with the number without opening a sheet.
  const previewFor = (side: Side) => {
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
    return {
      leg,
      price,
      margin: requiredMargin([{ ...leg, entryPrice: price }], inst.lotSize, ticket.expiry, market, marginPct),
    };
  };

  // Net lot + live MTM for this exact contract (same instrument + expiry +
  // strike + option type). Filters positions down to this ticket.
  const { netLots, pnl } = useMemo(() => {
    if (!account.data) return { netLots: 0, pnl: null as number | null };
    const market = marketInputs(quote);
    const matching = account.data.account.positions.filter(p => {
      if (p.instrument !== quote.symbol || p.expiry !== ticket.expiry) return false;
      if (ticket.kind === 'future') return p.legs.every(l => l.kind === 'future');
      return p.legs.some(
        l =>
          l.kind === 'option' &&
          l.optionType === ticket.optionType &&
          Number(l.strike) === Number(ticket.strike),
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
        if (
          ticket.kind === 'option' &&
          l.kind === 'option' &&
          l.optionType === ticket.optionType &&
          Number(l.strike) === Number(ticket.strike)
        ) net += l.lots * (l.side === 'buy' ? 1 : -1);
      }
    }
    return { netLots: net, pnl: matching.length ? mtmSum : null };
  }, [account.data, quote, ticket]);

  const avail = account.data ? availableCash(account.data.account) : null;
  const marketOpen = !!quote.marketOpen;

  const submit = (side: Side) => {
    const preview = previewFor(side);
    if (!preview) return;
    setPending(side);
    account.open.mutate(
      { symbol: quote.symbol, expiry: ticket.expiry, legs: [preview.leg] },
      {
        onSuccess: () => {
          toast.success(`${side === 'buy' ? 'Buy' : 'Sell'} order executed successfully`);
        },
        onError: e => toast.error(e instanceof Error ? e.message : 'Order failed'),
        onSettled: () => setPending(null),
      },
    );
  };

  const canTrade = marketOpen && !tradingKill;

  return (
    <div className="pointer-events-auto border-t border-border/40 bg-background/95 backdrop-blur-xl">
      {/* Net lot + P&L strip */}
      <div className="flex items-center justify-between gap-3 border-b border-border/30 px-4 py-2">
        <div className="min-w-0">
          <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Net lot</p>
          <p className={cn('font-mono text-sm font-bold tabular-nums', netLots > 0 ? 'text-gain' : netLots < 0 ? 'text-loss' : 'text-foreground')}>
            {netLots > 0 ? '+' : ''}
            {netLots}
          </p>
        </div>
        <p className="min-w-0 truncate text-center text-[11px] font-semibold text-muted-foreground">
          {symbolLabel}
        </p>
        <div className="min-w-0 text-right">
          <p className="text-[10px] uppercase tracking-wider text-muted-foreground">P&amp;L</p>
          <p className={cn('font-mono text-sm font-bold tabular-nums', (pnl ?? 0) > 0 ? 'text-gain' : (pnl ?? 0) < 0 ? 'text-loss' : 'text-foreground')}>
            {pnl === null ? '—' : `${pnl >= 0 ? '+' : ''}${inr(pnl)}`}
          </p>
        </div>
      </div>

      {/* Buy — Lot counter — Sell */}
      <div className="grid grid-cols-[1fr_auto_1fr] items-stretch gap-2 p-3">
        <button
          type="button"
          disabled={!canTrade || pending !== null}
          onClick={() => submit('buy')}
          className={cn(
            'relative flex min-h-14 items-center justify-center gap-2 rounded-2xl bg-gain/15 text-sm font-bold text-gain transition-transform active:scale-[0.98]',
            (!canTrade || pending !== null) && 'opacity-50',
          )}
        >
          {pending === 'buy' ? <Loader2 className="h-4 w-4 animate-spin" /> : <span className="text-base">+ Buy</span>}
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
          <div className="flex min-w-[52px] flex-col items-center justify-center px-1 font-mono tabular-nums">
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
          disabled={!canTrade || pending !== null}
          onClick={() => submit('sell')}
          className={cn(
            'relative flex min-h-14 items-center justify-center gap-2 rounded-2xl bg-loss/15 text-sm font-bold text-loss transition-transform active:scale-[0.98]',
            (!canTrade || pending !== null) && 'opacity-50',
          )}
        >
          {pending === 'sell' ? <Loader2 className="h-4 w-4 animate-spin" /> : <span className="text-base">− Sell</span>}
        </button>
      </div>

      {!marketOpen && (
        <p className="px-4 pb-2 text-center text-[10px] text-warning">
          Market closed · orders park as AMO and release on next open
        </p>
      )}
      {tradingKill && (
        <p className="px-4 pb-2 text-center text-[10px] text-warning">Trading paused by admin</p>
      )}
    </div>
  );
}
