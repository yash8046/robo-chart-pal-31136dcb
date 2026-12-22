// Chart overlay — the small widget pinned to the top-left of the candle
// surface, matching ZeroStake's "SYMBOL Tf · 5m / OHLC / Volume / ^1 indicators"
// strip. Pure presentational; data comes from the terminal layout.

import { ChevronDown, ChevronsUpDown } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface OverlaySymbolParts {
  symbol: string;        // e.g. "NIFTY"
  expiry?: string;       // e.g. "Dec" (short label, already formatted)
  kindLabel?: string;    // e.g. "Fut" / "Spot" / "25500 CE"
  onPickSymbol?: () => void;
  onPickExpiry?: () => void;
  /** Toggle spot ↔ futures (or cycle futures ↔ options). Shown as a small
   *  chevron-up-down after the kind label. */
  onToggleKind?: () => void;
}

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

export type ChartSourceBadge = 'upstream-auth' | 'upstream-anon' | 'yahoo' | null;

const SOURCE_PILL: Record<Exclude<ChartSourceBadge, null>, { label: string; tone: string; title: string }> = {
  'upstream-auth': {
    label: 'the upstream live',
    tone: 'bg-gain/10 text-gain ring-gain/30',
    title: 'Chart served by signed-in the upstream session — matches a the upstream tab.',
  },
  'upstream-anon': {
    label: 'the upstream anon',
    tone: 'bg-primary/10 text-primary ring-primary/30',
    title: 'Chart served by the upstream anon chart endpoint (NSE/BSE cash only).',
  },
  yahoo: {
    label: 'Yahoo continuous',
    tone: 'bg-warning/10 text-warning ring-warning/30',
    title: 'MCX chart endpoint is unauthenticated — displayed series is Yahoo continuous futures, rescaled to the current MCX LTP. Shape is correct, individual bars may differ from exchange ticks.',
  },
};

