import { useCallback, useEffect, useState } from 'react';

export type DockItemId =
  | 'draw'
  | 'candles'
  | 'smart'
  | 'split'
  | 'indicators'
  | 'alerts'
  | 'magnet'
  | 'patterns'
  | 'clear';

export const DEFAULT_DOCK_ORDER: DockItemId[] = [
  'draw',
  'smart',
  'candles',
  'split',
  'indicators',
  'alerts',
  'magnet',
  'patterns',
  'clear',
];
export const DEFAULT_DOCK_HIDDEN: DockItemId[] = [];

// v8 — Smart positioned immediately to the right of Draw.
const ORDER_KEY = 'chart-dock-order-v8';
const HIDDEN_KEY = 'chart-dock-hidden-v8';

function readOrder(): DockItemId[] {
  try {
    const raw = localStorage.getItem(ORDER_KEY);
    if (!raw) return DEFAULT_DOCK_ORDER;
    const parsed = JSON.parse(raw) as DockItemId[];
    const filtered = parsed.filter((x) => DEFAULT_DOCK_ORDER.includes(x));
    const missing = DEFAULT_DOCK_ORDER.filter((x) => !filtered.includes(x));
    return [...filtered, ...missing];
  } catch {
    return DEFAULT_DOCK_ORDER;
  }
}

function readHidden(): DockItemId[] {
  try {
    const raw = localStorage.getItem(HIDDEN_KEY);
    if (!raw) return DEFAULT_DOCK_HIDDEN;
    const parsed = JSON.parse(raw) as DockItemId[];
    return parsed.filter((x) => DEFAULT_DOCK_ORDER.includes(x));
  } catch {
    return DEFAULT_DOCK_HIDDEN;
  }
}

export function useDockOrder() {
  const [order, setOrder] = useState<DockItemId[]>(() => readOrder());
  const [hidden, setHidden] = useState<DockItemId[]>(() => readHidden());

  useEffect(() => {
    try {
      const json = JSON.stringify(order);
      localStorage.setItem(ORDER_KEY, json);
      window.dispatchEvent(new StorageEvent('storage', { key: ORDER_KEY, newValue: json }));
    } catch {}
  }, [order]);

  useEffect(() => {
    try {
      const json = JSON.stringify(hidden);
      localStorage.setItem(HIDDEN_KEY, json);
      window.dispatchEvent(new StorageEvent('storage', { key: HIDDEN_KEY, newValue: json }));
    } catch {}
  }, [hidden]);

  // Pick up external updates (cross-device sync writes to localStorage and
  // dispatches a `storage` event). Without this the running view would still
  // show the old arrangement until reload.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === ORDER_KEY) setOrder(readOrder());
      else if (e.key === HIDDEN_KEY) setHidden(readHidden());
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const move = useCallback((id: DockItemId, direction: 'up' | 'down') => {
    setOrder((prev) => {
      const idx = prev.indexOf(id);
      if (idx === -1) return prev;
      const target = direction === 'up' ? idx - 1 : idx + 1;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      [next[idx], next[target]] = [next[target], next[idx]];
      return next;
    });
  }, []);

  /** Reorder by absolute indexes (used by drag & drop). */
  const reorder = useCallback((fromIndex: number, toIndex: number) => {
    setOrder((prev) => {
      if (
        fromIndex < 0 || toIndex < 0 ||
        fromIndex >= prev.length || toIndex >= prev.length ||
        fromIndex === toIndex
      ) return prev;
      const next = [...prev];
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      return next;
    });
  }, []);

  const toggleHidden = useCallback((id: DockItemId) => {
    setHidden((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }, []);

  const reset = useCallback(() => {
    setOrder(DEFAULT_DOCK_ORDER);
    setHidden(DEFAULT_DOCK_HIDDEN);
  }, []);

  const isHidden = useCallback((id: DockItemId) => hidden.includes(id), [hidden]);

  return { order, hidden, move, reorder, toggleHidden, isHidden, reset };
}
