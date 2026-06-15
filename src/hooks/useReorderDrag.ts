import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Long-press drag-to-reorder with a real "lift" feel:
 *   • Long-press → strong haptic, item scales up, lifts with shadow.
 *   • Item follows the finger/cursor 1:1.
 *   • Other items dim/show a drop indicator on the target slot.
 *   • Drop on a sibling → reorder.
 *   • Drop elsewhere → item animates back to its origin.
 */
export function useReorderDrag(
  count: number,
  onReorder: (from: number, to: number) => void,
  groupKey: string,
  longPressMs = 300,
) {
  const [draggingFrom, setDraggingFrom] = useState<number | null>(null);
  const [overIdx, setOverIdx] = useState<number | null>(null);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [returning, setReturning] = useState(false);

  const pressTimer = useRef<number | null>(null);
  const startPos = useRef<{ x: number; y: number } | null>(null);
  const draggingRef = useRef<number | null>(null);
  const overRef = useRef<number | null>(null);

  const clearTimer = () => {
    if (pressTimer.current) { window.clearTimeout(pressTimer.current); pressTimer.current = null; }
  };

  const finish = useCallback(() => {
    const from = draggingRef.current;
    const to = overRef.current;
    const didReorder = from != null && to != null && from !== to;

    if (didReorder) {
      // Success — snap into place. Re-render places the button in its new slot;
      // setting offset to 0 with no transition keeps it visually stable.
      try { (navigator as any).vibrate?.(20); } catch {}
      onReorder(from!, to!);
      draggingRef.current = null;
      overRef.current = null;
      setDraggingFrom(null);
      setOverIdx(null);
      setOffset({ x: 0, y: 0 });
      setReturning(false);
    } else if (from != null) {
      // Animate back to origin
      try { (navigator as any).vibrate?.(8); } catch {}
      setReturning(true);
      setOffset({ x: 0, y: 0 });
      window.setTimeout(() => {
        draggingRef.current = null;
        overRef.current = null;
        setDraggingFrom(null);
        setOverIdx(null);
        setReturning(false);
      }, 220);
    }
    startPos.current = null;
    clearTimer();
  }, [onReorder]);

  // Global pointer listeners while dragging
  useEffect(() => {
    if (draggingFrom === null || returning) return;
    const onMove = (e: PointerEvent) => {
      e.preventDefault();
      if (startPos.current) {
        setOffset({
          x: e.clientX - startPos.current.x,
          y: e.clientY - startPos.current.y,
        });
      }
      const el = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
      const target = el?.closest(`[data-reorder-group="${groupKey}"]`) as HTMLElement | null;
      if (!target) { overRef.current = null; setOverIdx(null); return; }
      const idx = Number(target.dataset.reorderIdx);
      if (!Number.isNaN(idx)) { overRef.current = idx; setOverIdx(idx); }
    };
    const onUp = () => finish();
    window.addEventListener('pointermove', onMove, { passive: false });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [draggingFrom, returning, groupKey, finish]);

  const itemProps = useCallback((index: number) => ({
    'data-reorder-group': groupKey,
    'data-reorder-idx': index,
    draggable: false,
    onPointerDown: (e: React.PointerEvent) => {
      if (count <= 1) return;
      if (e.button !== undefined && e.button !== 0) return;
      e.currentTarget.setPointerCapture?.(e.pointerId);
      startPos.current = { x: e.clientX, y: e.clientY };
      clearTimer();
      pressTimer.current = window.setTimeout(() => {
        draggingRef.current = index;
        overRef.current = index;
        setDraggingFrom(index);
        setOverIdx(index);
        setOffset({ x: 0, y: 0 });
        setReturning(false);
        // Strong "lifted" haptic pattern
        try { (navigator as any).vibrate?.([12, 40, 18]); } catch {}
      }, longPressMs);
    },
    onPointerMove: (e: React.PointerEvent) => {
      // Cancel pending long-press if the user starts scrolling/swiping
      if (pressTimer.current && startPos.current && draggingRef.current === null) {
        const dx = e.clientX - startPos.current.x;
        const dy = e.clientY - startPos.current.y;
        if (Math.hypot(dx, dy) > 8) clearTimer();
      }
    },
    onPointerUp: () => { if (draggingRef.current === null) clearTimer(); },
    onPointerLeave: () => { if (draggingRef.current === null) clearTimer(); },
    onPointerCancel: () => { if (draggingRef.current === null) clearTimer(); },
    onContextMenu: (e: React.MouseEvent) => {
      // Android WebView emits a native contextmenu during long-press. Always
      // swallow it for draggable toolbar items so it cannot open edit/reset UI.
      e.preventDefault();
      e.stopPropagation();
    },
  }), [count, groupKey, longPressMs]);

  /** Inline style for the item element — handles the lift, follow, and return animation. */
  const dragStyle = useCallback((index: number): React.CSSProperties => {
    const isMe = draggingFrom === index;
    if (!isMe) {
      return {
        touchAction: draggingFrom !== null ? 'none' : 'manipulation',
        userSelect: 'none',
        WebkitUserSelect: 'none',
        WebkitTouchCallout: 'none',
        transition: draggingFrom === null ? 'transform 200ms ease, opacity 200ms ease' : undefined,
      };
    }
    return {
      transform: `translate(${offset.x}px, ${offset.y}px) scale(${returning ? 1 : 1.15})`,
      transition: returning
        ? 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)'
        : 'transform 80ms ease-out',
      zIndex: 9999,
      filter: returning ? undefined : 'drop-shadow(0 12px 22px rgba(0,0,0,0.45))',
      pointerEvents: 'none',
      touchAction: 'none',
      userSelect: 'none',
      WebkitUserSelect: 'none',
      WebkitTouchCallout: 'none',
      willChange: 'transform',
    };
  }, [draggingFrom, offset, returning]);

  return {
    itemProps,
    dragStyle,
    draggingFrom,
    overIdx,
    isDragging: draggingFrom !== null,
    isDragOver: (i: number) => draggingFrom !== null && overIdx === i && overIdx !== draggingFrom,
    isBeingDragged: (i: number) => draggingFrom === i,
  };
}
