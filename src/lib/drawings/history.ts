import type { DrawingLine } from '@/components/ChartDrawingTools';

/** The drawings of one chart with the steps that undo and redo go through. */
export interface DrawingHistory { symbol: string; list: DrawingLine[]; undo: DrawingLine[][]; redo: DrawingLine[][]; /** What the last step changed, to join steps of one slider. */ last?: { what: string; at: number } }

const MAX_UNDO = 50;
/** A colour or opacity slider sends many steps; together they are one. */
const JOIN_MS = 800;
const key = (symbol: string) => `chart_drawings_${symbol}`;

export function loadHistory(symbol: string): DrawingHistory {
  let list: DrawingLine[] = [];
  try {
    const saved = JSON.parse(localStorage.getItem(key(symbol)) || '[]');
    if (Array.isArray(saved)) list = saved.filter(d => d && typeof d.id === 'string' && typeof d.type === 'string' && (d.price != null || d.points?.length));
  } catch { /* unreadable: start without drawings */ }
  return { symbol, list, undo: [], redo: [] };
}

/** False when the device is full; the drawings stay on the screen. */
export function saveHistory({ symbol, list }: DrawingHistory): boolean {
  try {
    if (list.length) localStorage.setItem(key(symbol), JSON.stringify(list));
    else localStorage.removeItem(key(symbol));
    return true;
  } catch { return false; }
}

export function change(h: DrawingHistory, list: DrawingLine[], what: string, now = Date.now()): DrawingHistory {
  if (list === h.list) return h;
  const joined = what.startsWith('style:') && h.last?.what === what && now - h.last.at < JOIN_MS;
  return { symbol: h.symbol, list, undo: joined ? h.undo : [...h.undo.slice(1 - MAX_UNDO), h.list], redo: [], last: { what, at: now } };
}

export const stepBack = (h: DrawingHistory): DrawingHistory =>
  h.undo.length ? { symbol: h.symbol, list: h.undo[h.undo.length - 1], undo: h.undo.slice(0, -1), redo: [...h.redo, h.list] } : h;
export const stepForward = (h: DrawingHistory): DrawingHistory =>
  h.redo.length ? { symbol: h.symbol, list: h.redo[h.redo.length - 1], undo: [...h.undo, h.list], redo: h.redo.slice(0, -1) } : h;
