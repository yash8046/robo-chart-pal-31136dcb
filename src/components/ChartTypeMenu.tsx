// Sexy chart-type picker.
// - Renders the popover via React portal to document.body so it escapes any
//   ancestor `overflow:hidden` / stacking context (the timeframe bar uses
//   overflow-x-auto, which was clipping the previous in-tree dropdown and
//   pushing it visually behind the chart).
// - Auto-flips up/down depending on available viewport space.
// - Used by both ChartsPage (top timeframe bar) and BottomToolDock.

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  CandlestickChart, ChevronDown, BarChart3, BarChart2,
  LineChart, AreaChart, Activity, LayoutGrid, Check, ChartColumn, Waypoints, Rows3,
} from 'lucide-react';
import { CHART_TYPES, loadKagiSettings, saveKagiSettings, type KagiSettings, type ChartType } from '@/lib/chartTypes';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

// Crisp custom candlestick glyph — two candles (one bull, one bear) with wicks.
// Reads its color from `currentColor` so it inherits text color like a Lucide icon.
const CandleIcon = ({ className }: { className?: string }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    {/* Bull candle (left) */}
    <line x1="8" y1="3" x2="8" y2="21" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    <rect x="5.5" y="8" width="5" height="9" rx="1" fill="currentColor" opacity="0.95" />
    {/* Bear candle (right) */}
    <line x1="16" y1="3" x2="16" y2="21" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    <rect x="13.5" y="6" width="5" height="11" rx="1" stroke="currentColor" strokeWidth="1.6" fill="none" />
  </svg>
);

const ICONS: Record<ChartType, React.ComponentType<{ className?: string }>> = {
  candles:  CandleIcon,
  hollow:   CandlestickChart,
  heikin:   BarChart3,
  bars:     BarChart2,
  line:     LineChart,
  area:     AreaChart,
  baseline: Activity,
  renko:    LayoutGrid,
  columns:  ChartColumn,
  kagi:     Waypoints,
  range:    Rows3,
};

export interface ChartTypeMenuProps {
  chartType: ChartType;
  onChange: (t: ChartType) => void;
  /** Visual style of the trigger button. */
  variant?: 'pill' | 'dock';
  /** Optional className for the trigger. */
  className?: string;
}

