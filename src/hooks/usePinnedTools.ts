import { useCallback, useSyncExternalStore } from 'react';
import type { DrawingMode } from '@/components/ChartDrawingTools';
import { haptics } from '@/lib/haptics';
import { showAdBeforeAction } from '@/lib/adService';

const PINNED_TOOLS_KEY = 'algoinsight_pinned_tools';
const DEFAULT: DrawingMode[] = ['trendline', 'hline', 'fib_retracement'];

// ─── Module-level shared store (so every consumer updates instantly)
let current: DrawingMode[] = (() => {
  try {
    const saved = localStorage.getItem(PINNED_TOOLS_KEY);
    return saved ? (JSON.parse(saved) as DrawingMode[]) : DEFAULT;
  } catch {
    return DEFAULT;
  }
})();

const listeners = new Set<() => void>();

function setPinned(next: DrawingMode[]) {
  current = next;
  const json = JSON.stringify(next);
  try { localStorage.setItem(PINNED_TOOLS_KEY, json); } catch {}
  listeners.forEach((l) => l());
  // Notify cross-device sync (and any other window-level listener).
  try { window.dispatchEvent(new StorageEvent('storage', { key: PINNED_TOOLS_KEY, newValue: json })); } catch {}
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

// Cross-tab sync
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key !== PINNED_TOOLS_KEY) return;
    try {
      current = e.newValue ? (JSON.parse(e.newValue) as DrawingMode[]) : DEFAULT;
      listeners.forEach((l) => l());
    } catch {}
  });
}

export function usePinnedTools() {
  const pinnedTools = useSyncExternalStore(subscribe, () => current, () => current);

  const togglePin = useCallback(async (mode: DrawingMode) => {
    const prev = current;
    const wasPinned = prev.includes(mode);
    let next: DrawingMode[];
    if (wasPinned) {
      next = prev.filter((m) => m !== mode);
    } else {
      next = [...prev, mode];
    }
    await showAdBeforeAction();
    setPinned(next);
    // Haptic feedback: light tap on pin/unpin
    haptics.light();
  }, []);

  const isPinned = useCallback((mode: DrawingMode) => pinnedTools.includes(mode), [pinnedTools]);

  const reorderPinned = useCallback((fromIndex: number, toIndex: number) => {
    const prev = current;
    if (
      fromIndex < 0 || toIndex < 0 ||
      fromIndex >= prev.length || toIndex >= prev.length ||
      fromIndex === toIndex
    ) return;
    const next = [...prev];
    const [moved] = next.splice(fromIndex, 1);
    next.splice(toIndex, 0, moved);
    setPinned(next);
    haptics.light();
  }, []);

  return { pinnedTools, togglePin, isPinned, reorderPinned };
}
