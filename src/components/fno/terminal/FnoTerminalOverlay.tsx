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
    ? `${(v / 1000).toFixed(2)}K`
    : String(v);

const fmt2 = (v: number | null | undefined): string =>
  v == null ? '—' : v.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export type ChartSourceBadge = 'groww-auth' | 'groww-anon' | 'yahoo' | null;

const SOURCE_PILL: Record<Exclude<ChartSourceBadge, null>, { label: string; tone: string; title: string }> = {
  'groww-auth': {
    label: 'Groww live',
    tone: 'bg-gain/10 text-gain ring-gain/30',
    title: 'Chart served by signed-in Groww session — matches a Groww tab.',
  },
  'groww-anon': {
    label: 'Groww anon',
    tone: 'bg-primary/10 text-primary ring-primary/30',
    title: 'Chart served by Groww anon chart endpoint (NSE/BSE cash only).',
  },
  yahoo: {
    label: 'Yahoo continuous',
    tone: 'bg-warning/10 text-warning ring-warning/30',
    title: 'MCX chart endpoint is unauthenticated — displayed series is Yahoo continuous futures, rescaled to the current MCX LTP. Shape is correct, individual bars may differ from exchange ticks.',
  },
};

export default function FnoTerminalOverlay({
  symbolLabel,
  timeframe,
  ltp,
  changePct,
  changeAbs,
  volume,
  indicatorCount = 0,
  onPickTimeframe,
  source = null,
}: {
  symbolLabel: string;
  timeframe: string;
  ltp: number | null;
  changePct: number | null;
  changeAbs: number | null;
  volume: number | null;
  indicatorCount?: number;
  onPickTimeframe?: () => void;
  source?: ChartSourceBadge;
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
        {/* Source display intentionally hidden — the chart is the chart; no
         *  provider-identity chrome on the overlay. The tooltip stays available
         *  for debug by reading the underlying source attribute. */}
        {source && (
          <span
            className="pointer-events-auto sr-only"
            data-chart-source={source}
            title={SOURCE_PILL[source].title}
          >
            {SOURCE_PILL[source].label}
          </span>
        )}
      </div>
      {ltp != null && (
        <div className={cn('font-mono text-[12px] font-bold tabular-nums', positive ? 'text-gain' : 'text-loss')}>
          {fmt2(ltp)}
          {/* Suppress the change block when both the % and absolute are 0:
            * Groww's chain / batch-tick endpoints publish 0/0 on weekends and
            * pre-open when they have no previous-close reference, and showing
            * "(+0.00%)" on the chart hero looks like a stale/broken number. */}
          {changePct != null && !(changePct === 0 && (changeAbs == null || changeAbs === 0)) && (
            <span className="ml-1.5 text-[10px] font-semibold">
              {changeAbs != null && changeAbs !== 0 && (
                <>
                  {changeAbs >= 0 ? '+' : '-'}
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
          Vol <span className="text-foreground">{compact(volume)}</span>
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
  kind,
  onKindChange,
  onPositions,
  onSearch,
}: {
  clock: string;
  marketOpen: boolean;
  kind: 'futures' | 'options';
  onKindChange: (k: 'futures' | 'options') => void;
  onPositions: () => void;
  onSearch: () => void;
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
      {/* Futures / Options segment toggle — the primary way to switch
          contract kind. The expiry sheet also auto-switches when the user
          picks across sections, but having a visible toggle makes the
          current segment legible at all times. */}
      <div className="flex min-h-9 rounded-full border border-border/50 bg-card/40 p-0.5" role="tablist" aria-label="Contract kind">
        {(['futures', 'options'] as const).map(k => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={kind === k}
            onClick={() => onKindChange(k)}
            className={cn(
              'min-h-8 rounded-full px-3 text-[11px] font-semibold transition-colors',
              kind === k ? 'bg-primary/15 text-primary' : 'text-muted-foreground',
            )}
          >
            {k === 'futures' ? 'Fut' : 'Opt'}
          </button>
        ))}
      </div>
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
        className="ml-auto flex min-h-9 items-center gap-1.5 rounded-full border border-border/50 bg-card/40 px-3 text-[11px] font-semibold active:scale-[0.97] transition-transform"
      >
        <SearchGlyph /> Search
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
