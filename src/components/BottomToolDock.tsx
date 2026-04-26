import { useEffect, useMemo, useRef, useState } from 'react';
import { Pencil, BarChart3, Bell, Magnet, Activity, Trash2, Eye, EyeOff, Check, RotateCcw, Pin, Wrench, X } from 'lucide-react';
import { useDockOrder, type DockItemId } from '@/hooks/useDockOrder';
import { usePinnedTools } from '@/hooks/usePinnedTools';
import ToolBottomSheet from '@/components/ToolBottomSheet';
import DrawingToolsSheet from '@/components/DrawingToolsSheet';
import { categories, type DrawingMode, type DrawingLine } from '@/components/ChartDrawingTools';

const RECENTS_KEY = 'algoinsight_recent_tools';
const MOST_USED_FALLBACK: DrawingMode[] = ['trendline', 'hline', 'fib_retracement', 'rectangle', 'text', 'price_range'];

interface BottomToolDockProps {
  /** Drawing tools */
  drawingMode: DrawingMode;
  setDrawingMode: (m: DrawingMode) => void;
  drawings: DrawingLine[];
  onClearAll: () => void;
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

  /** Position relative to viewport bottom (px). Default 0 — sits flush on bottom of chart container. */
  bottomOffset?: number;
}

const LONG_PRESS_MS = 500;

const ITEM_META: Record<DockItemId, { icon: any; label: string }> = {
  draw:       { icon: Pencil,    label: 'Draw' },
  indicators: { icon: BarChart3, label: 'Indicators' },
  alerts:     { icon: Bell,      label: 'Alerts' },
  magnet:     { icon: Magnet,    label: 'Magnet' },
  patterns:   { icon: Activity,  label: 'Patterns' },
  clear:      { icon: Trash2,    label: 'Clear' },
};

