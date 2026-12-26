import { useEffect, useMemo, useRef, useState } from 'react';
import { Pencil, CandlestickChart, BarChart3, BarChart2, Bell, Magnet, Activity, Trash2, Eye, EyeOff, Check, RotateCcw, Pin, Wrench, X, Sparkles, Columns2, Workflow, Anchor, Settings2 } from 'lucide-react';
import { useDockOrder, type DockItemId } from '@/hooks/useDockOrder';
import { useReorderDrag } from '@/hooks/useReorderDrag';
import { usePinnedTools } from '@/hooks/usePinnedTools';
import ToolBottomSheet from '@/components/ToolBottomSheet';
import DrawingToolsSheet from '@/components/DrawingToolsSheet';
import ChartTypeMenu from '@/components/ChartTypeMenu';
import ChartSettingsSheet from '@/components/chart/ChartSettingsSheet';
import type { ChartType } from '@/lib/chartTypes';
import { categories, type DrawingMode, type DrawingLine } from '@/components/ChartDrawingTools';

const RECENTS_KEY = 'algoinsight_recent_tools';
const MOST_USED_FALLBACK: DrawingMode[] = ['trendline', 'hline', 'fib_retracement', 'rectangle', 'text', 'price_range'];

interface BottomToolDockProps {
  /** Drawing tools */
  drawingMode: DrawingMode;
  setDrawingMode: (m: DrawingMode) => void;
  drawings: DrawingLine[];
  onClearAll: () => void;
  onUpdateAllDrawings?: (updates: Pick<DrawingLine, 'visible' | 'locked'>) => void;
  onUndo?: () => void;
  onRedo?: () => void;
  canUndo?: boolean;
  canRedo?: boolean;

  /** Indicators */
  indicatorsCount: number;
  onOpenIndicators: () => void;

  /** Alerts */
  alertsCount: number;
  onOpenAlerts: () => void;

  /** Magnet mode */
  magnetMode: boolean;
  onToggleMagnet: () => void;

  /** Patterns toggle */
  showPatterns?: boolean;
  onTogglePatterns?: () => void;

  /** Chart type picker (rendered as a trailing pill in the dock). */
  chartType?: ChartType;
  onChartTypeChange?: (t: ChartType) => void;

  /** Smart Tools panel — auto drawings + bar replay. */
  onOpenSmart?: () => void;
  smartActive?: boolean;

  /** Smart Money Concepts (SMC) panel. */
  onOpenSmc?: () => void;
  smcActive?: boolean;

  /** Anchored VWAP panel. */
  onOpenAvwap?: () => void;
  avwapActive?: boolean;

  /** Volume Profile panel. */
  onOpenVolProfile?: () => void;
  volProfileActive?: boolean;

  /** Position relative to viewport bottom (px). Default 0 — sits flush on bottom of chart container. */
  bottomOffset?: number;
  /** Render pinned/recents rail in normal layout flow so it reserves chart space. */
  railInline?: boolean;
}

const LONG_PRESS_MS = 500;

const ITEM_META: Record<DockItemId, { icon: any; label: string }> = {
  draw:       { icon: Pencil,          label: 'Draw' },
  candles:    { icon: CandlestickChart, label: 'Candles' },
  smart:      { icon: Sparkles,        label: 'Smart' },
  smc:        { icon: Workflow,        label: 'SMC' },
  avwap:      { icon: Anchor,           label: 'AVWAP' },
  volprofile: { icon: BarChart2,        label: 'Vol Profile' },
  split:      { icon: Columns2,         label: 'Split' },
  indicators: { icon: BarChart3,        label: 'Indicators' },
  alerts:     { icon: Bell,             label: 'Alerts' },
  magnet:     { icon: Magnet,           label: 'Magnet' },
  patterns:   { icon: Activity,        label: 'Patterns' },
  clear:      { icon: Trash2,           label: 'Clear' },
  settings:   { icon: Settings2,        label: 'Settings' },
};

