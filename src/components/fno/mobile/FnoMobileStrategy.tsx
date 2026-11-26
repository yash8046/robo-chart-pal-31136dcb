// Mobile Strategy: card picker up top, configuration opens in a bottom sheet
// that re-uses the existing OptionStrategyBuilder for math + submit. Payoff
// miniatures are emoji glyphs (no extra SVG weight) with tone coloring.

import { useState } from 'react';
import { ChevronRight, X } from 'lucide-react';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { cn } from '@/lib/utils';
import OptionStrategyBuilder from '@/components/fno/OptionStrategyBuilder';
import type { FnoQuote } from '@/lib/fno/api';
import { STRATEGY_TEMPLATES, type StrategyTemplate } from '../../../../supabase/functions/_shared/options/strategy';

interface Props {
  quote: FnoQuote;
  expiry: string;
}

type TemplateMeta = { outlook: string; tone: 'gain' | 'loss' | 'neutral'; glyph: string };

const TEMPLATE_META: Record<StrategyTemplate, TemplateMeta> = {
  'Long Call': { outlook: 'Bullish', tone: 'gain', glyph: '↗' },
  'Long Put': { outlook: 'Bearish', tone: 'loss', glyph: '↘' },
  'Short Call': { outlook: 'Bearish income', tone: 'loss', glyph: '⤵' },
  'Short Put': { outlook: 'Bullish income', tone: 'gain', glyph: '⤴' },
  'Covered Call': { outlook: 'Mildly bullish + income', tone: 'gain', glyph: '≋' },
  'Bull Call Spread': { outlook: 'Moderately bullish', tone: 'gain', glyph: '⬈' },
  'Bear Put Spread': { outlook: 'Moderately bearish', tone: 'loss', glyph: '⬊' },
  'Bull Put Spread': { outlook: 'Mildly bullish credit', tone: 'gain', glyph: '⤒' },
  'Bear Call Spread': { outlook: 'Mildly bearish credit', tone: 'loss', glyph: '⤓' },
  'Long Straddle': { outlook: 'Volatility ↑', tone: 'neutral', glyph: '⟁' },
  'Short Straddle': { outlook: 'Volatility ↓', tone: 'neutral', glyph: '⟊' },
  'Long Strangle': { outlook: 'Big move either way', tone: 'neutral', glyph: '↮' },
  'Short Strangle': { outlook: 'Range-bound credit', tone: 'neutral', glyph: '⥂' },
  'Iron Condor': { outlook: 'Range-bound', tone: 'neutral', glyph: '⟷' },
  'Iron Butterfly': { outlook: 'Pinned at ATM', tone: 'neutral', glyph: '⥃' },
  'Call Ratio Spread': { outlook: 'Mildly bullish advanced', tone: 'gain', glyph: '⥮' },
  'Put Ratio Spread': { outlook: 'Mildly bearish advanced', tone: 'loss', glyph: '⥯' },
};

export default function FnoMobileStrategy({ quote, expiry }: Props) {
  const [selected, setSelected] = useState<StrategyTemplate | null>(null);

  return (
    <div className="space-y-2.5 px-3 pt-3">
      <div className="rounded-2xl border border-border/40 bg-card/50 p-3">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Pick a Strategy
        </h2>
        <p className="mt-1 text-[11px] text-muted-foreground">
          Tap any card to configure strikes, expiry and lots before adding to practice.
        </p>
      </div>

      <div className="space-y-2">
        {STRATEGY_TEMPLATES.map(name => {
          const meta = TEMPLATE_META[name];
          return (
            <button
              key={name}
              type="button"
              onClick={() => setSelected(name)}
              className="group flex w-full items-center gap-3 rounded-2xl border border-border/40 bg-card/40 p-3 text-left transition-all active:scale-[0.99] active:bg-card/60"
            >
              <span
                className={cn(
                  'flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-xl',
                  meta.tone === 'gain' && 'bg-gain/15 text-gain',
                  meta.tone === 'loss' && 'bg-loss/15 text-loss',
                  meta.tone === 'neutral' && 'bg-primary/15 text-primary',
                )}
                aria-hidden
              >
                {meta.glyph}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">{name}</p>
                <p
                  className={cn(
                    'truncate text-[11px] font-medium',
                    meta.tone === 'gain' && 'text-gain/80',
                    meta.tone === 'loss' && 'text-loss/80',
                    meta.tone === 'neutral' && 'text-primary/80',
                  )}
                >
                  {meta.outlook}
                </p>
              </div>
              <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" />
            </button>
          );
        })}
      </div>

      <p className="px-1 pb-6 pt-2 text-[10px] leading-snug text-muted-foreground">
        All strategies price every leg with Black-Scholes using the live IV. Payoff, probability and
        Greeks are model estimates — not investment advice.
      </p>

      {/* Full-height sheet for strategy configuration + payoff chart */}
      <Sheet open={!!selected} onOpenChange={o => !o && setSelected(null)}>
        <SheetContent
          side="bottom"
          className="z-[200] h-[95dvh] max-h-[95dvh] rounded-t-3xl border-t border-border/40 p-0"
        >
          <SheetHeader className="flex-row items-center justify-between border-b border-border/30 px-5 py-3">
            <SheetTitle>{selected ?? 'Strategy'}</SheetTitle>
            <button
              type="button"
              onClick={() => setSelected(null)}
              aria-label="Close"
              className="flex h-9 w-9 items-center justify-center rounded-full bg-muted/40"
            >
              <X className="h-4 w-4" />
            </button>
          </SheetHeader>
          <div className="h-[calc(95dvh-60px)] overflow-y-auto overscroll-contain">
            {selected && (
              // The existing builder already has its own payoff chart and
              // submit flow. Pass a key so switching templates resets state.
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
