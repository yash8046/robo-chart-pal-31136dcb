import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Minimal long-press drag-to-reorder for touch + mouse.
 *
 * Usage:
 *   const reorder = useReorderDrag(items.length, onReorder, 'my-list');
 *   items.map((item, i) => <button {...reorder.itemProps(i)} data-reorder-id={`my-list-${i}`}>...)
 *
 * Long-press (350ms) any item, then drag your finger/mouse over a sibling to drop.
 */
export function useReorderDrag(
  count: number,
  onReorder: (from: number, to: number) => void,
  groupKey: string,
  longPressMs = 350,
) {
  const [draggingFrom, setDraggingFrom] = useState<number | null>(null);
  const [overIdx, setOverIdx] = useState<number | null>(null);
  const pressTimer = useRef<number | null>(null);
  const startPos = useRef<{ x: number; y: number } | null>(null);
  const draggingRef = useRef<number | null>(null);

  const clearTimer = () => {
    if (pressTimer.current) { window.clearTimeout(pressTimer.current); pressTimer.current = null; }
  };

  const end = useCallback(() => {
    const from = draggingRef.current;
    const to = overIdx;
    if (from != null && to != null && from !== to) onReorder(from, to);
    draggingRef.current = null;
    setDraggingFrom(null);
    setOverIdx(null);
    startPos.current = null;
    clearTimer();
  }, [overIdx, onReorder]);

  // Global pointermove/up listeners while dragging
  useEffect(() => {
    if (draggingFrom === null) return;
    const onMove = (e: PointerEvent) => {
      e.preventDefault();
      const el = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
      const target = el?.closest(`[data-reorder-group="${groupKey}"]`) as HTMLElement | null;
      if (!target) { setOverIdx(null); return; }
      const idx = Number(target.dataset.reorderIdx);
      if (!Number.isNaN(idx)) setOverIdx(idx);
    };
    const onUp = () => end();
    window.addEventListener('pointermove', onMove, { passive: false });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [draggingFrom, groupKey, end]);

  const itemProps = useCallback((index: number) => ({
    'data-reorder-group': groupKey,
    'data-reorder-idx': index,
    onPointerDown: (e: React.PointerEvent) => {
      if (count <= 1) return;
      if (e.button !== undefined && e.button !== 0) return;
      startPos.current = { x: e.clientX, y: e.clientY };
      clearTimer();
      pressTimer.current = window.setTimeout(() => {
        draggingRef.current = index;
        setDraggingFrom(index);
        try { (navigator as any).vibrate?.(15); } catch {}
      }, longPressMs);
    },
    onPointerMove: (e: React.PointerEvent) => {
      // Cancel pending long-press if the user starts scrolling/swiping
      if (pressTimer.current && startPos.current) {
        const dx = e.clientX - startPos.current.x;
        const dy = e.clientY - startPos.current.y;
        if (Math.hypot(dx, dy) > 8) clearTimer();
      }
    },
    onPointerUp: () => { clearTimer(); },
    onPointerLeave: () => {
      if (draggingRef.current === null) clearTimer();
    },
    onContextMenu: (e: React.MouseEvent) => {
      // Suppress browser context menu during a press (esp. long-press on mobile)
      if (draggingRef.current !== null || pressTimer.current) e.preventDefault();
    },
    style: {
      touchAction: draggingFrom === null ? undefined : 'none',
    } as React.CSSProperties,
  }), [count, groupKey, longPressMs, draggingFrom]);

  return {
    itemProps,
    draggingFrom,
    overIdx,
    isDragging: draggingFrom !== null,
    isDragOver: (i: number) => draggingFrom !== null && overIdx === i && overIdx !== draggingFrom,
    isBeingDragged: (i: number) => draggingFrom === i,
  };
}
