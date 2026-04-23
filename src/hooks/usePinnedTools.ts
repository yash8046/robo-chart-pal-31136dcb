import { useCallback, useSyncExternalStore } from 'react';
import type { DrawingMode } from '@/components/ChartDrawingTools';
import { haptics } from '@/lib/haptics';
import { showInterstitialAd } from '@/lib/adService';

const PINNED_TOOLS_KEY = 'algoinsight_pinned_tools';
const MAX_PINNED = 6;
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
  try { localStorage.setItem(PINNED_TOOLS_KEY, JSON.stringify(next)); } catch {}
  listeners.forEach((l) => l());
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

  const togglePin = useCallback((mode: DrawingMode) => {
    const prev = current;
    const wasPinned = prev.includes(mode);
    let next: DrawingMode[];
    if (wasPinned) {
      next = prev.filter((m) => m !== mode);
    } else if (prev.length >= MAX_PINNED) {
      next = [...prev.slice(1), mode];
    } else {
      next = [...prev, mode];
    }
    setPinned(next);
    // Haptic feedback: light tap on pin/unpin
    haptics.light();
    // Show interstitial ad on tool pin/unpin
    showInterstitialAd().catch(() => {});
  }, []);

  const isPinned = useCallback((mode: DrawingMode) => pinnedTools.includes(mode), [pinnedTools]);

  return { pinnedTools, togglePin, isPinned };
}
