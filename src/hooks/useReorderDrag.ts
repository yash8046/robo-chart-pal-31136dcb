import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Long-press drag-to-reorder with a real "lift" feel:
 *   • Long-press → strong haptic, item scales up, lifts with shadow.
 *   • Item follows the finger/cursor 1:1 (rAF-throttled for 60fps on Android).
 *   • Other items dim/show a drop indicator on the target slot.
 *   • Drop on a sibling → reorder.
 *   • Drop elsewhere → item animates back to its origin.
 *
 * Android notes:
 *   • `touch-action: none` on draggable items is mandatory — otherwise the
 *     WebView starts a horizontal/vertical scroll on the parent overflow
 *     container and the long-press never fires (or fires then drops the
 *     pointer mid-drag, producing the "can't rearrange" + jitter the user
 *     reported on the pinned rail).
 *   • `contextmenu` is swallowed so the WebView's edit/reset bubble can't
 *     appear during the long-press.
 *   • `pointermove` is coalesced into a single per-frame update via rAF —
 *     React state updates on every raw pointer event are what made it
 *     "choppy/jittery" on slower devices.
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
  const rafRef = useRef<number | null>(null);
  const pendingPoint = useRef<{ x: number; y: number } | null>(null);

  const clearTimer = () => {
    if (pressTimer.current) { window.clearTimeout(pressTimer.current); pressTimer.current = null; }
  };

  const cancelRaf = () => {
    if (rafRef.current != null) { cancelAnimationFrame(rafRef.current); rafRef.current = null; }
    pendingPoint.current = null;
  };

  const finish = useCallback(() => {
    cancelRaf();
    const from = draggingRef.current;
    const to = overRef.current;
    const didReorder = from != null && to != null && from !== to;

    if (didReorder) {
      try { (navigator as any).vibrate?.(20); } catch {}
      onReorder(from!, to!);
      draggingRef.current = null;
      overRef.current = null;
      setDraggingFrom(null);
      setOverIdx(null);
      setOffset({ x: 0, y: 0 });
      setReturning(false);
    } else if (from != null) {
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

  // Global pointer listeners while dragging — coalesced into rAF for perf.
  useEffect(() => {
    if (draggingFrom === null || returning) return;

    const flush = () => {
      rafRef.current = null;
      const p = pendingPoint.current;
      pendingPoint.current = null;
      if (!p || !startPos.current) return;
      setOffset({ x: p.x - startPos.current.x, y: p.y - startPos.current.y });

      const el = document.elementFromPoint(p.x, p.y) as HTMLElement | null;
      const target = el?.closest(`[data-reorder-group="${groupKey}"]`) as HTMLElement | null;
      if (!target) {
        if (overRef.current !== null) { overRef.current = null; setOverIdx(null); }
        return;
      }
      const idx = Number(target.dataset.reorderIdx);
      if (!Number.isNaN(idx) && overRef.current !== idx) {
        overRef.current = idx;
        setOverIdx(idx);
      }
    };

    const onMove = (e: PointerEvent) => {
      e.preventDefault();
      pendingPoint.current = { x: e.clientX, y: e.clientY };
      if (rafRef.current == null) rafRef.current = requestAnimationFrame(flush);
    };
    // Android WebView dispatches touch events independently of pointer events
    // for pull-to-refresh. Without preventing them, dragging a pinned tool
    // downward triggers the page's pull-to-refresh. Lock both vectors while
    // a reorder drag is active.
    const onTouchMove = (e: TouchEvent) => { e.preventDefault(); };
    const onUp = () => finish();
    window.addEventListener('pointermove', onMove, { passive: false });
    window.addEventListener('touchmove', onTouchMove, { passive: false });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);

    // Also disable the browser's native overscroll/pull-to-refresh on the
    // root for the duration of the drag, as a belt-and-braces guard.
    const prevOverscroll = document.documentElement.style.overscrollBehaviorY;
    document.documentElement.style.overscrollBehaviorY = 'none';

    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      document.documentElement.style.overscrollBehaviorY = prevOverscroll;
      cancelRaf();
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
        // Allow horizontal panning so the parent `overflow-x-auto` toolbar
        // can be swiped on Android. A stationary press still fires the
        // long-press timer (no movement = no scroll), so drag-to-reorder
        // continues to work; once dragging starts we preventDefault on
        // pointermove + touchmove, which fully takes over the gesture.
        touchAction: 'pan-x',
        userSelect: 'none',
        WebkitUserSelect: 'none',
        WebkitTouchCallout: 'none',
        WebkitTapHighlightColor: 'transparent',
        transition: draggingFrom === null ? 'transform 200ms ease, opacity 200ms ease' : undefined,
      };
    }
    return {
      transform: `translate3d(${offset.x}px, ${offset.y}px, 0) scale(${returning ? 1 : 1.15})`,
      transition: returning
        ? 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)'
        : 'none',
      zIndex: 9999,
      filter: returning ? undefined : 'drop-shadow(0 12px 22px rgba(0,0,0,0.45))',
      pointerEvents: 'none',
      touchAction: 'none',
      userSelect: 'none',
      WebkitUserSelect: 'none',
      WebkitTouchCallout: 'none',
      WebkitTapHighlightColor: 'transparent',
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