export default function BottomToolDock({
  drawingMode, setDrawingMode, drawings, onClearAll, onUpdateAllDrawings, onUndo, onRedo, canUndo, canRedo,
  indicatorsCount, onOpenIndicators,
  alertsCount, onOpenAlerts,
  magnetMode, onToggleMagnet,
  showPatterns, onTogglePatterns,
  chartType, onChartTypeChange,
  onOpenSmart, smartActive,
  onOpenSmc, smcActive,
  onOpenAvwap, avwapActive,
  onOpenVolProfile, volProfileActive,
  bottomOffset = 0,
  railInline = false,
}: BottomToolDockProps) {
  const { order, isHidden, toggleHidden, reorder, reset } = useDockOrder();
  const { pinnedTools, togglePin, isPinned, reorderPinned } = usePinnedTools();
  const [editMode, setEditMode] = useState(false);
  const [drawSheetOpen, setDrawSheetOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [pinPickerOpen, setPinPickerOpen] = useState(false);
  const [recentTools, setRecentTools] = useState<DrawingMode[]>([]);
  const pressTimerRef = useRef<number | null>(null);

  // Fullscreen detection — observes body class set by ChartsPage
  const [isFullscreen, setIsFullscreen] = useState<boolean>(
    typeof document !== 'undefined' && document.body.classList.contains('charts-fullscreen')
  );
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const update = () => setIsFullscreen(document.body.classList.contains('charts-fullscreen'));
    const mo = new MutationObserver(update);
    mo.observe(document.body, { attributes: true, attributeFilter: ['class'] });
    update();
    return () => mo.disconnect();
  }, []);

  // Split-screen state mirror — ChartsPage broadcasts `chart:compare-state`.
  const [splitActive, setSplitActive] = useState(false);
  useEffect(() => {
    const onState = (e: Event) => {
      const detail = (e as CustomEvent).detail as { active?: boolean } | undefined;
      setSplitActive(!!detail?.active);
    };
    window.addEventListener('chart:compare-state', onState as EventListener);
    return () => window.removeEventListener('chart:compare-state', onState as EventListener);
  }, []);

  // Landscape-on-phone detection (height-constrained)
  const [isLandscapeSmall, setIsLandscapeSmall] = useState(false);
  const [isLargeViewport, setIsLargeViewport] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia('(orientation: landscape) and (max-height: 500px)');
    const largeMq = window.matchMedia('(min-width: 700px)');
    const update = () => {
      const viewport = window.visualViewport;
      const width = viewport?.width ?? window.innerWidth;
      const height = viewport?.height ?? window.innerHeight;
      setIsLandscapeSmall(width > height && height <= 560);
      setIsLargeViewport(width >= 700 || largeMq.matches);
    };
    update();
    mq.addEventListener('change', update);
    largeMq.addEventListener('change', update);
    window.visualViewport?.addEventListener('resize', update);
    window.addEventListener('resize', update);
    return () => {
      mq.removeEventListener('change', update);
      largeMq.removeEventListener('change', update);
      window.visualViewport?.removeEventListener('resize', update);
      window.removeEventListener('resize', update);
    };
  }, []);
  // On landscape phones (small height), move pinned tools INTO the bottom toolbar
  // (matches behavior on larger screens). Otherwise keep the left-side rail.
  const bottomPinnedLayout = isLandscapeSmall || isLargeViewport;
  const inlineShortcutRail = railInline;
  const effectiveBottomOffset = isFullscreen ? 0 : bottomOffset;
  const safeTopInset = 'var(--app-safe-area-inset-top, env(safe-area-inset-top, 0px))';
  const safeRightInset = 'var(--app-safe-area-inset-right, env(safe-area-inset-right, 0px))';
  // If the app's MobileBottomNav is rendered below us, IT owns the safe-area
  // inset. Adding our own would create a visible gap (Android gesture nav).
  const [hasBottomNavBelow, setHasBottomNavBelow] = useState(false);
  useEffect(() => {
    const check = () => setHasBottomNavBelow(!!document.querySelector('[data-mobile-bottom-nav]'));
    check();
    const obs = new MutationObserver(check);
    obs.observe(document.body, { childList: true, subtree: true });
    return () => obs.disconnect();
  }, []);
  const safeBottomInset = hasBottomNavBelow
    ? '0px'
    : 'var(--app-safe-area-inset-bottom, env(safe-area-inset-bottom, 0px))';
  const safeLeftInset = 'var(--app-safe-area-inset-left, env(safe-area-inset-left, 0px))';

  // Keep the full dock visible in fullscreen so chart tools stay immediately accessible.
  const compact = false;
  const [fabOpen, setFabOpen] = useState(false);

  // (drag state lives inside useReorderDrag — see dockReorder / pinnedReorder below)

  // Measure the dock's distance from the viewport bottom so the floating
  // shortcut rail can sit directly above it (handles in-flow dock layouts
  // where the dock is pushed up by MobileBottomNav).
  const dockRef = useRef<HTMLDivElement | null>(null);
  const [dockBottomInset, setDockBottomInset] = useState<number>(0);
  const [dockHeightPx, setDockHeightPx] = useState<number>(56);
  const [chartTopInset, setChartTopInset] = useState<number>(0);
  useEffect(() => {
    const el = dockRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      const vh = window.visualViewport?.height ?? window.innerHeight;
      const inset = Math.max(0, Math.round(vh - rect.bottom));
      setDockBottomInset(inset);
      setDockHeightPx(Math.max(0, Math.round(rect.height)));
      // Find nearest chart container (TradingChart wraps chart in flex column)
      // and use its top so the rail aligns with the chart, not above the header.
      const chartArea = el.parentElement?.querySelector('[data-chart-area]') as HTMLElement | null;
      if (chartArea) {
        const cr = chartArea.getBoundingClientRect();
        setChartTopInset(Math.max(0, Math.round(cr.top)));
      } else {
        // Fallback: align rail top with the dock's parent
        const parent = el.parentElement;
        if (parent) {
          const pr = parent.getBoundingClientRect();
          setChartTopInset(Math.max(0, Math.round(pr.top)));
        }
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    if (el.parentElement) ro.observe(el.parentElement);
    window.visualViewport?.addEventListener('resize', update);
    window.visualViewport?.addEventListener('scroll', update);
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    document.addEventListener('transitionend', update, true); // the bar above or below has finished moving
    return () => {
      ro.disconnect();
      window.visualViewport?.removeEventListener('resize', update);
      window.visualViewport?.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
      document.removeEventListener('transitionend', update, true);
    };
  }, [isFullscreen, isLandscapeSmall, isLargeViewport]);

  const visibleOrder = editMode ? order : order.filter((id) => !isHidden(id));

  // Long-press drag reordering — works the same on touch and mouse.
  const dockReorder = useReorderDrag(visibleOrder.length, (from, to) => {
    const fromId = visibleOrder[from];
    const toId = visibleOrder[to];
    const a = order.indexOf(fromId);
    const b = order.indexOf(toId);
    if (a !== -1 && b !== -1) reorder(a, b);
  }, 'dock');
  const pinnedReorder = useReorderDrag(pinnedTools.length, (from, to) => {
    reorderPinned(from, to);
  }, 'pinned');
  const pinnedToolMeta = useMemo(() => {
    const map = new Map<DrawingMode, { icon: any; label: string }>();
    for (const cat of categories) {
      for (const tool of cat.tools) map.set(tool.mode, { icon: tool.icon, label: tool.label });
    }
    return map;
  }, []);
  const mostUsedTools = (recentTools.length > 0 ? recentTools : MOST_USED_FALLBACK).filter((mode) => pinnedToolMeta.has(mode));

  useEffect(() => {
    const readRecents = () => {
      try { setRecentTools(JSON.parse(localStorage.getItem(RECENTS_KEY) || '[]') as DrawingMode[]); } catch { setRecentTools([]); }
    };
    readRecents();
    const onStorage = (e: StorageEvent) => { if (e.key === RECENTS_KEY) readRecents(); };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const clearLongPress = () => {
    if (pressTimerRef.current) {
      window.clearTimeout(pressTimerRef.current);
      pressTimerRef.current = null;
    }
  };

  const startLongPress = () => {
    clearLongPress();
    pressTimerRef.current = window.setTimeout(() => {
      setEditMode(true);
      try { (navigator as any).vibrate?.(15); } catch {}
    }, LONG_PRESS_MS);
  };

  // Tap outside dock exits edit mode
  useEffect(() => {
    if (!editMode) return;
    const onPointerDown = (e: PointerEvent) => {
      const t = e.target as HTMLElement;
      if (!t.closest('[data-bottom-dock]')) setEditMode(false);
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, [editMode]);

  const handleItemTap = (id: DockItemId) => {
    if (editMode) return; // taps disabled in edit mode
    switch (id) {
      case 'draw':       setDrawSheetOpen(true); break;
      case 'candles':    onChartTypeChange?.('candles'); break;
      case 'smart':      onOpenSmart?.(); break;
      case 'smc':        onOpenSmc?.(); break;
      case 'avwap':      onOpenAvwap?.(); break;
      case 'volprofile': onOpenVolProfile?.(); break;
      case 'split':      window.dispatchEvent(new CustomEvent('chart:toggle-compare')); break;
      case 'indicators': onOpenIndicators();     break;
      case 'alerts':     onOpenAlerts();         break;
      case 'magnet':     onToggleMagnet();       break;
      case 'patterns':   onTogglePatterns?.();   break;
      case 'clear':      if (drawings.length > 0) onClearAll(); break;
      case 'settings':   setSettingsOpen(true); break;
    }
  };

  const isItemActive = (id: DockItemId): boolean => {
    switch (id) {
      case 'draw':       return drawingMode !== 'none';
      case 'candles':    return chartType === 'candles';
      case 'smart':      return !!smartActive;
      case 'smc':        return !!smcActive;
      case 'avwap':      return !!avwapActive;
      case 'volprofile': return !!volProfileActive;
      case 'split':      return splitActive;
      case 'indicators': return indicatorsCount > 0;
      case 'alerts':     return alertsCount > 0;
      case 'magnet':     return magnetMode;
      case 'patterns':   return !!showPatterns;
      case 'clear':      return false;
      default:           return false;
    }
  };

  const itemBadge = (id: DockItemId): number | null => {
    if (id === 'indicators' && indicatorsCount > 0) return indicatorsCount;
    if (id === 'alerts' && alertsCount > 0) return alertsCount;
    if (id === 'clear' && drawings.length > 0) return drawings.length;
    return null;
  };

  const renderToolShortcut = (mode: DrawingMode, labelPrefix?: string, pinnedIdx?: number) => {
    const meta = pinnedToolMeta.get(mode);
    if (!meta) return null;
    const Icon = meta.icon;
    const active = drawingMode === mode;
    const draggable = typeof pinnedIdx === 'number' && pinnedTools.length > 1 && isPinned(mode);
    const dragProps = draggable ? pinnedReorder.itemProps(pinnedIdx!) : {};
    const isOver = draggable && pinnedReorder.isDragOver(pinnedIdx!);
    const isMe = draggable && pinnedReorder.isBeingDragged(pinnedIdx!);
    return (
      <button
        key={`${labelPrefix || 'pinned'}-${mode}`}
        {...dragProps}
        onClick={() => {
          if (pinnedReorder.isDragging) return;
          setDrawingMode(active ? 'none' : mode);
        }}
        className="h-9 w-9 rounded-xl flex items-center justify-center flex-shrink-0 active:scale-95"
        style={{
          color: active ? 'hsl(var(--primary))' : 'hsl(var(--foreground) / 0.78)',
          background: isOver
            ? 'hsl(var(--primary) / 0.28)'
            : active ? 'hsl(var(--primary) / 0.14)' : 'hsl(var(--foreground) / 0.04)',
          border: isOver
            ? '1px dashed hsl(var(--primary))'
            : '1px solid hsl(var(--border) / 0.22)',
          opacity: !isMe && pinnedReorder.isDragging ? 0.6 : 1,
          ...(draggable ? pinnedReorder.dragStyle(pinnedIdx!) : {}),
        }}
        aria-label={meta.label}
        title={draggable ? `${meta.label} — long-press to drag` : meta.label}
      >
        <Icon className="w-4 h-4" strokeWidth={active ? 2.4 : 2} />
      </button>
    );
  };

  const renderShortcutRail = () => {
    const shortcutModes = pinnedTools.length > 0 ? pinnedTools : mostUsedTools;

    const railWidth = isLandscapeSmall ? 48 : 56;
    return (
      <div
        data-bottom-dock
        data-pinned-rail="true"
        className={`${inlineShortcutRail ? 'fixed left-0 z-[141] rounded-none border-y-0 border-l-0' : 'fixed left-2 z-[141] max-h-[46vh] rounded-2xl'} chart-pinned-tools-debug flex flex-col gap-1.5 overflow-y-auto border p-1.5 scrollbar-none`}
        style={{
          top: inlineShortcutRail ? `max(${chartTopInset}px, calc(${safeTopInset} + 8px))` : undefined,
          bottom: inlineShortcutRail
            ? `calc(${dockBottomInset}px + ${dockHeightPx}px)`
            : `calc(${dockBottomInset}px + ${safeBottomInset} + 66px)`,
          paddingLeft: `max(0.375rem, ${safeLeftInset})`,
          width: inlineShortcutRail ? railWidth : undefined,
          background: 'hsl(var(--background) / 0.9)',
          borderColor: 'hsl(var(--border) / 0.28)',
          backdropFilter: 'blur(18px)',
          WebkitBackdropFilter: 'blur(18px)',
          boxShadow: inlineShortcutRail ? 'none' : '0 10px 28px hsl(var(--background) / 0.42)',
        }}
        aria-label="Pinned drawing tools"
      >
        <button
          onClick={() => setPinPickerOpen(true)}
          className="h-9 w-9 rounded-xl flex items-center justify-center flex-shrink-0 active:scale-95 transition-transform"
          style={{
            color: pinnedTools.length > 0 ? 'hsl(var(--primary))' : 'hsl(var(--foreground) / 0.72)',
            background: pinnedTools.length > 0 ? 'hsl(var(--primary) / 0.12)' : 'hsl(var(--foreground) / 0.04)',
            border: '1px solid hsl(var(--border) / 0.25)',
          }}
          aria-label="Pin drawing tools"
          title="Pin tools"
        >
          <Pin className="w-[17px] h-[17px]" fill={pinnedTools.length > 0 ? 'currentColor' : 'none'} />
        </button>
        {shortcutModes.map((mode, i) => renderToolShortcut(mode, pinnedTools.length > 0 ? 'pinned' : 'most-used', pinnedTools.length > 0 ? i : undefined))}
      </div>
    );
  };

  const renderBottomPinnedTools = () => {
    const shortcutModes = pinnedTools.length > 0 ? pinnedTools : mostUsedTools;

    return (
      <div className="flex flex-shrink-0 items-center gap-1.5 border-l pl-2 ml-1"
        style={{ borderColor: 'hsl(var(--border) / 0.28)' }}
        aria-label="Pinned drawing tools"
      >
        <button
          onClick={() => setPinPickerOpen(true)}
          className="h-9 w-9 rounded-xl flex items-center justify-center flex-shrink-0 active:scale-95 transition-transform"
          style={{
            color: pinnedTools.length > 0 ? 'hsl(var(--primary))' : 'hsl(var(--foreground) / 0.72)',
            background: pinnedTools.length > 0 ? 'hsl(var(--primary) / 0.12)' : 'hsl(var(--foreground) / 0.04)',
            border: '1px solid hsl(var(--border) / 0.25)',
          }}
          aria-label="Pin drawing tools"
          title="Pin tools"
        >
          <Pin className="w-[17px] h-[17px]" fill={pinnedTools.length > 0 ? 'currentColor' : 'none'} />
        </button>
        {shortcutModes.map((mode, i) => renderToolShortcut(mode, pinnedTools.length > 0 ? 'pinned-bottom' : 'most-used-bottom', pinnedTools.length > 0 ? i : undefined))}
      </div>
    );
  };

  // Compact FAB renderer — used in fullscreen so tools (incl. Pin via Draw sheet) stay reachable.
  const renderCompactFab = () => {
    const fabItems = order.filter((id) => !isHidden(id));
    return (
      <div
        data-bottom-dock
        data-compact="true"
        className="fixed z-[150] flex flex-col items-end gap-2 pointer-events-none"
        style={{
          right: 12,
          bottom: `calc(${effectiveBottomOffset}px + ${safeBottomInset} + 12px)`,
          paddingRight: safeRightInset,
        }}
      >
        {fabOpen && (
          <div className="flex flex-col items-end gap-1.5 pointer-events-auto animate-fade-slide-up">
            <button
              onClick={() => { setPinPickerOpen(true); setFabOpen(false); }}
              className="relative w-10 h-10 rounded-full flex items-center justify-center active:scale-90 transition-transform"
              style={{
                background: pinnedTools.length > 0 ? 'hsl(var(--primary) / 0.18)' : 'hsl(var(--card) / 0.92)',
                border: '1px solid hsl(var(--border) / 0.35)',
                backdropFilter: 'blur(12px)',
                WebkitBackdropFilter: 'blur(12px)',
                boxShadow: '0 2px 10px hsl(var(--background) / 0.4)',
                color: pinnedTools.length > 0 ? 'hsl(var(--primary))' : 'hsl(var(--foreground) / 0.9)',
              }}
              title="Pin tools"
              aria-label="Pin drawing tools"
            >
              <Pin className="w-[18px] h-[18px]" fill={pinnedTools.length > 0 ? 'currentColor' : 'none'} />
            </button>

            {fabItems.map((id) => {
              const meta = ITEM_META[id];
              const Icon = meta.icon;
              const active = isItemActive(id);
              const badge = itemBadge(id);
              return (
                <button
                  key={id}
                  onClick={() => { handleItemTap(id); setFabOpen(false); }}
                  className="relative w-10 h-10 rounded-full flex items-center justify-center active:scale-90 transition-transform"
                  style={{
                    background: active
                      ? 'linear-gradient(135deg, hsl(var(--primary)), hsl(205 78% 47%))'
                      : 'hsl(var(--card-bg) / 0.94)',
                    border: '1px solid hsl(var(--border-color))',
                    backdropFilter: 'blur(12px)',
                    WebkitBackdropFilter: 'blur(12px)',
                    boxShadow: active
                      ? '0 4px 14px rgba(34, 211, 238, 0.35)'
                      : '0 2px 10px hsl(var(--foreground) / 0.12)',
                    color: active ? 'hsl(var(--primary-foreground))' : 'hsl(var(--foreground) / 0.88)',
                  }}
                  title={meta.label}
                  aria-label={meta.label}
                >
                  <Icon className={`w-[18px] h-[18px] ${id === 'split' && !isLargeViewport ? 'rotate-90' : ''}`} strokeWidth={active ? 2.4 : 2} />
                  {badge != null && (
                    <span
                      className="absolute -top-1 -right-1 min-w-[16px] h-[16px] px-1 rounded-full text-[10px] font-bold flex items-center justify-center text-white"
                      style={{ background: 'hsl(var(--primary))' }}
                    >
                      {badge > 99 ? '99+' : badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}

        <button
          onClick={() => setFabOpen((v) => !v)}
          className="pointer-events-auto w-12 h-12 rounded-full flex items-center justify-center text-white active:scale-90 transition-transform"
          style={{
            background: fabOpen
              ? 'linear-gradient(135deg, #ef4444, #b91c1c)'
              : 'linear-gradient(135deg, #22d3ee, #3b82f6)',
            border: '1px solid rgba(255,255,255,0.15)',
            boxShadow: '0 6px 18px rgba(34, 211, 238, 0.35), 0 2px 6px rgba(0,0,0,0.4)',
          }}
          title={fabOpen ? 'Close tools' : 'Open tools'}
          aria-label="Toggle tools"
          aria-expanded={fabOpen}
        >
          {fabOpen ? <X className="w-5 h-5" /> : <Wrench className="w-5 h-5" />}
        </button>
      </div>
    );
  };

  return (
    <>
      <ChartSettingsSheet open={settingsOpen} onClose={() => setSettingsOpen(false)} />
      {compact ? renderCompactFab() : (
      <>
      {!bottomPinnedLayout && renderShortcutRail()}
      <div
        ref={dockRef}
        data-bottom-dock
        data-compact="false"
        className="chart-bottom-toolbar-debug relative left-0 right-0 z-[140] flex flex-col border-t flex-shrink-0"
        style={{
          minHeight: isLandscapeSmall ? 'clamp(42px, 13dvh, 54px)' : 56,
          background: 'hsl(var(--background) / 0.98)',
          borderColor: 'hsl(var(--border) / 0.35)',
          // Respect Android gesture-nav / iOS home indicator so the dock
          // (and the chart's X-axis above it) is never clipped.
          paddingBottom: `calc(${safeBottomInset} + 8px)`,
          paddingRight: safeRightInset,
          paddingLeft: safeLeftInset,
        }}
        onContextMenu={(e) => {
          // Don't hijack long-press on draggable items — that gesture is
          // reserved for drag-to-reorder (matches web behavior on Android).
          const t = e.target as HTMLElement;
          if (dockReorder.isDragging || pinnedReorder.isDragging || t.closest('[data-reorder-group]')) {
            e.preventDefault();
            e.stopPropagation();
            return;
          }
          if (!editMode) {
            e.preventDefault();
            setEditMode(true);
          }
        }}
      >
        {/* Edit-mode header bar (left) */}
        {editMode && (
          <div className="absolute left-0 bottom-0 z-10 flex items-center gap-1.5 px-2 h-14 border-r border-border" style={{ background: 'hsl(var(--background) / 0.98)' }}>
            <span className="text-[10px] font-bold uppercase tracking-wider text-primary">Edit</span>
            <button
              onClick={() => setEditMode(false)}
              className="w-7 h-7 rounded-md flex items-center justify-center text-primary hover:bg-accent active:scale-90"
              title="Done"
              aria-label="Exit edit mode"
            >
              <Check className="w-4 h-4" />
            </button>
            <button
              onClick={reset}
              className="w-7 h-7 rounded-md flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-accent active:scale-90"
              title="Reset to default"
              aria-label="Reset dock"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Items row */}
        <div className={`flex-1 flex items-center px-2 min-w-0 relative ${isLandscapeSmall ? 'h-11' : 'h-14'} ${isLandscapeSmall && !editMode && !bottomPinnedLayout ? 'justify-evenly gap-0.5' : 'gap-1'}`}>
          <div
            className="flex items-center gap-1 min-w-0 overflow-x-auto overflow-y-hidden scrollbar-none"
            style={{
              flex: '0 1 auto',
              scrollbarWidth: 'none' as any,
              msOverflowStyle: 'none' as any,
              WebkitOverflowScrolling: 'touch',
              overscrollBehaviorX: 'contain',
            }}
          >
          {visibleOrder.map((id, idx) => {
            // Render Candles as an inline ChartTypeMenu trigger so tapping it
            // opens the full chart-type picker (Candles / Hollow / Bars / Line / Area / Heikin Ashi…).
            if (id === 'candles' && !editMode && chartType && onChartTypeChange) {
              const cIsOver = dockReorder.isDragOver(idx);
              const cIsMe = dockReorder.isBeingDragged(idx);
              const cDragProps = dockReorder.itemProps(idx);
              return (
                <div
                  key={id}
                  {...cDragProps}
                  className="flex items-center justify-center flex-shrink-0"
                  style={{
                    height: isLandscapeSmall ? 40 : 48,
                    borderRadius: 10,
                    background: cIsOver ? 'hsl(var(--primary) / 0.22)' : 'transparent',
                    border: cIsOver ? '1px dashed hsl(var(--primary))' : '1px solid transparent',
                    opacity: !cIsMe && dockReorder.isDragging ? 0.55 : 1,
                    cursor: dockReorder.isDragging ? 'grabbing' : 'pointer',
                    ...dockReorder.dragStyle(idx),
                  }}
                >
                  <div style={{ pointerEvents: dockReorder.isDragging ? 'none' : undefined }}>
                    <ChartTypeMenu chartType={chartType} onChange={onChartTypeChange} variant="dock" />
                  </div>
                </div>
              );
            }


            const meta = ITEM_META[id];
            const Icon = meta.icon;
            const active = isItemActive(id);
            const badge = itemBadge(id);
            const hidden = isHidden(id);
            const isOver = dockReorder.isDragOver(idx);
            const isMe = dockReorder.isBeingDragged(idx);
            const dragProps = dockReorder.itemProps(idx);

            return (
              <div
                key={id}
                {...dragProps}
                role="button"
                tabIndex={editMode ? -1 : 0}
                aria-label={meta.label}
                onClick={() => {
                  if (dockReorder.isDragging) return;
                  handleItemTap(id);
                }}
                onKeyDown={(e) => {
                  if (editMode || dockReorder.isDragging) return;
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    handleItemTap(id);
                  }
                }}
                className="flex flex-col items-center justify-center flex-shrink-0"
                style={{
                  width: isLandscapeSmall ? (editMode ? 56 : 50) : (editMode ? 64 : 56),
                  height: isLandscapeSmall ? 40 : 48,
                  borderRadius: 10,
                  background: isOver
                    ? 'hsl(var(--primary) / 0.22)'
                    : editMode
                      ? 'hsl(var(--accent) / 0.5)'
                      : 'transparent',
                  border: isOver
                    ? '1px dashed hsl(var(--primary))'
                    : editMode
                      ? '1px dashed hsl(var(--border-color))'
                      : '1px solid transparent',
                  opacity: !isMe && dockReorder.isDragging
                    ? 0.55
                    : (hidden ? 0.4 : 1),
                  cursor: dockReorder.isDragging ? 'grabbing' : 'pointer',
                  ...dockReorder.dragStyle(idx),
                }}
              >
                <div
                  className="relative w-full h-full flex flex-col items-center justify-center gap-0.5 active:scale-95 transition-transform"
                  style={{
                    color: active ? 'hsl(var(--primary))' : 'hsl(var(--foreground) / 0.82)',
                  }}
                >
                  <div className="relative">
                    <Icon className={`${isLandscapeSmall ? 'w-4 h-4' : 'w-[18px] h-[18px]'} ${id === 'split' && !isLargeViewport ? 'rotate-90' : ''}`} strokeWidth={active ? 2.4 : 2} />
                    {badge != null && (
                      <span
                        className="absolute -top-1.5 -right-2 min-w-[14px] h-[14px] px-1 rounded-full text-[10px] font-bold flex items-center justify-center text-white"
                        style={{ background: 'hsl(var(--primary))' }}
                      >
                        {badge > 99 ? '99+' : badge}
                      </span>
                    )}
                  </div>
                  <span
                    className={`${isLandscapeSmall ? 'text-[10px]' : 'text-[10px]'} font-medium leading-none tracking-tight`}
                    style={{ color: active ? 'hsl(var(--primary))' : 'hsl(var(--muted-foreground) / 0.9)' }}
                  >
                    {meta.label}
                  </span>
                </div>

                {editMode && (
                  <button
                    onClick={(e) => { e.stopPropagation(); toggleHidden(id); }}
                    className="absolute mt-12 w-5 h-5 rounded-full flex items-center justify-center text-[10px] active:scale-90"
                    style={{
                      background: 'hsl(var(--card-bg) / 0.96)',
                      border: '1px solid hsl(var(--border-color))',
                      transform: 'translateY(8px)',
                      color: hidden ? 'hsl(var(--muted-foreground) / 0.65)' : 'hsl(var(--primary))',
                    }}
                    title={hidden ? 'Show' : 'Hide'}
                    aria-label={hidden ? 'Show item' : 'Hide item'}
                  >
                    {hidden ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                  </button>
                )}
              </div>
            );
          })}
          </div>
          {bottomPinnedLayout && renderBottomPinnedTools()}
          {/* Smart tools moved to header. Chart-type picker is now integrated as the "Candles" dock item. */}
        </div>
      </div>
      </>
      )}

      {/* DRAW BOTTOM SHEET */}
        <ToolBottomSheet
        open={drawSheetOpen || pinPickerOpen}
        onClose={() => { setDrawSheetOpen(false); setPinPickerOpen(false); }}
        title="Drawing Tools"
        bottomOffset={isLandscapeSmall ? 54 : 56}
        heightPct={isLandscapeSmall ? 82 : 60}
      >
        <DrawingToolsSheet
          drawingMode={drawingMode}
          setDrawingMode={setDrawingMode}
          onClose={() => { setDrawSheetOpen(false); setPinPickerOpen(false); }}
          onUndo={onUndo}
          onRedo={onRedo}
          canUndo={canUndo}
          canRedo={canRedo}
          drawings={drawings}
          onUpdateAll={onUpdateAllDrawings}
          onClearAll={onClearAll}
          isPinned={isPinned}
          togglePin={togglePin}
        />
      </ToolBottomSheet>
    </>
  );
}
