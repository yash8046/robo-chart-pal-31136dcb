// Chart chrome for the F&O terminal.
//
// Two exports:
//   • FnoTerminalOverlay — tiny corner HUD on the candle surface. Shows just
//     the volume compact value. LTP / symbol / change live in the top header
//     strip, so the chart surface itself stays uncluttered.
//   • FnoTerminalChartToolbar — single-line strip under the chart carrying
//     the 8 timeframes, refresh, and fullscreen. Timeframes use the "active
//     underline" pattern (no pill backgrounds, no coloured tints).

import { cn } from '@/lib/utils';

const compact = (v: number | null | undefined): string =>
  v == null
    ? ''
    : Math.abs(v) >= 1e5
    ? `${(v / 1e5).toFixed(2)}L`
    : Math.abs(v) >= 1000
    ? `${(v / 1000).toFixed(2)}K`
    : String(v);

export type ChartSourceBadge = 'upstream-auth' | 'upstream-anon' | 'yahoo' | null;

/** Tiny chart HUD — volume only. Kept so the terminal still surfaces the
 *  most-recent bar volume at a glance without the previous card chrome. */
export default function FnoTerminalOverlay({
  volume,
  source = null,
}: {
  // Props the layout already passes are accepted but ignored except for `volume`
  // and `source`. Kept for prop compatibility with the existing call site.
  symbolLabel?: string;
  timeframe?: string;
  ltp?: number | null;
  changePct?: number | null;
  changeAbs?: number | null;
  volume: number | null;
  indicatorCount?: number;
  onPickTimeframe?: () => void;
  source?: ChartSourceBadge;
}) {
  if (volume == null) {
    return source ? (
      <span className="sr-only" data-chart-source={source}>chart source: {source}</span>
    ) : null;
  }
  return (
    <div
      className="pointer-events-none absolute left-3 top-2 z-10 font-mono text-[10px] tabular-nums text-muted-foreground"
      aria-label="Last bar volume"
    >
      Vol <span className="text-foreground/80">{compact(volume)}</span>
      {source && <span className="sr-only" data-chart-source={source}>chart source: {source}</span>}
    </div>
  );
}

/** Chart toolbar — one thin row beneath the chart: 8 timeframes left,
 *  refresh + fullscreen right. The active timeframe gets a 2-px accent
 *  underline; everything else is text in `fg-dim`. No pill backgrounds,
 *  no coloured tints, no labels. */
export interface TimeframeOption {
  key: number;
  label: string;
}

export function FnoTerminalChartToolbar({
  timeframes,
  timeframe,
  onTimeframeChange,
  onRefresh,
  onFullscreen,
  refreshing = false,
}: {
  timeframes: readonly TimeframeOption[];
  timeframe: number;
  onTimeframeChange: (tf: number) => void;
  onRefresh?: () => void;
  onFullscreen?: () => void;
  refreshing?: boolean;
}) {
  return (
    <div className="flex items-center gap-0 border-t border-border/50 bg-background px-2 py-1.5">
      <div
        className="flex min-w-0 flex-1 items-center gap-0 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        role="tablist"
        aria-label="Timeframe"
      >
        {timeframes.map(tf => {
          const active = tf.key === timeframe;
          return (
            <button
              key={tf.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onTimeframeChange(tf.key)}
              className={cn(
                'relative min-h-7 shrink-0 px-2.5 text-[11px] font-medium tabular-nums transition-colors',
                active ? 'text-foreground' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {tf.label}
              {active && (
                <span
                  className="pointer-events-none absolute inset-x-1 -bottom-1.5 h-px bg-[color:hsl(var(--primary))]"
                  aria-hidden
                />
              )}
            </button>
          );
        })}
      </div>
      <div className="flex shrink-0 items-center gap-0 pl-1">
        {onRefresh && (
          <button
            type="button"
            onClick={onRefresh}
            aria-label="Refresh chart"
            className="flex min-h-7 min-w-7 items-center justify-center text-muted-foreground hover:text-foreground"
          >
            <RefreshGlyph spinning={refreshing} />
          </button>
        )}
        {onFullscreen && (
          <button
            type="button"
            onClick={onFullscreen}
            aria-label="Open full chart"
            className="flex min-h-7 min-w-7 items-center justify-center text-muted-foreground hover:text-foreground"
          >
            <FullscreenGlyph />
          </button>
        )}
      </div>
    </div>
  );
}

// ── tiny SVG glyphs ──────────────────────────────────────────────────────
const stroke = {
  fill: 'none' as const,
  stroke: 'currentColor',
  strokeWidth: 1.4,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
};

function RefreshGlyph({ spinning = false }: { spinning?: boolean }) {
  return (
    <svg viewBox="0 0 16 16" width="13" height="13" className={spinning ? 'animate-spin' : undefined} {...stroke} aria-hidden>
      <path d="M13.5 8a5.5 5.5 0 1 1-1.9-4.15" />
      <path d="M13.5 2.5v3.3h-3.3" />
    </svg>
  );
}

function FullscreenGlyph() {
  return (
    <svg viewBox="0 0 16 16" width="13" height="13" {...stroke} aria-hidden>
      <path d="M3 6V3h3" />
      <path d="M13 6V3h-3" />
      <path d="M3 10v3h3" />
      <path d="M13 10v3h-3" />
    </svg>
  );
}
