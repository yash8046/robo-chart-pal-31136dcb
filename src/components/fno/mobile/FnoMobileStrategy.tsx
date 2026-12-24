// Mobile Strategy landing: a categorised Strategy Library (search + Bullish/
// Bearish/Neutral/Volatility tabs + live payoff sketches). Picking a card opens
// the full OptionStrategyBuilder in a bottom sheet for strike/lots/expiry tuning
// and submit. The library and the builder share one engine
// (_shared/options/strategy.ts) so sketch, payoff and fills always agree.

import { useState } from 'react';
import { X } from 'lucide-react';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { cn } from '@/lib/utils';
import OptionStrategyBuilder from '@/components/fno/OptionStrategyBuilder';
import StrategyLibrary from '@/components/fno/StrategyLibrary';
import { fmtExpiry, type FnoQuote } from '@/lib/fno/api';
import { type StrategyTemplate } from '../../../../supabase/functions/_shared/options/strategy';

interface Props {
  quote: FnoQuote;
  expiry: string;
}

export default function FnoMobileStrategy({ quote, expiry }: Props) {
  const [selected, setSelected] = useState<StrategyTemplate | null>(null);
  const change = quote.prevClose ? ((quote.spot - quote.prevClose) / quote.prevClose) * 100 : null;

  return (
    <div className="pt-2">
      {/* Underlying context */}
      <div className="mx-3 flex items-center justify-between rounded-2xl border border-border/50 bg-card/50 px-3.5 py-2.5">
        <div className="flex items-baseline gap-2">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">{quote.symbol}</span>
          <span className="font-mono text-base font-bold tabular-nums text-foreground">
            {quote.spot.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </span>
          {change !== null && (
            <span className={cn('font-mono text-[11px] font-semibold tabular-nums', change >= 0 ? 'text-gain' : 'text-loss')}>
              {change >= 0 ? '+' : ''}{change.toFixed(2)}%
            </span>
          )}
        </div>
        <span className="text-[11px] text-muted-foreground">Exp <span className="font-semibold text-foreground">{fmtExpiry(expiry)}</span></span>
      </div>

      <StrategyLibrary quote={quote} expiry={expiry} selected={selected} onSelect={setSelected} />

      <p className="px-4 pb-6 text-[10px] leading-snug text-muted-foreground">
        Payoff, probability and Greeks are Black-Scholes model estimates on the live IV — observations only, not
        investment advice.
      </p>

      {/* Full-height configuration sheet reusing the builder's payoff + submit. */}
      <Sheet open={!!selected} onOpenChange={o => !o && setSelected(null)}>
        <SheetContent
          side="bottom"
          className="z-[200] flex h-[95dvh] max-h-[95dvh] flex-col rounded-t-3xl border-t border-border/40 p-0"
        >
          <SheetHeader className="flex-row items-center justify-between border-b border-border/30 px-5 py-3">
            <SheetTitle className="truncate">{selected ?? 'Strategy'}</SheetTitle>
            <button
              type="button"
              onClick={() => setSelected(null)}
              aria-label="Close"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-muted/40"
            >
              <X className="h-4 w-4" />
            </button>
          </SheetHeader>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
            {selected && (
              <OptionStrategyBuilder
                key={`${quote.symbol}-${expiry}-${selected}`}
                quote={quote}
                expiry={expiry}
                initialTemplate={selected}
              />
            )}
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
