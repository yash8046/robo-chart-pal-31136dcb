import { useEffect, useRef, useState } from 'react';
import { Pencil, BarChart3, Bell, Magnet, Activity, Trash2, Eye, EyeOff, Check, RotateCcw, Pin } from 'lucide-react';
import { useDockOrder, type DockItemId } from '@/hooks/useDockOrder';
import { usePinnedTools } from '@/hooks/usePinnedTools';
import ToolBottomSheet from '@/components/ToolBottomSheet';
import DrawingToolsSheet from '@/components/DrawingToolsSheet';
import { categories, type DrawingMode, type DrawingLine } from '@/components/ChartDrawingTools';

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
  const pressTimerRef = useRef<number | null>(null);

  // Drag state
  const dragFromRef = useRef<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);

  const visibleOrder = editMode ? order : order.filter((id) => !isHidden(id));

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

  return (
    <>
      <div
        data-bottom-dock
        className="fixed left-0 right-0 z-[140] flex items-center border-t"
        style={{
          bottom: bottomOffset,
          height: 56,
          background: '#0F1525',
          borderColor: 'rgba(255,255,255,0.06)',
          paddingBottom: 'max(env(safe-area-inset-bottom, 0px), 0px)',
        }}
        onContextMenu={(e) => {
          if (!editMode) {
            e.preventDefault();
            setEditMode(true);
          }
        }}
      >
        {/* Edit-mode header bar (left) */}
        {editMode && (
          <div className="flex items-center gap-1.5 px-2 h-full border-r border-white/5">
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

        {/* Items row — scrollable horizontally if needed */}
        <div className="flex-1 flex items-center gap-1 px-2 overflow-x-auto scrollbar-thin h-full">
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

      {/* DRAW BOTTOM SHEET */}
      <ToolBottomSheet
        open={drawSheetOpen}
        onClose={() => setDrawSheetOpen(false)}
        title="Drawing Tools"
        bottomOffset={56 + bottomOffset}
        heightPct={60}
      >
        {/* Quick actions row */}
        <div className="flex items-center gap-2 px-2 pb-2 mb-2 border-b border-white/5">
          <button
            onClick={() => { setDrawingMode('none'); setDrawSheetOpen(false); }}
            className={`flex-1 px-3 py-2 rounded-lg text-xs font-semibold transition-colors active:scale-95 ${
              drawingMode === 'none' ? 'bg-primary/15 text-primary' : 'text-muted-foreground hover:text-foreground hover:bg-white/5'
            }`}
          >
            Select
          </button>
          <button
            onClick={onUndo}
            disabled={!canUndo}
            className="px-3 py-2 rounded-lg text-xs font-semibold text-muted-foreground hover:text-foreground hover:bg-white/5 active:scale-95 disabled:opacity-30"
          >
            Undo
          </button>
          <button
            onClick={onRedo}
            disabled={!canRedo}
            className="px-3 py-2 rounded-lg text-xs font-semibold text-muted-foreground hover:text-foreground hover:bg-white/5 active:scale-95 disabled:opacity-30"
          >
            Redo
          </button>
        </div>

        {/* Categories list */}
        <div className="space-y-3 pb-4">
          {categories.map((cat) => (
            <div key={cat.name}>
              <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground/70">
                {cat.name}
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {cat.tools.map((tool) => {
                  const active = drawingMode === tool.mode;
                  const pinned = isPinned(tool.mode);
                  const ToolIcon = tool.icon;
                  return (
                    <div key={tool.mode} className="relative">
                      <button
                        onClick={() => {
                          setDrawingMode(tool.mode);
                          setDrawSheetOpen(false);
                        }}
                        className={`w-full flex flex-col items-center justify-center gap-1 px-1 py-2.5 rounded-lg text-[10px] font-medium transition-all active:scale-95 ${
                          active
                            ? 'bg-primary/15 text-primary border border-primary/30'
                            : 'text-foreground/85 hover:bg-white/5 border border-white/5'
                        }`}
                      >
                        <ToolIcon className="w-4 h-4" />
                        <span className="truncate w-full text-center leading-tight">{tool.label}</span>
                      </button>
                      <button
                        onClick={(e) => { e.stopPropagation(); togglePin(tool.mode); }}
                        className={`absolute top-1 right-1 w-5 h-5 rounded-full flex items-center justify-center transition-colors ${
                          pinned ? 'text-primary' : 'text-muted-foreground/30 hover:text-muted-foreground'
                        }`}
                        title={pinned ? 'Unpin' : 'Pin to quick access'}
                        aria-label={pinned ? 'Unpin tool' : 'Pin tool'}
                      >
                        <Pin className="w-3 h-3" fill={pinned ? 'currentColor' : 'none'} />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </ToolBottomSheet>
    </>
  );
}
