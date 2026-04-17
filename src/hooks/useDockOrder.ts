import { useCallback, useEffect, useState } from 'react';

export type DockItemId = 'draw' | 'indicators' | 'alerts' | 'magnet';

export const DEFAULT_DOCK_ORDER: DockItemId[] = ['draw', 'indicators', 'alerts', 'magnet'];
export const DEFAULT_DOCK_HIDDEN: DockItemId[] = [];

const ORDER_KEY = 'chart-dock-order-v1';
const HIDDEN_KEY = 'chart-dock-hidden-v1';

function readOrder(): DockItemId[] {
  try {
    const raw = localStorage.getItem(ORDER_KEY);
    if (!raw) return DEFAULT_DOCK_ORDER;
    const parsed = JSON.parse(raw) as DockItemId[];
    // Ensure every default id exists exactly once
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
    try { localStorage.setItem(ORDER_KEY, JSON.stringify(order)); } catch {}
  }, [order]);

  useEffect(() => {
    try { localStorage.setItem(HIDDEN_KEY, JSON.stringify(hidden)); } catch {}
  }, [hidden]);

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

  const toggleHidden = useCallback((id: DockItemId) => {
    setHidden((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }, []);

  const reset = useCallback(() => {
    setOrder(DEFAULT_DOCK_ORDER);
    setHidden(DEFAULT_DOCK_HIDDEN);
  }, []);

  const isHidden = useCallback((id: DockItemId) => hidden.includes(id), [hidden]);

  return { order, hidden, move, toggleHidden, isHidden, reset };
}
