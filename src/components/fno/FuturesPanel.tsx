import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { FutureQuote } from '../../../supabase/functions/_shared/options/chain';
import { fmtExpiry, inr, type FnoQuote } from '@/lib/fno/api';
import type { FnoTicket } from './FnoTradeSheet';
import { futureContract, type FnoContractItem } from '@/lib/fno/explore';

interface Props {
  quote: FnoQuote;
  board: FutureQuote[];
  source: 'live' | 'model' | 'unavailable';
  sourceMessage?: string;
  onTrade: (t: FnoTicket) => void;
  onInspect: (c: FnoContractItem) => void;
}

const compact = (v: number | null | undefined) => v === null || v === undefined ? null : Math.abs(v) >= 1e5 ? `${(v / 1e5).toFixed(2)}L` : Math.abs(v) >= 1000 ? `${(v / 1000).toFixed(2)}K` : `${v}`;

export default function FuturesPanel({ quote, board, source, sourceMessage, onTrade, onInspect }: Props) {
  const change = quote.prevClose ? ((quote.spot - quote.prevClose) / quote.prevClose) * 100 : null;
  const live = source === 'live';
  return (
    <div className="space-y-2 p-3">
      <div className="glass-card flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-2xl px-4 py-2.5">
        <div className="flex items-baseline gap-2">
          <span className="font-mono text-lg font-semibold tabular-nums">{quote.spot.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
          {change !== null && <span className={`font-mono text-xs font-medium ${change >= 0 ? 'text-gain' : 'text-loss'}`}>{change >= 0 ? '+' : ''}{change.toFixed(2)}%</span>}
        </div>
        <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
          <span>Spot · IV <span className="font-semibold text-foreground">{(quote.iv * 100).toFixed(1)}%</span></span>
          <span className={cn('rounded-full px-2 py-0.5 text-[10px]', live ? 'bg-gain/15 text-gain' : 'bg-muted text-muted-foreground')}>{live ? 'Live' : 'Model'}</span>
        </div>
      </div>
      {!board.length && <div className="glass-card rounded-2xl p-4 text-center text-sm text-muted-foreground">{sourceMessage ?? 'No futures contracts available for this instrument.'}</div>}
      {board.map(f => {
        const oiLabel = compact(f.oi);
        const volLabel = compact(f.volume);
        return (
          <div key={f.expiry} className="glass-card rounded-2xl p-3">
            <button type="button" onClick={() => { const item = futureContract(quote.symbol, f); if (item) onInspect(item); }} className="flex w-full flex-wrap items-center gap-3 text-left active:scale-[0.99]" aria-label={`Open ${quote.symbol} ${fmtExpiry(f.expiry)} future quick actions`}>
            <div className="min-w-0 flex-1">
              <p className="font-semibold">{quote.symbol} {fmtExpiry(f.expiry)} FUT</p>
              <p className="text-xs text-muted-foreground">
                Lot {f.lotSize}{f.ltp > 0 && <> · Basis <span className={f.basis >= 0 ? 'text-gain' : 'text-loss'}>{f.basis >= 0 ? '+' : ''}{f.basis.toFixed(2)}</span></>}
                {live && oiLabel !== null && <span> · OI {oiLabel}</span>}
                {live && volLabel !== null && <span> · Vol {volLabel}</span>}
              </p>
            </div>
            <div className="text-right font-mono">
              <p className="text-[10px] text-muted-foreground">{live ? 'Live LTP' : 'Model fair value'}</p>
              <p className="font-semibold tabular-nums">{f.ltp > 0 ? inr(f.ltp) : '—'}</p>
              {f.ltp > 0 && f.changePct !== null && <p className={`text-xs ${f.changePct >= 0 ? 'text-gain' : 'text-loss'}`}>{f.changePct >= 0 ? '+' : ''}{f.changePct.toFixed(2)}%</p>}
            </div>
            </button>
            <div className="mt-3 flex w-full gap-2 sm:w-auto">
              <Button variant="outline" className="replay-buy min-h-11 flex-1 rounded-full sm:w-20" onClick={() => onTrade({ kind: 'future', expiry: f.expiry, side: 'buy' })}>Buy</Button>
              <Button variant="outline" className="replay-sell min-h-11 flex-1 rounded-full sm:w-20" onClick={() => onTrade({ kind: 'future', expiry: f.expiry, side: 'sell' })}>Sell</Button>
            </div>
          </div>
        );
      })}
      <p className="px-1 text-[11px] text-muted-foreground">
        {live
          ? 'Live futures LTP from the provider. Fills execute at the server’s model fair value.'
          : source === 'unavailable'
            ? (sourceMessage ?? 'Live futures feed unavailable — showing cost-of-carry fair values.')
            : 'Fair value by cost of carry on the underlying. Open interest is unavailable.'}
      </p>
    </div>
  );
}
