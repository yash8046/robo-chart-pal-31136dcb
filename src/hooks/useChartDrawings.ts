import { useCallback, useEffect, useRef, useState } from 'react';
import type { DrawingLine, DrawingMode } from '@/components/ChartDrawingTools';
import { useGamificationContext } from '@/contexts/GamificationContext';
import { chartSettings } from '@/lib/chartSettings';
import { change, loadHistory, saveHistory, stepBack, stepForward } from '@/lib/drawings/history';

/** Drawings of one chart: kept on the device per symbol, every change can be undone. */
export function useChartDrawings(symbol: string) {
  const { trackFeatureUse } = useGamificationContext();
  const [drawingMode, setDrawingModeState] = useState<DrawingMode>('none');
  const drawingModeRef = useRef<DrawingMode>('none');
  const [history, setHistory] = useState(() => loadHistory(symbol));
  // Loaded while rendering: with an effect the old symbol's lines stood on the new chart for a moment,
  // and were saved under its name.
  const current = history.symbol === symbol ? history : loadHistory(symbol);
  if (current !== history) setHistory(current);

  useEffect(() => { saveHistory(history); }, [history]);

  const setDrawingMode = useCallback((mode: DrawingMode) => {
    drawingModeRef.current = mode;
    setDrawingModeState(mode);
  }, []);

  const addDrawing = useCallback((d: DrawingLine) => {
    setHistory(h => change(h, [...h.list, d], 'add'));
    trackFeatureUse('drawing_uses').catch(() => {});
  }, [trackFeatureUse]);
  const clearAllDrawings = useCallback(() => setHistory(h => (h.list.length ? change(h, [], 'clear') : h)), []);
  const removeDrawing = useCallback((id: string) => setHistory(h => (h.list.some(d => d.id === id) ? change(h, h.list.filter(d => d.id !== id), 'remove') : h)), []);
  const updateDrawing = useCallback((id: string, updates: Partial<DrawingLine>) => {
    const what = `${updates.points || updates.price != null ? 'move' : 'style'}:${id}:${Object.keys(updates).join()}`;
    setHistory(h => (h.list.some(d => d.id === id) ? change(h, h.list.map(d => (d.id === id ? { ...d, ...updates } : d)), what) : h));
  }, []);
  /** Hide, show, lock or unlock every drawing in one step. */
  const updateAllDrawings = useCallback((updates: Pick<DrawingLine, 'visible' | 'locked'>) => setHistory(h => change(h, h.list.map(d => ({ ...d, ...updates })), 'all')), []);
  const undo = useCallback(() => setHistory(stepBack), []);
  const redo = useCallback(() => setHistory(stepForward), []);

  const finishDrawing = useCallback(() => {
    if (chartSettings().keepTool && drawingModeRef.current !== 'none') return; // chart setting: draw several in a row
    // Back to choosing, so the new drawing can be moved at once.
    setDrawingMode('none');
  }, [setDrawingMode]);

  return {
    drawingMode, setDrawingMode, drawingModeRef,
    drawings: current.list, addDrawing, removeDrawing, updateDrawing, updateAllDrawings, clearAllDrawings, finishDrawing,
    undo, redo, canUndo: current.undo.length > 0, canRedo: current.redo.length > 0,
  };
}
