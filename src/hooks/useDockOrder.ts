import { useCallback, useEffect, useState } from 'react';

export type DockItemId =
  | 'draw'
  | 'candles'
  | 'smart'
  | 'smc'
  | 'avwap'
  | 'volprofile'
  | 'split'
  | 'indicators'
  | 'alerts'
  | 'magnet'
  | 'patterns'
  | 'clear';

export const DEFAULT_DOCK_ORDER: DockItemId[] = [
  'draw',
  'smart',
  'smc',
  'avwap',
  'volprofile',
  'candles',
  'split',
  'indicators',
  'alerts',
  'magnet',
  'patterns',
  'clear',
];
export const DEFAULT_DOCK_HIDDEN: DockItemId[] = [];

// v11 — adds Volume Profile item next to AVWAP.
const ORDER_KEY = 'chart-dock-order-v11';
const HIDDEN_KEY = 'chart-dock-hidden-v11';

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
      localStorage.setItem(ORDER_KEY, JSON.stringify(order));
    } catch {}
  }, [order]);

  useEffect(() => {
    try {
      localStorage.setItem(HIDDEN_KEY, JSON.stringify(hidden));
    } catch {}
  }, [hidden]);

  // Cross-tab sync only — the native `storage` event ONLY fires in OTHER tabs,
  // so we don't need to filter self-writes. Compare values before setState to
  // avoid pointless re-renders.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === ORDER_KEY) {
        const next = readOrder();
        setOrder((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
      } else if (e.key === HIDDEN_KEY) {
        const next = readHidden();
        setHidden((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
      }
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
