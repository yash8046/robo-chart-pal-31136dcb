import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronUp, ChevronDown, Eye, EyeOff, RotateCcw, Check } from 'lucide-react';
import { useDockOrder, type DockItemId } from '@/hooks/useDockOrder';

export interface DockItem {
  id: DockItemId;
  label: string;
  /** Rendered when NOT in edit mode (the actual interactive control). */
  render: () => ReactNode;
}

interface RightActionDockProps {
  items: DockItem[];
}

const LONG_PRESS_MS = 550;

export default function RightActionDock({ items }: RightActionDockProps) {
  const { order, isHidden, move, toggleHidden, reset } = useDockOrder();
  const [editMode, setEditMode] = useState(false);
  const pressTimerRef = useRef<number | null>(null);

  const itemMap = new Map(items.map((it) => [it.id, it]));
  // In edit mode show ALL items (including hidden so they can be re-enabled).
  // In normal mode only render visible items in their saved order.
  const visibleOrdered = order.filter((id) => !isHidden(id));
  const ordered = editMode ? order : visibleOrdered;

  const startLongPress = () => {
    clearLongPress();
    pressTimerRef.current = window.setTimeout(() => {
      setEditMode(true);
      try { (navigator as any).vibrate?.(15); } catch {}
    }, LONG_PRESS_MS);
  };

  const clearLongPress = () => {
    if (pressTimerRef.current) {
      window.clearTimeout(pressTimerRef.current);
      pressTimerRef.current = null;
    }
  };

  // Tap outside dock exits edit mode
  useEffect(() => {
    if (!editMode) return;
    const onPointerDown = (e: PointerEvent) => {
      const t = e.target as HTMLElement;
      if (!t.closest('[data-right-dock]')) setEditMode(false);
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, [editMode]);

  return (
    <div
      data-right-dock
      className="absolute top-0 right-0 bottom-0 z-30 flex flex-col items-center gap-1 py-2 px-1 border-l"
      style={{
        width: editMode ? 132 : 40,
        background: editMode ? 'rgba(11, 15, 26, 0.92)' : 'rgba(11, 15, 26, 0.6)',
        backdropFilter: 'blur(12px)',
        WebkitBackdropFilter: 'blur(12px)',
        borderColor: 'rgba(255, 255, 255, 0.04)',
        transition: 'width 200ms ease, background 200ms ease',
      }}
      onPointerDown={(e) => {
        // Only arm long-press in normal mode and only on dock background (not on a button)
        if (editMode) return;
        const t = e.target as HTMLElement;
        if (t.closest('button, input, select, [role="button"]')) return;
        startLongPress();
      }}
      onPointerUp={clearLongPress}
      onPointerLeave={clearLongPress}
      onPointerCancel={clearLongPress}
      onContextMenu={(e) => {
        // Right-click on desktop also toggles edit mode (helpful since long-press is mobile-first)
        if (!editMode) {
          e.preventDefault();
          setEditMode(true);
        }
      }}
    >
      {editMode && (
        <div className="w-full px-1 pb-1 mb-0.5 border-b border-white/5 flex items-center justify-between">
          <span className="text-[9px] font-semibold uppercase tracking-wider text-primary">Edit</span>
          <button
            onClick={() => setEditMode(false)}
            className="w-5 h-5 rounded flex items-center justify-center text-primary hover:bg-white/10"
            title="Done"
          >
            <Check className="w-3 h-3" />
          </button>
        </div>
      )}

      {ordered.map((id, idx) => {
        const item = itemMap.get(id);
        if (!item) return null;
        const hidden = isHidden(id);

        if (!editMode) {
          return <div key={id}>{item.render()}</div>;
        }

        return (
          <div
            key={id}
            className="w-full flex items-center gap-1 px-1 py-1 rounded-md"
            style={{
              background: 'rgba(255,255,255,0.03)',
              border: '1px solid rgba(255,255,255,0.05)',
              opacity: hidden ? 0.45 : 1,
            }}
          >
            <span className="text-[10px] font-medium text-foreground/85 flex-1 truncate">{item.label}</span>
            <button
              onClick={() => move(id, 'up')}
              disabled={idx === 0}
              className="w-5 h-5 rounded flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-white/10 disabled:opacity-30"
              title="Move up"
            >
              <ChevronUp className="w-3 h-3" />
            </button>
            <button
              onClick={() => move(id, 'down')}
              disabled={idx === ordered.length - 1}
              className="w-5 h-5 rounded flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-white/10 disabled:opacity-30"
              title="Move down"
            >
              <ChevronDown className="w-3 h-3" />
            </button>
            <button
              onClick={() => toggleHidden(id)}
              className={`w-5 h-5 rounded flex items-center justify-center hover:bg-white/10 ${hidden ? 'text-muted-foreground' : 'text-primary'}`}
              title={hidden ? 'Show' : 'Hide'}
            >
              {hidden ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
            </button>
          </div>
        );
      })}

      {editMode && (
        <button
          onClick={reset}
          className="mt-auto w-full flex items-center justify-center gap-1 px-2 py-1.5 rounded-md text-[10px] font-medium text-muted-foreground hover:text-foreground hover:bg-white/5 border border-white/5"
          title="Reset to default"
        >
          <RotateCcw className="w-3 h-3" />
          Reset
        </button>
      )}
    </div>
  );
}