export default function FnoTerminalOverlay({
  symbolLabel,
  symbolParts,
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
  /** When provided, the overlay renders segmented clickable parts
   *  (NIFTY · Dec · Fut ⇅) instead of the single underlined symbolLabel —
   *  matches ZeroStake's chart header. Falls back to symbolLabel if omitted. */
  symbolParts?: OverlaySymbolParts;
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
      className="pointer-events-none absolute left-2 top-2 z-10 max-w-[80%] space-y-0.5 text-[10px] leading-tight"
      aria-label="Chart summary"
    >
      <div className="flex items-baseline gap-1.5 text-foreground">
        {symbolParts ? (
          <span className="pointer-events-auto flex items-baseline gap-1 font-mono text-[12px] font-semibold">
            <button
              type="button"
              onClick={symbolParts.onPickSymbol}
              className="underline decoration-primary/60 underline-offset-2 active:text-primary"
              aria-label={`Change symbol (currently ${symbolParts.symbol})`}
            >
              {symbolParts.symbol}
            </button>
            {symbolParts.expiry && (
              <button
                type="button"
                onClick={symbolParts.onPickExpiry}
                className="underline decoration-muted-foreground/40 underline-offset-2 active:text-primary"
                aria-label={`Change expiry (currently ${symbolParts.expiry})`}
              >
                {symbolParts.expiry}
              </button>
            )}
            {symbolParts.kindLabel && (
              <button
                type="button"
                onClick={symbolParts.onToggleKind}
                className="inline-flex items-center gap-0.5 active:text-primary"
                aria-label={`Switch ${symbolParts.kindLabel}`}
              >
                {symbolParts.kindLabel}
                {symbolParts.onToggleKind && <ChevronsUpDown className="h-2.5 w-2.5 text-muted-foreground" aria-hidden />}
              </button>
            )}
          </span>
        ) : (
          <button
            type="button"
            onClick={onPickTimeframe}
            className="pointer-events-auto font-mono text-[12px] font-semibold underline decoration-primary/60 underline-offset-2"
          >
            {symbolLabel}
          </button>
        )}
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
            * the upstream chain / batch-tick endpoints publish 0/0 on weekends and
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
  onLayout,
  onChain,
  onToggleWatchlist,
  inWatchlist,
  mode,
  onModeChange,
}: {
  clock: string;
  marketOpen: boolean;
  kind: 'futures' | 'options';
  onKindChange: (k: 'futures' | 'options') => void;
  onPositions: () => void;
  onSearch: () => void;
  /** ZeroStake-parity: chart layout picker reachable from the footer strip
   *  too, so switching between Index / Option / Index+Option / Option+Option
   *  doesn't need a trip back up to the top toolbar. */
  onLayout?: () => void;
  /** Option-chain bottom sheet — also moved to the footer strip so Search /
   *  Chain / Layout sit together, matching ZeroStake. */
  onChain?: () => void;
  /** Toggle the current instrument's watchlist membership. When provided a
   *  chip renders in the strip (⭐ In Watchlist / ☆ Watchlist). */
  onToggleWatchlist?: () => void;
  inWatchlist?: boolean;
  /** LIVE / REPLAY mode toggle. When provided, a tiny segmented pill renders
   *  at the far right so mobile users can switch without the big top header. */
  mode?: 'live' | 'replay';
  onModeChange?: (m: 'live' | 'replay') => void;
}) {
  return (
    <div
      className="flex items-center gap-3 overflow-x-auto scrollbar-none bg-background/60 px-3 py-2 backdrop-blur-xl backdrop-saturate-150"
      style={{ boxShadow: '0 -1px 0 0 hsl(var(--border) / 0.4), 0 1px 0 0 hsl(var(--border) / 0.4)' }}
    >
      <span
        className={cn(
          'flex shrink-0 items-center gap-1.5 font-mono text-[11px] font-semibold tabular-nums tracking-wide',
          marketOpen ? 'text-gain' : 'text-muted-foreground/80',
        )}
        aria-live="polite"
      >
        <span
          className={cn(
            'h-1.5 w-1.5 rounded-full',
            marketOpen ? 'bg-gain shadow-[0_0_6px_0_hsl(var(--gain)/0.6)]' : 'bg-muted-foreground',
          )}
          aria-hidden
        />
        {clock}
      </span>
      {/* Futures / Options — hidden on md+; the rail ticket has its own
          toggle, so keeping it here would be redundant chrome. iOS-style
          segmented control. */}
      <div
        className="flex rounded-full border border-white/5 bg-card/60 p-0.5 shadow-[0_1px_0_0_hsl(var(--foreground)/0.04)_inset,0_1px_2px_0_rgba(0,0,0,0.3)] md:hidden"
        role="tablist"
        aria-label="Contract kind"
      >
        {(['futures', 'options'] as const).map(k => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={kind === k}
            onClick={() => onKindChange(k)}
            className={cn(
              'min-h-7 rounded-full px-3 text-[10px] font-bold uppercase tracking-wider transition-all',
              kind === k
                ? 'bg-primary/20 text-primary shadow-[0_1px_3px_0_rgba(0,0,0,0.25)]'
                : 'text-muted-foreground/70',
            )}
          >
            {k === 'futures' ? 'FUT' : 'OPT'}
          </button>
        ))}
      </div>
      <button
        type="button"
        onClick={onPositions}
        className="flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold text-muted-foreground/80 transition-colors hover:bg-card/60 hover:text-foreground"
      >
        <PositionsGlyph /> Positions
      </button>
      <button
        type="button"
        onClick={onSearch}
        className="flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold text-muted-foreground/80 transition-colors hover:bg-card/60 hover:text-foreground"
      >
        <SearchGlyph /> Search
      </button>
      {onChain && (
        <button
          type="button"
          onClick={onChain}
          className="flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold text-muted-foreground/80 transition-colors hover:bg-card/60 hover:text-foreground"
          aria-label="Option chain"
        >
          <ChainGlyph /> Chain
        </button>
      )}
      {onLayout && (
        <button
          type="button"
          onClick={onLayout}
          className="flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold text-muted-foreground/80 transition-colors hover:bg-card/60 hover:text-foreground"
          aria-label="Chart layout"
        >
          <LayoutGlyph /> Layout
        </button>
      )}
      {onToggleWatchlist && (
        <button
          type="button"
          onClick={onToggleWatchlist}
          className={cn(
            'flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors hover:bg-card/60',
            inWatchlist ? 'text-primary' : 'text-muted-foreground/80 hover:text-foreground',
          )}
          aria-label={inWatchlist ? 'Remove from watchlist' : 'Add to watchlist'}
        >
          <StarGlyph filled={!!inWatchlist} />
          {inWatchlist ? 'In Watchlist' : 'Watchlist'}
        </button>
      )}
      {mode && onModeChange && (
        <div className="ml-auto flex shrink-0 rounded-full border border-white/5 bg-card/60 p-0.5">
          {(['live', 'replay'] as const).map(m => (
            <button
              key={m}
              type="button"
              onClick={() => onModeChange(m)}
              aria-pressed={mode === m}
              className={cn(
                'min-h-7 rounded-full px-2.5 text-[10px] font-bold uppercase tracking-wider transition-colors',
                mode === m ? 'bg-primary/20 text-primary' : 'text-muted-foreground/70',
              )}
            >
              {m}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function ChainGlyph() {
  const s = stroke();
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" {...s}>
      <path d="M4 7h7M4 12h7M4 17h7" />
      <path d="M13 7h7M13 12h7M13 17h7" />
    </svg>
  );
}

function StarGlyph({ filled }: { filled: boolean }) {
  const s = stroke();
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" {...s} fill={filled ? 'currentColor' : 'none'}>
      <polygon points="12 2 15 9 22 9.5 16.5 14 18 21 12 17.5 6 21 7.5 14 2 9.5 9 9 12 2" />
    </svg>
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
