// Timeframe picker — ZeroStake-parity. Every available timeframe is listed
// here with a star toggle. The chart's chip bar shows ONLY starred ones; this
// sheet is where the user curates that list. Tapping a row switches the chart
// to that timeframe immediately (whether it's starred or not).

import { Star } from 'lucide-react';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { cn } from '@/lib/utils';

interface Props<K extends number> {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  timeframes: ReadonlyArray<{ key: K; label: string }>;
  active: K;
  favourites: K[];
  onPick: (key: K) => void;
  onToggleFav: (key: K) => void;
}

export default function FnoTimeframeSheet<K extends number>({
  open, onOpenChange, timeframes, active, favourites, onPick, onToggleFav,
}: Props<K>) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="bottom"
        className="z-[200] flex max-h-[80vh] flex-col rounded-t-[28px] border-t border-white/5 bg-background/95 px-0 pb-4 backdrop-blur-2xl backdrop-saturate-150"
      >
        <SheetHeader className="px-5 pb-2 pt-4">
          <SheetTitle className="text-base">Timeframe</SheetTitle>
        </SheetHeader>
        <div className="flex-1 overflow-y-auto px-2 pb-6">
          {timeframes.map(t => {
            const isFav = favourites.includes(t.key);
            const isActive = t.key === active;
            return (
              <div key={t.key} className="flex items-center justify-between border-b border-border/40 px-3 py-3">
                <button
                  type="button"
                  onClick={() => { onPick(t.key); onOpenChange(false); }}
                  className={cn('min-w-0 flex-1 text-left text-sm font-semibold', isActive && 'text-primary')}
                >
                  {t.label}
                </button>
                <button
                  type="button"
                  onClick={() => onToggleFav(t.key)}
                  aria-label={isFav ? `Remove ${t.label} favourite` : `Add ${t.label} favourite`}
                  className="ml-3 shrink-0 rounded-full p-2 text-muted-foreground"
                >
                  <Star className={cn('h-4 w-4', isFav && 'fill-amber-400 text-amber-400')} />
                </button>
              </div>
            );
          })}
        </div>
      </SheetContent>
    </Sheet>
  );
}
