import { useEffect, useMemo, useState } from 'react';
import { Loader2, Minus, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { findInstrument } from '../../../supabase/functions/_shared/options/instruments';
import { atmStrike } from '../../../supabase/functions/_shared/options/chain';
import { availableCash, legCharges, priceLeg, requiredMargin } from '../../../supabase/functions/_shared/options/ledger';
import type { LegSpec, Side } from '../../../supabase/functions/_shared/options/strategy';
import { fmtExpiry, inr, marketInputs, useFnoAccount, type FnoQuote } from '@/lib/fno/api';

export interface FnoTicket { kind: 'option' | 'future'; optionType?: 'CE' | 'PE'; strike?: number; expiry: string; side: Side }

interface Props { ticket: FnoTicket | null; quote: FnoQuote | undefined; onClose: () => void }

export default function FnoTradeSheet({ ticket, quote, onClose }: Props) {
  const account = useFnoAccount();
  const [side, setSide] = useState<Side>('buy');
  const [lots, setLots] = useState(1);
  useEffect(() => { if (ticket) { setSide(ticket.side); setLots(1); } }, [ticket]);
  // Hide the floating nav and bot while the ticket is open (shared sheet-open contract).
  useEffect(() => {
    if (!ticket) return;
    document.body.classList.add('sheet-open');
    return () => { document.body.classList.remove('sheet-open'); };
  }, [ticket]);
  const inst = quote ? findInstrument(quote.symbol) : undefined;

  const preview = useMemo(() => {
    if (!ticket || !quote || !inst) return null;
    const market = marketInputs(quote);
    const leg: LegSpec = { kind: ticket.kind, optionType: ticket.optionType, strike: ticket.strike, side, lots };
    const price = priceLeg(leg, inst, ticket.expiry, market);
    const units = lots * inst.lotSize;
    return {
      leg, price, units,
      value: price * units,
      margin: requiredMargin([{ ...leg, entryPrice: price }], inst.lotSize, ticket.expiry, market),
      charges: legCharges(ticket.kind, side, price, units),
    };
  }, [ticket, quote, inst, side, lots]);

  const avail = account.data ? availableCash(account.data.account) : null;
  const title = ticket ? `${quote?.symbol ?? ''} ${fmtExpiry(ticket.expiry)} ${ticket.kind === 'future' ? 'FUT' : `${ticket.strike} ${ticket.optionType}`}` : '';
  const isAtm = ticket?.kind === 'option' && quote && ticket.strike === atmStrike(quote.spot, quote.strikeStep);

  const submit = () => {
    if (!ticket || !quote || !preview) return;
    account.open.mutate({ symbol: quote.symbol, expiry: ticket.expiry, legs: [preview.leg] }, {
      onSuccess: () => { toast.success(`${side === 'buy' ? 'Bought' : 'Sold'} ${lots} lot${lots > 1 ? 's' : ''} · ${title}`); onClose(); },
      onError: e => toast.error(e instanceof Error ? e.message : 'Order failed'),
    });
  };

  return (
    <Sheet open={!!ticket} onOpenChange={open => { if (!open) onClose(); }}>
      <SheetContent side="bottom" className="glass-card-strong z-[200] max-h-[88dvh] overflow-y-auto rounded-t-2xl pb-[calc(var(--app-safe-area-inset-bottom)+16px)]">
        <SheetHeader className="text-left">
          <SheetTitle className="flex items-center gap-2 font-mono">{title}{isAtm && <span className="rounded-full bg-primary/15 px-2 py-0.5 text-[10px] text-primary">ATM</span>}</SheetTitle>
          <SheetDescription>Virtual-money practice order at the model price.</SheetDescription>
        </SheetHeader>
        {preview && inst && <div className="mt-4 space-y-4">
          <div className="grid grid-cols-2 gap-2" role="group" aria-label="Order side">
            {(['buy', 'sell'] as const).map(s => <Button key={s} variant="outline" aria-pressed={side === s} onClick={() => setSide(s)} className={cn('min-h-11 rounded-full', side === s && (s === 'buy' ? 'replay-buy' : 'replay-sell'))}>{s === 'buy' ? 'Buy' : 'Sell'}</Button>)}
          </div>
          <div className="flex items-center justify-between gap-3">
            <div><p className="text-xs text-muted-foreground">Quantity (lots)</p><p className="font-mono text-xs text-muted-foreground">{lots} × {inst.lotSize} = {preview.units} units</p></div>
            <div className="flex items-center gap-1"><Button variant="outline" size="icon" className="min-h-11 min-w-11 rounded-full" aria-label="Fewer lots" onClick={() => setLots(l => Math.max(1, l - 1))}><Minus /></Button><span className="w-8 text-center font-mono font-semibold">{lots}</span><Button variant="outline" size="icon" className="min-h-11 min-w-11 rounded-full" aria-label="More lots" onClick={() => setLots(l => Math.min(50, l + 1))}><Plus /></Button></div>
          </div>
          <dl className="glass-card space-y-1.5 rounded-2xl p-3 text-sm">
            <Row label={ticket?.kind === 'future' ? 'Futures price' : 'Premium'} value={inr(preview.price)} />
            <Row label={ticket?.kind === 'future' ? 'Contract value' : side === 'buy' ? 'Premium paid' : 'Premium received'} value={inr(preview.value)} />
            {preview.margin > 0 && <Row label="Margin blocked (est.)" value={inr(preview.margin)} />}
            <Row label="Charges (est.)" value={inr(preview.charges)} />
            <Row label="Available virtual cash" value={avail === null ? '—' : inr(avail)} />
          </dl>
          {!quote?.marketOpen && <p className="text-xs text-warning">Market closed. Orders are accepted 9:15 AM – 3:30 PM IST on trading days.</p>}
          <Button className={cn('min-h-12 w-full rounded-full text-base font-semibold', side === 'buy' ? 'replay-buy' : 'replay-sell')} variant="outline" disabled={account.open.isPending || !quote?.marketOpen} onClick={submit}>
            {account.open.isPending && <Loader2 className="animate-spin" />}{side === 'buy' ? 'Buy' : 'Sell'} {lots} lot{lots > 1 ? 's' : ''} · Market
          </Button>
          <p className="text-[11px] leading-snug text-muted-foreground">Practice with virtual money only. Fill is priced on the server from the live index and a model volatility, not exchange quotes. Not SEBI/SEC registered; not investment advice.</p>
        </div>}
      </SheetContent>
    </Sheet>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return <div className="flex justify-between gap-3"><dt className="text-muted-foreground">{label}</dt><dd className="font-mono tabular-nums">{value}</dd></div>;
}
