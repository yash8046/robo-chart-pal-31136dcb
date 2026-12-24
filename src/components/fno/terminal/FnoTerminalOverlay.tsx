// Chart overlay — the small widget pinned to the top-left of the candle
// surface, matching ZeroStake's "SYMBOL Tf · 5m / OHLC / Volume / ^1 indicators"
// strip. Pure presentational; data comes from the terminal layout.

import { ChevronDown, ChevronsUpDown } from 'lucide-react';
import { cn } from '@/lib/utils';
import { compactVolume } from '@/lib/fno/terminalFormat';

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

const fmt2 = (v: number | null | undefined): string =>
  v == null ? '—' : v.toFixed(2);

export type ChartSourceBadge = 'upstream-auth' | 'upstream-anon' | 'yahoo' | null;

const SOURCE_PILL: Record<Exclude<ChartSourceBadge, null>, { label: string; tone: string; title: string }> = {
  'upstream-auth': {
    label: 'Exchange feed',
    tone: 'bg-gain/10 text-gain ring-gain/30',
    title: 'Candles come from the live exchange feed.',
  },
  'upstream-anon': {
    label: 'Exchange feed',
    tone: 'bg-primary/10 text-primary ring-primary/30',
    title: 'Candles come from the exchange feed.',
  },
  yahoo: {
    label: 'Approximate',
    tone: 'bg-warning/10 text-warning ring-warning/30',
    title: 'Exchange candles are not available for this contract. These bars follow a continuous futures series scaled to the current price, so single bars can differ.',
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
  volumeUp = true,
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
  /** Direction of the candle the volume belongs to. */
  volumeUp?: boolean;
  indicatorCount?: number;
  onPickTimeframe?: () => void;
  source?: ChartSourceBadge;
}) {
  const positive = (changePct ?? 0) >= 0;
  return (
    <div
      className="pointer-events-none absolute left-3 top-2 z-30 max-w-[80%] space-y-1 text-[12px] leading-tight"
      aria-label="Chart summary"
    >
      <div className="flex items-baseline gap-1.5 text-foreground">
        {symbolParts ? (
          <span className="pointer-events-auto flex items-baseline gap-1.5 text-[14px] font-semibold">
            <button
              type="button"
              onClick={symbolParts.onPickSymbol}
              className="underline decoration-foreground/70 underline-offset-4 active:text-primary"
              aria-label={`Change symbol (currently ${symbolParts.symbol})`}
            >
              {symbolParts.symbol}
            </button>
            {symbolParts.expiry && (
              <button
                type="button"
                onClick={symbolParts.onPickExpiry}
                className="underline decoration-foreground/70 underline-offset-4 active:text-primary"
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
            className="pointer-events-auto text-[13px] font-semibold underline decoration-primary/60 underline-offset-2"
          >
            {symbolLabel}
          </button>
        )}
        <span className="text-[13px] text-muted-foreground">· {timeframe}</span>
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
        <div className={cn('text-[13px] font-medium tabular-nums', positive ? 'text-[#089981]' : 'text-[#F23645]')}>
          {fmt2(ltp)}
          {/* Suppress the change block when both the % and absolute are 0:
            * the upstream chain / batch-tick endpoints publish 0/0 on weekends and
            * pre-open when they have no previous-close reference, and showing
            * "(+0.00%)" on the chart hero looks like a stale/broken number. */}
          {changePct != null && !(changePct === 0 && (changeAbs == null || changeAbs === 0)) && (
            <span className="ml-2">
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
        <div className="text-muted-foreground">
          Volume <span className={cn('ml-1 tabular-nums', volumeUp ? 'text-[#089981]' : 'text-[#F23645]')}>{compactVolume(volume)}</span>
        </div>
      )}
      {indicatorCount > 0 && (
        <div className="text-[11px] text-muted-foreground">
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
  onChain,
  onToggleWatchlist,
  inWatchlist,
  mode,
  onModeChange,
}: {
  clock: string;
  marketOpen: boolean;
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
      className="flex shrink-0 items-center gap-2 overflow-x-auto scrollbar-none bg-background px-3 py-1.5"
    >
      <span
        className={cn(
          'flex h-8 shrink-0 items-center rounded-full border px-3 text-[12px] font-medium tabular-nums',
          marketOpen ? 'border-gain/70 text-foreground' : 'border-border text-muted-foreground',
        )}
        title={marketOpen ? 'Market open' : 'Market closed'}
      >
        {clock}
      </span>
      <button
        type="button"
        onClick={onPositions}
        className="flex shrink-0 items-center gap-1.5 h-8 rounded-full bg-card px-3 text-[12px] font-medium text-foreground active:bg-muted"
      >
        <PositionsGlyph /> Positions
      </button>
      <button
        type="button"
        onClick={onSearch}
        className="flex shrink-0 items-center gap-1.5 h-8 rounded-full bg-card px-3 text-[12px] font-medium text-foreground active:bg-muted"
      >
        <SearchGlyph /> Search
      </button>
      {onChain && (
        <button
          type="button"
          onClick={onChain}
          className="flex shrink-0 items-center gap-1.5 h-8 rounded-full bg-card px-3 text-[12px] font-medium text-foreground active:bg-muted"
          aria-label="Option chain"
        >
          <ChainGlyph /> Option Chain
        </button>
      )}
      {onLayout && (
        <button
          type="button"
          onClick={onLayout}
          className="flex shrink-0 items-center gap-1.5 h-8 rounded-full bg-card px-3 text-[12px] font-medium text-foreground active:bg-muted"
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
            'flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-card px-3 text-[12px] font-medium active:bg-muted',
            inWatchlist ? 'text-primary' : 'text-foreground',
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