export default function ChartTypeMenu({
  chartType, onChange, variant = 'pill', className = '',
}: ChartTypeMenuProps) {
  const [open, setOpen] = useState(false);
  const [kagi, setKagi] = useState(loadKagiSettings);
  const updateKagi = (next: KagiSettings) => { setKagi(next); saveKagiSettings(next); };
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number; placement: 'above' | 'below' } | null>(null);

  const current = CHART_TYPES.find((t) => t.value === chartType) ?? CHART_TYPES[0];
  const CurrentIcon = ICONS[current.value] ?? CandlestickChart;

  // Compute popover position relative to the trigger every time it opens
  // (and on resize/scroll) so it always lands flush against the button.
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const btn = btnRef.current;
      if (!btn) return;
      const rect = btn.getBoundingClientRect();
      const menuW = 220;
      const menuH = Math.min(vhHeight(), 8 + CHART_TYPES.length * 44 + (chartType === 'kagi' ? 160 : 40));
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      // Prefer placing above when the button sits in the bottom 40% of the screen
      const placeAbove = rect.top > vh * 0.6;
      const top = placeAbove
        ? Math.max(8, rect.top - menuH - 6)
        : Math.min(vh - menuH - 8, rect.bottom + 6);
      const left = Math.min(vw - menuW - 8, Math.max(8, rect.right - menuW));
      setPos({ top, left, placement: placeAbove ? 'above' : 'below' });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, chartType]);

  // Close on outside click / Escape.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (menuRef.current?.contains(t) || btnRef.current?.contains(t)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const triggerCls = variant === 'dock'
    ? `flex flex-col items-center justify-center gap-0.5 p-0 flex-shrink-0 rounded-[10px] active:scale-95 transition-transform [&_svg]:size-[18px] ${className}`
    : `h-7 px-2 rounded-md flex items-center gap-1 text-[10px] font-semibold transition-colors active:scale-90 ${className}`;

  const triggerStyle = variant === 'dock'
    ? {
        width: 56, height: 48,
        background: open
          ? 'hsl(var(--primary) / 0.10)'
          : 'transparent',
        border: '1px solid transparent',
        borderRadius: 10,
        color: open ? 'hsl(var(--primary))' : 'hsl(var(--foreground) / 0.82)',
      } as React.CSSProperties
    : {
        background: 'hsl(var(--card-bg))',
        border: '1px solid hsl(var(--border-color))',
        color: 'hsl(var(--muted-foreground))',
      } as React.CSSProperties;

  return (
    <>
      <Button variant="ghost"
        ref={btnRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={triggerCls}
        style={triggerStyle}
        title="Chart type"
        aria-label="Chart type"
        aria-haspopup="menu"
        aria-expanded={open}
      >
        {variant === 'dock' ? (
          <>
            <CurrentIcon className="w-[18px] h-[18px]" />
            <span className="text-[10px] font-medium leading-none tracking-tight text-muted-foreground/90">
              {current.short}
            </span>
          </>
        ) : (
          <>
            <CurrentIcon className="w-3.5 h-3.5" />
            <span className="uppercase tracking-wide">{current.short}</span>
            <ChevronDown className={`w-3 h-3 opacity-70 transition-transform ${open ? 'rotate-180' : ''}`} />
          </>
        )}
      </Button>

      {open && pos && typeof document !== 'undefined' && createPortal(
        <div
          ref={menuRef}
          role="menu"
          className="fixed z-[400] w-[220px] max-h-[calc(100dvh-16px)] overflow-y-auto rounded-xl p-1.5 shadow-2xl animate-in fade-in zoom-in-95 duration-150"
          style={{
            top: pos.top,
            left: pos.left,
            background: 'hsl(var(--background))',
            border: '1px solid hsl(var(--border-color))',
            backdropFilter: 'blur(20px)',
            WebkitBackdropFilter: 'blur(20px)',
            boxShadow: '0 24px 60px -12px rgba(0,0,0,0.55), 0 0 0 1px hsl(var(--primary) / 0.08), inset 0 1px 0 hsl(0 0% 100% / 0.06)',
            transformOrigin: pos.placement === 'above' ? 'bottom right' : 'top right',
          }}
        >
          <div className="px-2 py-1.5 flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground/80">
              Chart Type
            </span>
            <span className="text-[10px] text-muted-foreground/60">{CHART_TYPES.length}</span>
          </div>
          <div className="h-px mx-1 mb-1" style={{ background: 'linear-gradient(90deg, transparent, hsl(var(--border-color)), transparent)' }} />
          <div className="flex flex-col gap-0.5">
            {CHART_TYPES.map((t) => {
              const active = chartType === t.value;
              const Icon = ICONS[t.value] ?? CandlestickChart;
              return (
                <Button variant="ghost"
                  key={t.value}
                  role="menuitemradio"
                  aria-checked={active}
                  onClick={() => { onChange(t.value); setOpen(false); }}
                  className={`group relative min-h-11 w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[12px] font-medium transition-all active:scale-[0.98] ${
                    active ? 'text-primary' : 'text-foreground/90 hover:text-foreground'
                  }`}
                  style={{
                    background: active
                      ? 'linear-gradient(135deg, hsl(var(--primary) / 0.18) 0%, hsl(var(--primary) / 0.10) 100%)'
                      : 'transparent',
                    border: active
                      ? '1px solid hsl(var(--primary) / 0.45)'
                      : '1px solid transparent',
                  }}
                  onMouseEnter={(e) => {
                    if (!active) (e.currentTarget.style.background = 'hsl(var(--accent) / 0.5)');
                  }}
                  onMouseLeave={(e) => {
                    if (!active) (e.currentTarget.style.background = 'transparent');
                  }}
                >
                  <span
                    className="w-7 h-7 flex items-center justify-center rounded-md flex-shrink-0"
                    style={{
                      background: active
                        ? 'linear-gradient(135deg, hsl(var(--primary)), hsl(205 78% 47%))'
                        : 'hsl(var(--accent) / 0.4)',
                      boxShadow: active ? '0 4px 14px -4px hsl(var(--primary) / 0.5)' : 'none',
                      color: active ? 'hsl(var(--primary-foreground))' : 'hsl(var(--foreground))',
                    }}
                  >
                    <Icon className="w-3.5 h-3.5" />
                  </span>
                  <span className="flex-1 text-left">{t.label}</span>
                  {active && <Check className="w-3.5 h-3.5 text-primary drop-shadow-[0_0_4px_hsl(var(--primary))]" />}
                </Button>
              );
            })}
          </div>
          {chartType === 'kagi' && <div className="mt-2 space-y-2 border-t border-border p-2">
            <span className="text-xs text-muted-foreground">Reversal</span>
            <div className="flex gap-1" role="group" aria-label="Kagi reversal mode">
              {(['amount', 'percent', 'atr'] as const).map(mode => <Button key={mode} size="sm" variant={kagi.mode === mode ? 'secondary' : 'ghost'} className="min-h-11 flex-1 px-1 text-xs" aria-pressed={kagi.mode === mode} onClick={() => updateKagi({ ...kagi, mode })}>{mode === 'amount' ? 'Price' : mode === 'percent' ? '%' : 'ATR'}</Button>)}
            </div>
            <Input aria-label="Kagi reversal amount" type="number" min="0.0001" step="any" className="min-h-11" value={kagi.reversal} onChange={e => { const reversal = Number(e.target.value); if (Number.isFinite(reversal) && reversal > 0) updateKagi({ ...kagi, reversal }); }} />
            {kagi.mode === 'atr' && <label className="block text-xs text-muted-foreground">ATR period<Input aria-label="Kagi ATR period" type="number" min="1" step="1" className="mt-1 min-h-11" value={kagi.atrPeriod} onChange={e => { const atrPeriod = Number(e.target.value); if (Number.isInteger(atrPeriod) && atrPeriod > 0) updateKagi({ ...kagi, atrPeriod }); }} /></label>}
          </div>}
        </div>,
        document.body,
      )}
    </>
  );
}

function vhHeight() { return Math.max(200, window.innerHeight - 16); }
