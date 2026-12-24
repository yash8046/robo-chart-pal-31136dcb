import { TrendingDown, TrendingUp } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { FutureQuote } from '../../../../supabase/functions/_shared/options/chain';
import { fmtExpiry, inr, type FnoQuote } from '@/lib/fno/api';
import type { FnoTicket } from '@/components/fno/FnoTradeSheet';
import { futureContract, type FnoContractItem } from '@/lib/fno/explore';

interface Props {
  quote: FnoQuote;
  board: FutureQuote[];
  source: 'live' | 'model' | 'unavailable';
  sourceMessage?: string;
  onTrade: (t: FnoTicket) => void;
  onInspect: (c: FnoContractItem) => void;
}

const compact = (v: number | null | undefined) =>
  v === null || v === undefined
    ? null
    : Math.abs(v) >= 1e5
    ? `${(v / 1e5).toFixed(2)}L`
    : Math.abs(v) >= 1000
    ? `${(v / 1000).toFixed(2)}K`
    : `${v}`;

export default function FnoMobileFutures({ quote, board, source, sourceMessage, onTrade, onInspect }: Props) {
  const change = quote.prevClose ? ((quote.spot - quote.prevClose) / quote.prevClose) * 100 : null;
  const live = source === 'live';
  return (
    <div className="space-y-2.5 px-3 pt-3">
      {/* Summary */}
      <div className="rounded-2xl border border-border/40 bg-card/50 p-3">
        <div className="flex items-baseline gap-2">
          <span className="font-mono text-xl font-bold tabular-nums">
            {quote.spot.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </span>
          {change !== null && (
            <span className={cn('font-mono text-xs font-semibold', change >= 0 ? 'text-gain' : 'text-loss')}>
              {change >= 0 ? '+' : ''}{change.toFixed(2)}%
            </span>
          )}
        </div>
        <div className="mt-1.5 flex items-center justify-between gap-3 text-[10px] uppercase tracking-wider text-muted-foreground">
          <span>
            IV <span className="font-mono text-xs font-bold text-foreground">{(quote.iv * 100).toFixed(1)}%</span>
          </span>
          <span className={cn('rounded-full px-2 py-0.5 text-[10px] font-semibold normal-case', live ? 'bg-gain/15 text-gain' : 'bg-muted/40 text-muted-foreground')}>
            {live ? 'Live' : 'Model'}
          </span>
        </div>
      </div>

      {board.length === 0 && (
        <div className="rounded-2xl bg-card/40 p-6 text-center text-sm text-muted-foreground">
          {sourceMessage ?? 'No futures contracts available for this instrument.'}
        </div>
      )}

      {board.map(f => {
        const positive = (f.changePct ?? 0) >= 0;
        const oiLabel = compact(f.oi);
        const volLabel = compact(f.volume);
        return (
          <article key={f.expiry} className="overflow-hidden rounded-2xl border border-border/40 bg-card/40">
            <button type="button" onClick={() => { const item = futureContract(quote.symbol, f); if (item) onInspect(item); }} className="flex w-full items-start justify-between gap-3 p-3 text-left active:bg-primary/5" aria-label={`Open ${quote.symbol} ${fmtExpiry(f.expiry)} future quick actions`}>
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold">
                  {quote.symbol}{' '}
                  <span className="text-muted-foreground">{fmtExpiry(f.expiry)}</span>{' '}
                  FUT
                </p>
                <p className="mt-0.5 flex flex-wrap gap-x-3 text-[11px] text-muted-foreground">
                  <span>Lot {f.lotSize}</span>
                  {f.ltp > 0 && <span>
                    Basis <span className={cn('font-mono', f.basis >= 0 ? 'text-gain' : 'text-loss')}>
                      {f.basis >= 0 ? '+' : ''}{f.basis.toFixed(2)}
                    </span>
                  </span>}
                  {live && oiLabel && <span>OI {oiLabel}</span>}
                  {live && volLabel && <span>Vol {volLabel}</span>}
                </p>
              </div>
              <div className="text-right font-mono">
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground">{live ? 'LTP' : 'Fair value'}</p>
                <p className="text-sm font-bold tabular-nums">{f.ltp > 0 ? inr(f.ltp) : '—'}</p>
                {f.ltp > 0 && f.changePct !== null && (
                  <p className={cn('flex items-center justify-end gap-0.5 text-[11px] font-semibold', positive ? 'text-gain' : 'text-loss')}>
                    {positive ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
                    {f.changePct >= 0 ? '+' : ''}{f.changePct.toFixed(2)}%
                  </p>
                )}
              </div>
            </button>
            <div className="grid grid-cols-2 gap-1 border-t border-border/30 bg-muted/10 p-1">
              <button
                type="button"
                onClick={() => onTrade({ kind: 'future', expiry: f.expiry, side: 'buy' })}
                className="min-h-11 rounded-xl bg-gain/15 text-sm font-bold text-gain active:scale-[0.98] transition-transform"
              >
                Buy
              </button>
              <button
                type="button"
                onClick={() => onTrade({ kind: 'future', expiry: f.expiry, side: 'sell' })}
                className="min-h-11 rounded-xl bg-loss/15 text-sm font-bold text-loss active:scale-[0.98] transition-transform"
              >
                Sell
              </button>
            </div>
          </article>
        );
      })}

      <p className="px-1 pb-4 pt-1 text-[10px] leading-snug text-muted-foreground">
        {live
          ? 'Live futures LTP from the provider. Fills execute at the server model fair value.'
          : source === 'unavailable'
          ? sourceMessage ?? 'Live futures feed unavailable — showing cost-of-carry fair values.'
          : 'Fair value by cost of carry on the underlying. Open interest is unavailable without a licensed feed.'}
      </p>
    </div>
  );
}
