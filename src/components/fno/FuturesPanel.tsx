import { Button } from '@/components/ui/button';
import { findInstrument } from '../../../supabase/functions/_shared/options/instruments';
import { futuresBoard } from '../../../supabase/functions/_shared/options/chain';
import { fmtExpiry, inr, marketInputs, type FnoQuote } from '@/lib/fno/api';
import type { FnoTicket } from './FnoTradeSheet';

export default function FuturesPanel({ quote, onTrade }: { quote: FnoQuote; onTrade: (t: FnoTicket) => void }) {
  const inst = findInstrument(quote.symbol)!;
  const board = futuresBoard(inst, marketInputs(quote));
  return (
    <div className="space-y-2 p-3">
      {board.map(f => (
        <div key={f.expiry} className="glass-card flex flex-wrap items-center gap-3 rounded-2xl p-3">
          <div className="min-w-0 flex-1">
            <p className="font-semibold">{quote.symbol} {fmtExpiry(f.expiry)} FUT</p>
            <p className="text-xs text-muted-foreground">Lot {f.lotSize} · Basis <span className={f.basis >= 0 ? 'text-gain' : 'text-loss'}>{f.basis >= 0 ? '+' : ''}{f.basis.toFixed(2)}</span></p>
          </div>
          <div className="text-right font-mono">
            <p className="font-semibold tabular-nums">{inr(f.ltp)}</p>
            {f.changePct !== null && <p className={`text-xs ${f.changePct >= 0 ? 'text-gain' : 'text-loss'}`}>{f.changePct >= 0 ? '+' : ''}{f.changePct.toFixed(2)}%</p>}
          </div>
          <div className="flex w-full gap-2 sm:w-auto">
            <Button variant="outline" className="replay-buy min-h-11 flex-1 rounded-full sm:w-20" onClick={() => onTrade({ kind: 'future', expiry: f.expiry, side: 'buy' })}>Buy</Button>
            <Button variant="outline" className="replay-sell min-h-11 flex-1 rounded-full sm:w-20" onClick={() => onTrade({ kind: 'future', expiry: f.expiry, side: 'sell' })}>Sell</Button>
          </div>
        </div>
      ))}
      <p className="px-1 text-[11px] text-muted-foreground">Fair value by cost of carry on the live index. Open interest is not shown because no licensed exchange feed is connected.</p>
    </div>
  );
}
