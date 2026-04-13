import { useState, useCallback } from 'react';
import type { DrawingMode } from '@/components/ChartDrawingTools';

const PINNED_TOOLS_KEY = 'algoinsight_pinned_tools';
const MAX_PINNED = 6;

export function usePinnedTools() {
  const [pinnedTools, setPinnedTools] = useState<DrawingMode[]>(() => {
    try {
      const saved = localStorage.getItem(PINNED_TOOLS_KEY);
      return saved ? JSON.parse(saved) : ['trendline', 'hline', 'fib_retracement'];
    } catch {
      return ['trendline', 'hline', 'fib_retracement'];
    }
  });

  const togglePin = useCallback((mode: DrawingMode) => {
    setPinnedTools(prev => {
      let next: DrawingMode[];
      if (prev.includes(mode)) {
        next = prev.filter(m => m !== mode);
      } else {
        if (prev.length >= MAX_PINNED) {
          next = [...prev.slice(1), mode]; // Remove oldest, add new
        } else {
          next = [...prev, mode];
        }
      }
      localStorage.setItem(PINNED_TOOLS_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  const isPinned = useCallback((mode: DrawingMode) => {
    return pinnedTools.includes(mode);
  }, [pinnedTools]);

  return { pinnedTools, togglePin, isPinned };
}