export default function BottomToolDock({
  drawingMode, setDrawingMode, drawings, onClearAll, onUndo, onRedo, canUndo, canRedo,
  indicatorsCount, onOpenIndicators,
  alertsCount, onOpenAlerts,
  magnetMode, onToggleMagnet,
  showPatterns, onTogglePatterns,
  bottomOffset = 0,
}: BottomToolDockProps) {
  const { order, isHidden, toggleHidden, reorder, reset } = useDockOrder();
  const { pinnedTools, togglePin, isPinned } = usePinnedTools();
  const [editMode, setEditMode] = useState(false);
  const [drawSheetOpen, setDrawSheetOpen] = useState(false);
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

  // Landscape-on-phone detection (height-constrained)
  const [isLandscapeSmall, setIsLandscapeSmall] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia('(orientation: landscape) and (max-height: 500px)');
    const update = () => setIsLandscapeSmall(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);

  // Compact (FAB) mode used in fullscreen — keeps tools accessible without occupying space
  const compact = isFullscreen;
  const [fabOpen, setFabOpen] = useState(false);

  // Drag state
  const dragFromRef = useRef<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);

  const visibleOrder = editMode ? order : order.filter((id) => !isHidden(id));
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
      case 'indicators': onOpenIndicators();     break;
      case 'alerts':     onOpenAlerts();         break;
      case 'magnet':     onToggleMagnet();       break;
      case 'patterns':   onTogglePatterns?.();   break;
      case 'clear':      if (drawings.length > 0) onClearAll(); break;
    }
  };

  const isItemActive = (id: DockItemId): boolean => {
    switch (id) {
      case 'draw':       return drawingMode !== 'none';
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

  const renderToolShortcut = (mode: DrawingMode, labelPrefix?: string) => {
    const meta = pinnedToolMeta.get(mode);
    if (!meta) return null;
    const Icon = meta.icon;
    const active = drawingMode === mode;
    return (
      <button
        key={`${labelPrefix || 'pinned'}-${mode}`}
        onClick={() => setDrawingMode(active ? 'none' : mode)}
        className="h-10 w-10 rounded-xl flex items-center justify-center flex-shrink-0 active:scale-95 transition-transform"
        style={{
          color: active ? 'hsl(var(--primary))' : 'hsl(var(--foreground) / 0.78)',
          background: active ? 'hsl(var(--primary) / 0.14)' : 'hsl(var(--foreground) / 0.04)',
          border: '1px solid hsl(var(--border) / 0.22)',
        }}
        aria-label={meta.label}
        title={meta.label}
      >
        <Icon className="w-[17px] h-[17px]" strokeWidth={active ? 2.4 : 2} />
      </button>
    );
  };

  const renderShortcutRail = () => {
    const shortcutModes = pinnedTools.length > 0 ? pinnedTools : mostUsedTools;

    return (
      <div
        data-bottom-dock
        className="fixed left-2 z-[141] flex max-h-[46vh] flex-col gap-1.5 overflow-y-auto rounded-2xl border p-1.5 scrollbar-thin"
        style={{
          bottom: `calc(${bottomOffset}px + env(safe-area-inset-bottom, 0px) + 66px)`,
          paddingLeft: 'max(0.375rem, env(safe-area-inset-left, 0px))',
          background: 'hsl(var(--background) / 0.9)',
          borderColor: 'hsl(var(--border) / 0.28)',
          backdropFilter: 'blur(18px)',
          WebkitBackdropFilter: 'blur(18px)',
          boxShadow: '0 10px 28px hsl(var(--background) / 0.42)',
        }}
        aria-label="Pinned drawing tools"
      >
        <button
          onClick={() => setPinPickerOpen(true)}
          className="h-10 w-10 rounded-xl flex items-center justify-center flex-shrink-0 active:scale-95 transition-transform"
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
        {shortcutModes.map((mode) => renderToolShortcut(mode, pinnedTools.length > 0 ? 'pinned' : 'most-used'))}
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
          bottom: `calc(${bottomOffset}px + env(safe-area-inset-bottom, 0px) + 12px)`,
          paddingRight: 'env(safe-area-inset-right, 0px)',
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
                      ? 'linear-gradient(135deg, #22d3ee, #3b82f6)'
                      : 'rgba(15, 21, 37, 0.92)',
                    border: '1px solid rgba(255,255,255,0.10)',
                    backdropFilter: 'blur(12px)',
                    WebkitBackdropFilter: 'blur(12px)',
                    boxShadow: active
                      ? '0 4px 14px rgba(34, 211, 238, 0.35)'
                      : '0 2px 10px rgba(0, 0, 0, 0.4)',
                    color: active ? 'white' : 'rgba(220, 230, 245, 0.9)',
                  }}
                  title={meta.label}
                  aria-label={meta.label}
                >
                  <Icon className="w-[18px] h-[18px]" strokeWidth={active ? 2.4 : 2} />
                  {badge != null && (
                    <span
                      className="absolute -top-1 -right-1 min-w-[16px] h-[16px] px-1 rounded-full text-[9px] font-bold flex items-center justify-center text-white"
                      style={{ background: '#22d3ee' }}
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
      {compact ? renderCompactFab() : (
      <div
        data-bottom-dock
        data-compact="false"
        className="fixed left-0 right-0 z-[140] flex flex-col border-t"
        style={{
          // In landscape on phones the bottom nav is hidden via CSS, so flush the dock to the
          // viewport bottom (no phantom gap from a no-longer-present nav reservation).
          bottom: isLandscapeSmall ? 0 : bottomOffset,
          minHeight: isLandscapeSmall ? 104 : 106,
          background: 'hsl(var(--background) / 0.98)',
          borderColor: 'hsl(var(--border) / 0.35)',
          paddingBottom: 'max(env(safe-area-inset-bottom, 0px), 0px)',
          paddingRight: 'env(safe-area-inset-right, 0px)',
          paddingLeft: 'env(safe-area-inset-left, 0px)',
        }}
        onContextMenu={(e) => {
          if (!editMode) {
            e.preventDefault();
            setEditMode(true);
          }
        }}
      >
        <div className="flex items-center gap-2 w-full h-12 px-2 border-b overflow-x-auto scrollbar-thin" style={{ borderColor: 'hsl(var(--border) / 0.18)' }}>
          <button
            onClick={() => setPinPickerOpen(true)}
            className="h-10 min-w-10 px-2.5 rounded-xl flex items-center gap-1.5 flex-shrink-0 active:scale-95 transition-transform"
            style={{
              color: pinnedTools.length > 0 ? 'hsl(var(--primary))' : 'hsl(var(--foreground) / 0.72)',
              background: pinnedTools.length > 0 ? 'hsl(var(--primary) / 0.12)' : 'hsl(var(--foreground) / 0.04)',
              border: '1px solid hsl(var(--border) / 0.25)',
            }}
            aria-label="Pin drawing tools"
            title="Pin tools"
          >
            <Pin className="w-[17px] h-[17px]" fill={pinnedTools.length > 0 ? 'currentColor' : 'none'} />
            <span className="text-[9px] font-semibold leading-none">Pinned</span>
          </button>
          {pinnedTools.length > 0
            ? pinnedTools.map((mode) => renderToolShortcut(mode))
            : mostUsedTools.map((mode) => renderToolShortcut(mode, 'most-used'))}
        </div>

        {/* Edit-mode header bar (left) */}
        {editMode && (
          <div className="absolute left-0 bottom-0 z-10 flex items-center gap-1.5 px-2 h-14 border-r border-white/5" style={{ background: 'hsl(var(--background) / 0.98)' }}>
            <span className="text-[10px] font-bold uppercase tracking-wider text-primary">Edit</span>
            <button
              onClick={() => setEditMode(false)}
              className="w-7 h-7 rounded-md flex items-center justify-center text-primary hover:bg-white/5 active:scale-90"
              title="Done"
              aria-label="Exit edit mode"
            >
              <Check className="w-4 h-4" />
            </button>
            <button
              onClick={reset}
              className="w-7 h-7 rounded-md flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-white/5 active:scale-90"
              title="Reset to default"
              aria-label="Reset dock"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Items row */}
        <div className={`flex-1 flex items-center px-2 overflow-x-auto scrollbar-thin h-14 ${isLandscapeSmall && !editMode ? 'justify-evenly gap-0.5' : 'gap-1'}`}>
          {visibleOrder.map((id, idx) => {
            const meta = ITEM_META[id];
            const Icon = meta.icon;
            const active = isItemActive(id);
            const badge = itemBadge(id);
            const hidden = isHidden(id);
            const isDragOver = editMode && dragOverIdx === idx;

            return (
              <div
                key={id}
                draggable={editMode}
                onDragStart={(e) => {
                  if (!editMode) return;
                  dragFromRef.current = idx;
                  e.dataTransfer.effectAllowed = 'move';
                  try { e.dataTransfer.setData('text/plain', id); } catch {}
                }}
                onDragOver={(e) => {
                  if (!editMode) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  setDragOverIdx(idx);
                }}
                onDragLeave={() => {
                  if (dragOverIdx === idx) setDragOverIdx(null);
                }}
                onDrop={(e) => {
                  if (!editMode) return;
                  e.preventDefault();
                  const from = dragFromRef.current;
                  if (from != null && from !== idx) reorder(from, idx);
                  dragFromRef.current = null;
                  setDragOverIdx(null);
                }}
                onDragEnd={() => {
                  dragFromRef.current = null;
                  setDragOverIdx(null);
                }}
                className="flex flex-col items-center justify-center flex-shrink-0"
                style={{
                  width: editMode ? 64 : 56,
                  height: 48,
                  borderRadius: 10,
                  background: isDragOver
                    ? 'rgba(34, 211, 238, 0.12)'
                    : editMode
                      ? 'rgba(255,255,255,0.03)'
                      : 'transparent',
                  border: editMode
                    ? `1px ${isDragOver ? 'solid' : 'dashed'} rgba(255,255,255,0.08)`
                    : '1px solid transparent',
                  opacity: hidden ? 0.4 : 1,
                  cursor: editMode ? 'grab' : 'pointer',
                  transition: 'background 150ms, border-color 150ms',
                }}
              >
                <button
                  onClick={() => handleItemTap(id)}
                  onPointerDown={() => { if (!editMode) startLongPress(); }}
                  onPointerUp={clearLongPress}
                  onPointerLeave={clearLongPress}
                  onPointerCancel={clearLongPress}
                  className="relative w-full h-full flex flex-col items-center justify-center gap-0.5 active:scale-95 transition-transform"
                  style={{
                    color: active ? '#22d3ee' : 'rgba(220, 230, 245, 0.78)',
                  }}
                  aria-label={meta.label}
                >
                  <div className="relative">
                    <Icon className="w-[18px] h-[18px]" strokeWidth={active ? 2.4 : 2} />
                    {badge != null && (
                      <span
                        className="absolute -top-1.5 -right-2 min-w-[14px] h-[14px] px-1 rounded-full text-[9px] font-bold flex items-center justify-center text-white"
                        style={{ background: '#22d3ee' }}
                      >
                        {badge > 99 ? '99+' : badge}
                      </span>
                    )}
                  </div>
                  <span
                    className="text-[9px] font-medium leading-none tracking-tight"
                    style={{ color: active ? '#22d3ee' : 'rgba(180, 195, 220, 0.65)' }}
                  >
                    {meta.label}
                  </span>
                </button>

                {editMode && (
                  <button
                    onClick={(e) => { e.stopPropagation(); toggleHidden(id); }}
                    className="absolute mt-12 w-5 h-5 rounded-full flex items-center justify-center text-[10px] active:scale-90"
                    style={{
                      background: 'rgba(15, 21, 37, 0.95)',
                      border: '1px solid rgba(255,255,255,0.1)',
                      transform: 'translateY(8px)',
                      color: hidden ? 'rgba(180,195,220,0.5)' : '#22d3ee',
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
      </div>
      )}

      {/* DRAW BOTTOM SHEET */}
      <ToolBottomSheet
        open={drawSheetOpen || pinPickerOpen}
        onClose={() => { setDrawSheetOpen(false); setPinPickerOpen(false); }}
        title="Drawing Tools"
        bottomOffset={56 + bottomOffset}
        heightPct={60}
      >
        <DrawingToolsSheet
          drawingMode={drawingMode}
          setDrawingMode={setDrawingMode}
          onClose={() => { setDrawSheetOpen(false); setPinPickerOpen(false); }}
          onUndo={onUndo}
          onRedo={onRedo}
          canUndo={canUndo}
          canRedo={canRedo}
          isPinned={isPinned}
          togglePin={togglePin}
        />
      </ToolBottomSheet>
    </>
  );
}
