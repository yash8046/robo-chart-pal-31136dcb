// Ticker Tape preferences — enable, pick which indices scroll, fold in
// the user's watchlist, and tune scroll speed. The actual band is mounted
// in the app shell and reads live index prices from the same batched
// upstream endpoint the home page's MarketIndices bar uses.

import ToolLayout from '@/components/tools/ToolLayout';
import { Switch } from '@/components/ui/switch';
import { Slider } from '@/components/ui/slider';
import { cn } from '@/lib/utils';
import {
  TICKER_TAPE_PRESETS,
  tickerTapeStore,
  useTickerTape,
} from '@/lib/appPreferences';

export default function TickerTapePage() {
  const [prefs, set] = useTickerTape();
  const dim = !prefs.enabled && 'opacity-50 pointer-events-none';

  return (
    <ToolLayout title="Ticker Tape">
      <section className="glass-card space-y-4 rounded-2xl p-5">
        <header className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold">Show ticker tape</h2>
            <p className="text-[11px] text-muted-foreground">
              Scrolling price band pinned just below the app header on every page.
            </p>
          </div>
          <Switch
            checked={prefs.enabled}
            onCheckedChange={v => set({ enabled: v })}
            aria-label="Enable ticker tape"
          />
        </header>
      </section>

      <section className={cn('glass-card space-y-3 rounded-2xl p-5', dim)}>
        <h2 className="text-sm font-semibold">Indices</h2>
        <p className="text-[11px] text-muted-foreground">Tap to include or hide an index on the ticker.</p>
        <div className="flex flex-wrap gap-2">
          {TICKER_TAPE_PRESETS.map(p => {
            const active = prefs.symbols.includes(p.symbol);
            return (
              <button
                key={p.symbol}
                type="button"
                onClick={() => tickerTapeStore.toggleSymbol(p.symbol)}
                className={cn(
                  'rounded-full border border-border/50 px-3 py-1.5 text-[11px] font-semibold transition-colors',
                  active ? 'border-primary/40 bg-primary/15 text-primary' : 'text-muted-foreground',
                )}
                aria-pressed={active}
              >
                {p.display}
              </button>
            );
          })}
        </div>
      </section>

      <section className={cn('glass-card space-y-3 rounded-2xl p-5', dim)}>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold">Include my watchlist</h2>
            <p className="text-[11px] text-muted-foreground">
              Appends every symbol on your watchlist after the indices.
            </p>
          </div>
          <Switch
            checked={prefs.includeWatchlist}
            onCheckedChange={v => set({ includeWatchlist: v })}
            aria-label="Include watchlist in ticker"
          />
        </div>
      </section>

      <section className={cn('glass-card space-y-3 rounded-2xl p-5', dim)}>
        <div className="flex items-baseline justify-between">
          <h2 className="text-sm font-semibold">Scroll speed</h2>
          <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
            {prefs.speedSeconds}s per pass
          </span>
        </div>
        <Slider
          min={20}
          max={180}
          step={10}
          value={[prefs.speedSeconds]}
          onValueChange={([v]) => typeof v === 'number' && set({ speedSeconds: v })}
          aria-label="Ticker scroll speed"
        />
        <p className="text-[10px] text-muted-foreground">Lower = faster. 60s feels ZeroStake-like.</p>
      </section>

      {!prefs.enabled && (
        <p className="px-1 text-[11px] text-muted-foreground">Enable the ticker tape to tune the indices, source and speed.</p>
      )}
    </ToolLayout>
  );
}
