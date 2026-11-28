// Chart overlay — the small widget pinned to the top-left of the candle
// surface, matching ZeroStake's "SYMBOL Tf · 5m / OHLC / Volume / ^1 indicators"
// strip. Pure presentational; data comes from the terminal layout.

import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';

const compact = (v: number | null | undefined): string =>
  v == null
    ? '—'
    : Math.abs(v) >= 1e5
    ? `${(v / 1e5).toFixed(2)}L`
    : Math.abs(v) >= 1000
    ? `${(v / 1000).toFixed(1)}K`
    : String(v);

const fmt2 = (v: number | null | undefined): string =>
  v == null ? '—' : v.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function FnoTerminalOverlay({
  symbolLabel,
  timeframe,
  ltp,
  changePct,
  changeAbs,
  volume,
  indicatorCount = 0,
  onPickTimeframe,
}: {
  symbolLabel: string;
  timeframe: string;
  ltp: number | null;
  changePct: number | null;
  changeAbs: number | null;
  volume: number | null;
  indicatorCount?: number;
  onPickTimeframe?: () => void;
}) {
  const positive = (changePct ?? 0) >= 0;
  return (
    <div
      className="pointer-events-none absolute left-2 top-2 z-10 max-w-[70%] space-y-0.5 text-[10px] leading-tight"
      aria-label="Chart summary"
    >
      <div className="flex items-baseline gap-1.5 text-foreground">
        <button
          type="button"
          onClick={onPickTimeframe}
          className="pointer-events-auto font-mono text-[12px] font-semibold underline decoration-primary/60 underline-offset-2"
        >
          {symbolLabel}
        </button>
        <span className="text-[10px] text-muted-foreground">· {timeframe}</span>
      </div>
      {ltp != null && (
        <div className={cn('font-mono text-[12px] font-bold tabular-nums', positive ? 'text-gain' : 'text-loss')}>
          {fmt2(ltp)}
          {changePct != null && (
            <span className="ml-1.5 text-[10px] font-semibold">
              {changeAbs != null && (
                <>
                  {changeAbs >= 0 ? '+' : ''}
                  {fmt2(Math.abs(changeAbs))}{' '}
                </>
              )}
              ({changePct >= 0 ? '+' : ''}
              {changePct.toFixed(2)}%)
            </span>
          )}
        </div>
      )}
      {volume != null && (
        <div className="font-mono text-[10px] text-muted-foreground">
          Volume <span className="text-foreground">{compact(volume)}</span>
        </div>
      )}
      {indicatorCount > 0 && (
        <div className="font-mono text-[10px] text-muted-foreground">
          <ChevronDown className="mr-0.5 inline h-2.5 w-2.5" aria-hidden /> {indicatorCount}
        </div>
      )}
    </div>
  );
}

/** Tiny toolbar row below the chart — clock, positions, search, layout.
 *  Each item is a pill with an icon + label so the touch target reads at a
 *  glance on mobile. */
export function FnoTerminalChartToolbar({
  clock,
  marketOpen,
  onPositions,
  onSearch,
  onLayout,
}: {
  clock: string;
  marketOpen: boolean;
  onPositions: () => void;
  onSearch: () => void;
  onLayout: () => void;
}) {
  return (
    <div className="flex items-center gap-2 border-y border-border/30 bg-background/90 px-3 py-2">
      <span
        className={cn(
          'flex min-h-9 items-center gap-1.5 rounded-full px-3 font-mono text-[11px] font-semibold tabular-nums',
          marketOpen ? 'bg-gain/10 text-gain ring-1 ring-gain/30' : 'bg-warning/10 text-warning ring-1 ring-warning/30',
        )}
        aria-live="polite"
      >
        <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden />
        {clock}
      </span>
      <button
        type="button"
        onClick={onPositions}
        className="flex min-h-9 items-center gap-1.5 rounded-full border border-border/50 bg-card/40 px-3 text-[11px] font-semibold active:scale-[0.97] transition-transform"
      >
        <PositionsGlyph /> Positions
      </button>
      <button
        type="button"
        onClick={onSearch}
        className="flex min-h-9 items-center gap-1.5 rounded-full border border-border/50 bg-card/40 px-3 text-[11px] font-semibold active:scale-[0.97] transition-transform"
      >
        <SearchGlyph /> Search
      </button>
      <button
        type="button"
        onClick={onLayout}
        className="ml-auto flex min-h-9 items-center gap-1.5 rounded-full border border-border/50 bg-card/40 px-3 text-[11px] font-semibold active:scale-[0.97] transition-transform"
      >
        <LayoutGlyph /> Layout
      </button>
    </div>
  );
}

/** Tiny SVG glyphs — keep the toolbar lightweight and style-consistent (no icon
 *  font / raster deps). Stroke width + size are tuned to Phosphor's 1.5px grid
 *  used elsewhere in the app. */
function stroke() {
  return { fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
}

function PositionsGlyph() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" {...stroke()} aria-hidden>
      <rect x="2" y="3" width="12" height="10" rx="1.5" />
      <path d="M2 7h12" />
      <path d="M6 10.5h4" />
    </svg>
  );
}

function SearchGlyph() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" {...stroke()} aria-hidden>
      <circle cx="7" cy="7" r="4.25" />
      <path d="m10.5 10.5 3 3" />
    </svg>
  );
}

function LayoutGlyph() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" {...stroke()} aria-hidden>
      <rect x="2" y="2" width="12" height="12" rx="1.5" />
      <path d="M2 8h12M8 2v12" />
    </svg>
  );
}
