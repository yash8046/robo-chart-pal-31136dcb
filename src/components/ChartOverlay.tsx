import { useCallback, useEffect, useRef, useState } from 'react';
import type { IChartApi, ISeriesApi, SeriesType, Time } from 'lightweight-charts';
import { Eye, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { DrawingsPrimitive, type DrawnLayer } from '@/lib/chartPrimitives/drawingsPrimitive';
import { distanceTo, shapesOf, simplify, type Px, type Shape, type ShapeView } from '@/lib/drawings/shapes';
import { timeAxis, toSeconds, type TimeAxis } from '@/lib/drawings/timeAxis';
import { finishedDrawing, isPriceLine, placingHint, pointsOf, toolSpec, type ChartPoint } from '@/lib/drawings/tools';
import { categories, type DrawingLine, type DrawingMode } from './ChartDrawingTools';
import DrawingToolbar from './DrawingToolbar';

interface ChartOverlayProps {
  chart: IChartApi | null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- candles, bars, lines and areas alike
  series: any;
  drawingMode: DrawingMode;
  drawingModeRef: React.MutableRefObject<DrawingMode>;
  drawings: DrawingLine[];
  onAddDrawing: (drawing: DrawingLine) => void;
  onFinishDrawing: () => void;
  onRemoveDrawing?: (id: string) => void;
  onUpdateDrawing?: (id: string, updates: Partial<DrawingLine>) => void;
  magnetMode?: boolean;
  candleData?: { time: unknown; open: number; high: number; low: number; close: number }[];
  /** Set to the time of a tap that chose or released a drawing, for charts where a tap does something else too. */
  usedTap?: React.MutableRefObject<number>;
}

/** A finger covers more than a mouse pointer. */
const REACH = { touch: 22, mouse: 9 };
/** Less than this is a tap, more is a drag. */
const TAP_PX = 8;
const TRAIL_MS = 1200;
const toolName = (mode: DrawingMode) => categories.flatMap(c => c.tools).find(t => t.mode === mode)?.label ?? 'Drawing';

const spanText = (seconds: number, bars: number) => {
  const m = Math.round(Math.abs(seconds) / 60), d = Math.floor(m / 1440), h = Math.floor(m / 60) % 24;
  return `${bars} bars, ${d ? `${d}d${h ? ` ${h}h` : ''}` : h ? `${h}h${m % 60 ? ` ${m % 60}m` : ''}` : `${m}m`}`;
};

/**
 * Drawing on a chart, the same for shares, crypto, F&O and replay. The chart itself paints the drawings
 * (DrawingsPrimitive); this component handles fingers and mouse, the toolbar and the hints. While something
 * is placed or dragged only the chart repaints, React hears about it once at the end.
 */
export default function ChartOverlay({ chart, series, drawingMode, drawingModeRef, drawings, onAddDrawing, onFinishDrawing, onRemoveDrawing, onUpdateDrawing, magnetMode = false, candleData = [], usedTap }: ChartOverlayProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [placed, setPlaced] = useState(0);
  const [writing, setWriting] = useState<{ id?: string; mode: DrawingMode; points: ChartPoint[]; text: string } | null>(null);

  const layer = useRef<DrawingsPrimitive | null>(null);
  const live = useRef({ drawings, selectedId, magnetMode, candleData, onAddDrawing, onFinishDrawing, onRemoveDrawing, onUpdateDrawing });
  live.current = { drawings, selectedId, magnetMode, candleData, onAddDrawing, onFinishDrawing, onRemoveDrawing, onUpdateDrawing };
  /** Being placed: points that are set, and where the finger is. */
  const draft = useRef<{ mode: DrawingMode; points: ChartPoint[]; cursor: ChartPoint | null; trace: Px[] } | null>(null);
  /** Being dragged. */
  const edit = useRef<{ id: string; handle: number | null; from: Px; origin: Px[]; points: ChartPoint[]; moved: boolean } | null>(null);
  const press = useRef<{ id: number; from: Px; moved: boolean; setsNext: boolean } | null>(null);
  const fingers = useRef(new Map<number, Px>());
  const trail = useRef<(Px & { t: number })[]>([]);
  const seen = useRef(new Map<string, Shape[]>());
  const times = useRef<{ raw: Time[]; seconds: number[] } | null>(null);

  const redraw = useCallback(() => layer.current?.redraw(), []);

  // ------------------------------------------------------------ positions ----
  const candleTimes = useCallback(() => {
    if (!times.current) {
      const raw = (series as ISeriesApi<SeriesType>).data().map(d => d.time as Time);
      times.current = { raw, seconds: raw.map(toSeconds) };
    }
    return times.current;
  }, [series]);
  const axis = useCallback((): TimeAxis => {
    const { raw, seconds } = candleTimes();
    return timeAxis(seconds, i => chart!.timeScale().timeToCoordinate(raw[i]), chart!.options().timeScale.barSpacing);
  }, [chart, candleTimes]);
  const toPx = useCallback((at: TimeAxis, p: ChartPoint, width: number): Px | null => {
    const y = series.priceToCoordinate(p.price), x = Number.isNaN(p.time) ? width / 2 : at.toX(p.time);
    return x === null || y === null ? null : { x, y };
  }, [series]);
  /** Place in the pane with the candles; null on the axes and in the panes of the indicators. */
  const paneSize = useCallback(() => {
    const pane = chart!.paneSize(0), left = chart!.priceScale('left').width() || 0;
    return { ...pane, left };
  }, [chart]);
  const at = useCallback((e: { clientX: number; clientY: number }): Px => {
    const box = chart!.chartElement().getBoundingClientRect();
    return { x: e.clientX - box.left - paneSize().left, y: e.clientY - box.top };
  }, [chart, paneSize]);

  /** The chart point under the finger: on a candle, and with the magnet on its nearest price. */
  const pointAt = useCallback((q: Px, free = false): ChartPoint | null => {
    const line = axis(), time = line.toTime(q.x, !free), price = series.coordinateToPrice(q.y);
    if (time === null || price === null) return null;
    const { magnetMode: magnet, candleData: candles } = live.current;
    if (magnet && !free && candles.length) {
      const near = candles.reduce((best, c) => (Math.abs(toSeconds(c.time) - time) < Math.abs(toSeconds(best.time) - time) ? c : best));
      const prices = Math.abs(toSeconds(near.time) - time) < 1 ? [near.open, near.high, near.low, near.close].map(p => ({ p, d: Math.abs((series.priceToCoordinate(p) ?? Infinity) - q.y) })).sort((a, b) => a.d - b.d) : [];
      if (prices[0]?.d < 30) return { time, price: prices[0].p };
    }
    return { time, price };
  }, [axis, series]);

  // -------------------------------------------------------------- painting ----
  useEffect(() => {
    if (!chart || !series) return;
    times.current = null;
    const format = (p: number) => series.priceFormatter().format(p);
    const paint = ({ width, height }: { width: number; height: number }): DrawnLayer[] => {
      const line = axis(), layers: DrawnLayer[] = [];
      const view: ShapeView = {
        w: width, h: height, format,
        yOf: p => series.priceToCoordinate(p), priceAt: y => series.coordinateToPrice(y) ?? 0,
        span: (a, b) => spanText(b - a, line.bars(a, b)),
        candles: (a, b) => {
          const from = Math.min(a, b) - 1, to = Math.max(a, b) + 1;
          return live.current.candleData.flatMap(c => { const t = toSeconds(c.time), x = t >= from && t <= to ? line.toX(t) : null; return x === null ? [] : [{ x, open: c.open, high: c.high, low: c.low, close: c.close }]; });
        },
      };
      const build = (d: Pick<DrawingLine, 'type' | 'color' | 'lineWidth' | 'text'>, points: ChartPoint[]) => {
        const px = points.map(p => toPx(line, p, width));
        return px.every(Boolean) ? { shapes: shapesOf(d, points, px as Px[], view), px: px as Px[] } : null;
      };
      seen.current.clear();
      for (const d of live.current.drawings) {
        if (d.visible === false) continue;
        const chosen = d.id === live.current.selectedId && drawingModeRef.current === 'none';
        const built = build(d, edit.current?.id === d.id ? edit.current.points : pointsOf(d));
        if (!built) continue;
        seen.current.set(d.id, built.shapes);
        layers.push({ shapes: built.shapes, alpha: d.opacity ?? 1, color: d.color, handles: chosen && !d.locked ? handlesOf(d, built.px) : undefined });
      }
      const now = draft.current, tool = now && toolSpec(now.mode);
      if (now && tool) {
        const points = [...now.points, ...(now.cursor ? [now.cursor] : [])];
        const whole = points.length && (now.mode === 'long_position' || now.mode === 'short_position') ? finishedDrawing(now.mode, '', points, planSize(line, width, height)).points! : points;
        const built = whole.length ? build({ type: now.mode, color: tool.color, lineWidth: tool.width, text: tool.text ? 'Text' : undefined }, whole) : null;
        if (built) layers.push({ shapes: built.shapes, alpha: 0.85, color: tool.color, handles: tool.free ? undefined : built.px.slice(0, points.length) });
      }
      const old = Date.now() - TRAIL_MS;
      trail.current = trail.current.filter(p => p.t > old);
      if (trail.current.length > 1) {
        for (let i = 1; i < trail.current.length; i++) layers.push({ alpha: (trail.current[i].t - old) / TRAIL_MS, shapes: [{ k: 'line', pts: [trail.current[i - 1], trail.current[i]], color: '#ef4444', width: 3 }] });
        requestAnimationFrame(redraw);
      }
      return layers;
    };
    const planSize = (line: TimeAxis, width: number, height: number) => {
      const top = series.coordinateToPrice(0) ?? 0, bottom = series.coordinateToPrice(height) ?? 0;
      return { span: (line.toTime(width * 0.3, true) ?? 0) - (line.toTime(0, true) ?? 0) || 1, height: Math.abs(top - bottom) * 0.08 };
    };
    planRef.current = () => { const { width, height } = chart.paneSize(0); return planSize(axis(), width, height); };

    const primitive = new DrawingsPrimitive(paint);
    series.attachPrimitive(primitive);
    layer.current = primitive;
    const changed = () => { times.current = null; };
    series.subscribeDataChanged(changed);
    primitive.redraw();
    return () => {
      layer.current = null;
      // The chart may be gone already when this component leaves with it.
      try { series.unsubscribeDataChanged(changed); series.detachPrimitive(primitive); } catch { /* removed with the chart */ }
    };
  }, [chart, series, axis, toPx, drawingModeRef, redraw]);
  const planRef = useRef<() => { span: number; height: number }>(() => ({ span: 1, height: 1 }));

  useEffect(redraw, [drawings, selectedId, drawingMode, redraw]);

  // --------------------------------------------------------------- placing ----
  const reset = useCallback(() => { draft.current = null; press.current = null; setPlaced(0); redraw(); }, [redraw]);
  // Another tool, or none: what was begun is dropped.
  useEffect(() => { reset(); fingers.current.clear(); if (drawingMode !== 'none') setSelectedId(null); }, [drawingMode, reset]);

  const save = useCallback((mode: DrawingMode, points: ChartPoint[], text?: string) => {
    const id = `${mode}_${Date.now()}_${Math.round(performance.now() * 10) % 1000}`;
    live.current.onAddDrawing(finishedDrawing(mode, id, points, planRef.current(), text));
    reset();
    live.current.onFinishDrawing();
    // Chosen at once, so it can be moved or coloured, unless the tool stays in the hand.
    if (drawingModeRef.current === 'none' && !toolSpec(mode)!.free) setSelectedId(id);
  }, [drawingModeRef, reset]);

  const complete = useCallback((mode: DrawingMode, points: ChartPoint[]) => {
    if (!toolSpec(mode)!.text) return save(mode, points);
    draft.current = { mode, points, cursor: null, trace: [] };
    setWriting({ mode, points, text: '' });
  }, [save]);

  const erase = useCallback((q: Px, reach: number) => {
    const id = hit(q, reach, seen.current, live.current.drawings.filter(d => !d.locked));
    if (id) live.current.onRemoveDrawing?.(id);
  }, []);

  const down = (e: React.PointerEvent) => {
    const mode = drawingModeRef.current, q = at(e), pane = paneSize();
    if (mode === 'none') return;
    e.preventDefault(); e.stopPropagation();
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    // A second finger moves the chart instead; the points that are set stay.
    if (fingers.current.size > 1) { press.current = null; if (draft.current) { draft.current.cursor = null; if (toolSpec(mode)?.free) draft.current = null; } return redraw(); }
    if (q.x < 0 || q.x > pane.width || q.y < 0 || q.y > pane.height) return;
    try { (e.currentTarget as Element).setPointerCapture(e.pointerId); } catch { /* a pointer that has gone */ }
    press.current = { id: e.pointerId, from: q, moved: false, setsNext: !!draft.current?.points.length };
    if (mode === 'eraser') return erase(q, reachOf(e));
    if (mode === 'laser') { trail.current = [{ ...q, t: Date.now() }]; return; }
    const tool = toolSpec(mode)!, p = pointAt(q, tool.free);
    if (!p) return;
    if (tool.free) draft.current = { mode, points: [p], cursor: null, trace: [q] };
    else {
      draft.current ??= { mode, points: [], cursor: null, trace: [] };
      if (!draft.current.points.length && tool.points > 1) draft.current.points.push(p);
      draft.current.cursor = tool.points === 1 || press.current.setsNext ? p : null;
      setPlaced(draft.current.points.length);
    }
    redraw();
  };

  const move = (e: React.PointerEvent) => {
    const mode = drawingModeRef.current, q = at(e);
    if (mode === 'none') return;
    if (fingers.current.size > 1 && fingers.current.has(e.pointerId)) return pinch(e);
    if (!press.current) {
      // The mouse shows where the line would go before the next click.
      if (e.pointerType === 'mouse' && draft.current?.points.length && !writing) { draft.current.cursor = pointAt(q); redraw(); }
      return;
    }
    if (press.current.id !== e.pointerId) return;
    if (Math.hypot(q.x - press.current.from.x, q.y - press.current.from.y) > TAP_PX) press.current.moved = true;
    if (mode === 'eraser') return erase(q, reachOf(e));
    if (mode === 'laser') { trail.current.push({ ...q, t: Date.now() }); return redraw(); }
    if (!draft.current) return;
    if (toolSpec(mode)!.free) {
      // The browser gathers several movements per frame; all of them make the line smooth. Some give an empty list.
      const steps = e.nativeEvent.getCoalescedEvents?.() ?? [];
      for (const step of steps.length ? steps : [e.nativeEvent]) {
        const s = at(step), last = draft.current.trace[draft.current.trace.length - 1], p = Math.hypot(s.x - last.x, s.y - last.y) >= 1.5 ? pointAt(s, true) : null;
        if (p) { draft.current.trace.push(s); draft.current.points.push(p); }
      }
    } else if (press.current.moved || press.current.setsNext || toolSpec(mode)!.points === 1) draft.current.cursor = pointAt(q);
    redraw();
  };

  const up = (e: React.PointerEvent) => {
    fingers.current.delete(e.pointerId);
    const mode = drawingModeRef.current, p = press.current, now = draft.current;
    press.current = null;
    if (!p || p.id !== e.pointerId || !now || mode === 'none' || mode === 'eraser' || mode === 'laser') return;
    const tool = toolSpec(mode)!, q = at(e);
    if (tool.free) {
      if (now.points.length < 2) return reset();
      const kept = new Set(simplify(now.trace.map((t, i) => ({ ...t, i }))).map(t => t.i));
      return save(mode, now.points.filter((_, i) => kept.has(i)));
    }
    const end = pointAt(q) ?? now.cursor;
    now.cursor = null;
    if (!end) return redraw();
    if (tool.points === 1) return complete(mode, [end]);
    if (p.moved || p.setsNext) {
      const last = now.points[now.points.length - 1], lastPx = toPx(axis(), last, 0);
      // Tapping the last point of an open line again ends it.
      if (tool.open && now.points.length > 1 && !p.moved && lastPx && Math.hypot(lastPx.x - q.x, lastPx.y - q.y) < 18) return complete(mode, now.points);
      now.points.push(end);
    }
    setPlaced(now.points.length);
    if (!tool.open && now.points.length >= tool.points) return complete(mode, now.points);
    redraw();
  };

  /** Two fingers move and zoom the chart while a tool is active. */
  const pinch = (e: React.PointerEvent) => {
    const [a, b] = [...fingers.current.values()], before = { x: (a.x + b.x) / 2, d: Math.abs(a.x - b.x) };
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const [c, d] = [...fingers.current.values()], after = { x: (c.x + d.x) / 2, d: Math.abs(c.x - d.x) };
    const range = chart!.timeScale().getVisibleLogicalRange(), pane = paneSize();
    if (!range || !pane.width) return;
    const span = range.to - range.from, scale = before.d > 20 && after.d > 20 ? before.d / after.d : 1, next = Math.max(5, span * scale);
    const box = chart!.chartElement().getBoundingClientRect(), place = (after.x - box.left - pane.left) / pane.width;
    const anchor = range.from + ((before.x - box.left - pane.left) / pane.width) * span;
    chart!.timeScale().setVisibleLogicalRange({ from: anchor - place * next, to: anchor + (1 - place) * next });
  };

  // ------------------------------------------------- choosing and dragging ----
  useEffect(() => {
    if (!chart || !series) return;
    const root = chart.chartElement();
    let tap: { q: Px; id: number; hit: string | null } | null = null;
    /** The chart must not scroll while a drawing is dragged: it never hears of this touch. */
    const hold = (e: Event) => { if (edit.current) { e.stopPropagation(); if (e.cancelable) e.preventDefault(); } };

    const start = (e: PointerEvent) => {
      edit.current = null;
      if (drawingModeRef.current !== 'none' || !e.isPrimary || e.button > 0) return;
      const q = at(e), pane = paneSize(), reach = reachOf(e);
      if (q.x < 0 || q.x > pane.width || q.y > pane.height) return;
      const { drawings: all, selectedId: chosen } = live.current;
      const found = hit(q, reach, seen.current, all);
      const line = axis(), current = all.find(d => d.id === chosen && d.visible !== false);
      const px = current ? pointsOf(current).map(p => toPx(line, p, pane.width)) : [];
      const handle = current && !current.locked ? nearestHandle(current, px, q, reach) : null;
      tap = { q, id: e.pointerId, hit: found };
      // With a finger only the chosen drawing moves, so scrolling the chart never drags a line along.
      const target = handle !== null || (chosen && distanceTo(seen.current.get(chosen) ?? [], q, reach) !== null) ? current : e.pointerType === 'mouse' ? all.find(d => d.id === found) : undefined;
      if (!target || target.locked) return;
      const origin = pointsOf(target).map(p => toPx(line, p, pane.width));
      if (origin.some(p => !p)) return;
      edit.current = { id: target.id, handle: target === current ? handle : null, from: q, origin: origin as Px[], points: pointsOf(target), moved: false };
      if (target.id !== chosen) setSelectedId(target.id);
      e.stopPropagation();
    };
    const drag = (e: PointerEvent) => {
      const g = edit.current;
      if (!g || !tap || tap.id !== e.pointerId) return;
      const q = at(e), dx = q.x - g.from.x, dy = q.y - g.from.y;
      if (!g.moved && Math.hypot(dx, dy) < 4) return;
      g.moved = true;
      const drawing = live.current.drawings.find(d => d.id === g.id), line = axis();
      if (!drawing) return;
      const free = !!toolSpec(drawing.type)?.free, one = pointsOf(drawing);
      if (g.handle !== null) {
        const p = pointAt(q, free);
        if (p) g.points = moveHandle(drawing, one, g.handle, p);
      } else {
        // Whole candles sideways, so the shape stays exactly as it is.
        const shift = free ? dx : Math.round(dx / line.spacing) * line.spacing;
        g.points = g.origin.map((o, i) => ({ time: Number.isNaN(one[i].time) ? NaN : line.toTime(o.x + shift, !free) ?? one[i].time, price: series.coordinateToPrice(o.y + dy) ?? one[i].price }));
      }
      redraw();
    };
    const end = (e: PointerEvent) => {
      if (!tap || tap.id !== e.pointerId) return;
      const q = at(e), g = edit.current, still = Math.hypot(q.x - tap.q.x, q.y - tap.q.y) < TAP_PX;
      if (g?.moved && e.type === 'pointerup') {
        const drawing = live.current.drawings.find(d => d.id === g.id);
        if (drawing) live.current.onUpdateDrawing?.(g.id, isPriceLine(drawing.type) ? { price: g.points[0].price } : { points: g.points });
      } else if (still && e.type === 'pointerup' && drawingModeRef.current === 'none') {
        if (usedTap && (tap.hit || live.current.selectedId)) usedTap.current = Date.now();
        setSelectedId(tap.hit);
      }
      tap = null;
      // The touch and mouse events that follow this one still belong to the drag.
      if (g) window.setTimeout(() => { if (edit.current === g) edit.current = null; redraw(); }, 0);
    };

    root.addEventListener('pointerdown', start, true);
    for (const type of ['mousedown', 'touchstart', 'touchmove'] as const) root.addEventListener(type, hold, { capture: true, passive: false });
    window.addEventListener('pointermove', drag);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    return () => {
      root.removeEventListener('pointerdown', start, true);
      for (const type of ['mousedown', 'touchstart', 'touchmove'] as const) root.removeEventListener(type, hold, true);
      window.removeEventListener('pointermove', drag);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      edit.current = null;
    };
  }, [chart, series, at, axis, paneSize, pointAt, toPx, drawingModeRef, redraw, usedTap]);

  const active = drawingMode !== 'none', tool = toolSpec(drawingMode);
  const selected = drawings.find(d => d.id === selectedId && d.visible !== false) ?? null;
  const hidden = drawings.filter(d => d.visible === false);

  // Escape drops a tool, Delete the chosen drawing.
  useEffect(() => {
    if (!active && !selected) return;
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest?.('input,textarea,[contenteditable],[role="dialog"]')) return;
      if (e.key === 'Escape') { if (active) { reset(); drawingModeRef.current = 'none'; live.current.onFinishDrawing(); } else setSelectedId(null); }
      if ((e.key === 'Delete' || e.key === 'Backspace') && selected && !selected.locked) live.current.onRemoveDrawing?.(selected.id);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [active, selected, reset, drawingModeRef]);

  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  const closeWriting = () => { setWriting(null); if (!writing?.id) { reset(); onFinishDrawing(); } };

  return (
    <>
      {active && (
        <div
          data-drawing-layer={drawingMode}
          className={`absolute inset-0 z-[25] touch-none select-none ${drawingMode === 'eraser' ? 'cursor-not-allowed' : 'cursor-crosshair'}`}
          style={{ pointerEvents: 'auto' }}
          onPointerDown={down} onPointerMove={move} onPointerUp={up}
          onPointerCancel={e => { fingers.current.delete(e.pointerId); press.current = null; if (draft.current) { draft.current.cursor = null; if (tool?.free) draft.current = null; } redraw(); }}
        />
      )}
      {active && (
        <div className="pointer-events-none absolute inset-x-2 bottom-[4.25rem] z-[26] flex justify-center">
          <div className="pointer-events-auto flex max-w-full items-center gap-1 rounded-full border border-border bg-card/95 py-1 pl-3.5 pr-1 shadow-lg" onPointerDown={stop}>
            <p role="status" className="min-w-0 text-xs leading-tight text-foreground"><span className="font-semibold">{toolName(drawingMode)}.</span> {placingHint(drawingMode, placed)}</p>
            {tool?.open && placed > 1 && <Button size="sm" className="h-9 shrink-0 rounded-full px-3 text-xs" onClick={() => draft.current && complete(drawingMode, draft.current.points)}>Done</Button>}
            <Button size="icon" variant="ghost" className="h-9 w-9 shrink-0 rounded-full" aria-label={placed ? 'Start this drawing again' : 'Put the tool away'} onClick={() => { if (placed) reset(); else { reset(); drawingModeRef.current = 'none'; onFinishDrawing(); } }}><X /></Button>
          </div>
        </div>
      )}
      {!active && selected && (
        <div className="pointer-events-none absolute inset-x-1 bottom-[4.25rem] z-[160] flex justify-center" onPointerDown={stop}>
          <div className="pointer-events-auto max-w-full">
            <DrawingToolbar
              color={selected.color} lineWidth={selected.lineWidth || 1.5} opacity={selected.opacity ?? 1} locked={selected.locked ?? false} visible
              onUpdate={patch => onUpdateDrawing?.(selected.id, patch as Partial<DrawingLine>)}
              onColorChange={color => onUpdateDrawing?.(selected.id, { color })}
              onLineWidthChange={lineWidth => onUpdateDrawing?.(selected.id, { lineWidth })}
              onEditText={toolSpec(selected.type)?.text ? () => setWriting({ id: selected.id, mode: selected.type, points: [], text: selected.text ?? '' }) : undefined}
              onDelete={() => { onRemoveDrawing?.(selected.id); setSelectedId(null); }}
              onClone={() => {
                const id = `${selected.type}_${Date.now()}`, move = planRef.current().height;
                onAddDrawing({ ...selected, id, locked: false, ...(selected.price != null ? { price: selected.price - move } : {}), points: selected.points?.map(p => ({ ...p, price: p.price - move })) });
                setSelectedId(id);
              }}
              onClose={() => setSelectedId(null)}
            />
          </div>
        </div>
      )}
      {!active && !selected && hidden.length > 0 && (
        <Button size="sm" variant="outline" className="absolute bottom-9 left-2 z-[26] h-9 gap-1.5 rounded-full bg-card/95 px-3 text-xs" style={{ pointerEvents: 'auto' }} onClick={() => hidden.forEach(d => onUpdateDrawing?.(d.id, { visible: true }))}>
          <Eye className="h-3.5 w-3.5" />Show {hidden.length === 1 ? 'the hidden drawing' : `${hidden.length} hidden drawings`}
        </Button>
      )}
      <Dialog open={!!writing} onOpenChange={o => { if (!o) closeWriting(); }}>
        <DialogContent className="!z-[10050] max-w-sm rounded-2xl">
          <DialogHeader>
            <DialogTitle>{writing ? toolName(writing.mode) : 'Text'}</DialogTitle>
            <DialogDescription>This text stands on your chart. Only you see it.</DialogDescription>
          </DialogHeader>
          <Textarea autoFocus aria-label="Text on the chart" maxLength={240} rows={3} value={writing?.text ?? ''} onChange={e => setWriting(w => w && { ...w, text: e.target.value })} className="text-base" />
          <DialogFooter className="flex-row justify-end gap-2">
            <Button variant="outline" onClick={closeWriting}>Cancel</Button>
            <Button disabled={!writing?.text.trim()} onClick={() => {
              if (!writing) return;
              const text = writing.text.trim();
              setWriting(null);
              if (writing.id) onUpdateDrawing?.(writing.id, { text }); else save(writing.mode, writing.points, text);
            }}>Save</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

const reachOf = (e: { pointerType: string }) => (e.pointerType === 'mouse' ? REACH.mouse : REACH.touch);

/** The drawing under the finger; of several the closest, and of equals the newest. */
function hit(q: Px, reach: number, seen: Map<string, Shape[]>, drawings: DrawingLine[]): string | null {
  let best: { id: string; d: number } | null = null;
  for (const { id } of drawings) {
    const shapes = seen.get(id), d = shapes ? distanceTo(shapes, q, reach) : null;
    if (d !== null && (!best || d <= best.d + 1)) best = { id, d };
  }
  return best?.id ?? null;
}

/** A freehand line has hundreds of points; it is moved as a whole. */
const handlesOf = (d: DrawingLine, px: Px[]) => (toolSpec(d.type)?.free ? [] : px);
function nearestHandle(d: DrawingLine, px: (Px | null)[], q: Px, reach: number): number | null {
  if (toolSpec(d.type)?.free) return null;
  let best: number | null = null, near = reach;
  px.forEach((p, i) => { const dist = p ? Math.hypot(p.x - q.x, p.y - q.y) : Infinity; if (dist <= near) { near = dist; best = i; } });
  return best;
}

/** Target and stop of a trade plan share their right edge. */
function moveHandle(d: DrawingLine, points: ChartPoint[], handle: number, to: ChartPoint): ChartPoint[] {
  if (isPriceLine(d.type)) return [{ time: NaN, price: to.price }];
  const plan = d.type === 'long_position' || d.type === 'short_position' || d.type === 'risk_reward';
  return points.map((p, i) => (i === handle ? to : plan && handle > 0 && i > 0 ? { ...p, time: to.time } : p));
}
