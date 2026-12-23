// Ticker Tape preferences — controls the index strip under the header on the
// Stocks and F&O home pages (components/MarketIndices): on/off, which symbols
// scroll, the user's watchlist, and scroll speed.

import ToolLayout from '@/components/tools/ToolLayout';
import { Switch } from '@/components/ui/switch';
import { Slider } from '@/components/ui/slider';
import { cn } from '@/lib/utils';
import { resolveHomeRegion } from '@/components/MarketIndices';
import { useTradingStore } from '@/stores/tradingStore';
import {
  TICKER_TAPE_PRESETS,
  tickerTapeStore,
  useTickerTape,
} from '@/lib/appPreferences';

export default function TickerTapePage() {
  const [prefs, set] = useTickerTape();
  const region = resolveHomeRegion(useTradingStore(s => s.marketRegion));
  // US indices only ever appear on the Stocks page of a US-market account.
  const presets = TICKER_TAPE_PRESETS.filter(p => region === 'US' || p.group !== 'us');
  const dim = !prefs.enabled && 'opacity-50 pointer-events-none';

  return (
    <ToolLayout title="Ticker Tape">
      <section className="glass-card space-y-4 rounded-2xl p-5">
        <header className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold">Show ticker tape</h2>
            <p className="text-[11px] text-muted-foreground">
              Scrolling price strip at the top of the Stocks and F&O pages.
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
        <h2 className="text-sm font-semibold">Indices and metals</h2>
        <p className="text-[11px] text-muted-foreground">{region === 'US' ? 'Tap to include or hide. Indian indices, palladium and platinum appear on the F&O page.' : 'Tap to include or hide on the ticker.'}</p>
        <div className="flex flex-wrap gap-2">
          {presets.map(p => {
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
