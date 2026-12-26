import { PATTERN_LABEL, type DrawingLine, type DrawingMode } from '@/components/ChartDrawingTools';
import { toolSpec } from './tools';

/**
 * Turns a drawing into plain lines, ellipses and texts in pixels. Painting and finding what was touched
 * use the same list, so whatever can be seen can be selected.
 */
export interface Px { x: number; y: number }
interface Fill { color: string; alpha: number }
export type Shape =
  | { k: 'line'; pts: Px[]; color: string; width: number; dash?: number[]; closed?: boolean; fill?: Fill; alpha?: number; round?: boolean }
  | { k: 'ellipse'; c: Px; rx: number; ry: number; from?: number; to?: number; color: string; width: number; fill?: Fill }
  | { k: 'text'; at: Px; lines: string[]; color: string; size?: number; align?: 'left' | 'center' | 'right'; box?: { bg: string; border?: string }; round?: boolean };

export interface ShapeView {
  w: number; h: number;
  priceAt: (y: number) => number;
  yOf: (price: number) => number | null;
  /** Candles and time between two points of the drawing. */
  span: (a: number, b: number) => string;
  format: (price: number) => string;
  /** Candles between two moments, for the tools that calculate with them. */
  candles: (a: number, b: number) => { x: number; high: number; low: number; close: number; open: number }[];
}

const LEVELS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];
const EXTENDED = [0, 0.618, 1, 1.272, 1.618, 2, 2.618];
const FAN = [0.236, 0.382, 0.5, 0.618, 0.786];
const TINT = ['#ef4444', '#f59e0b', '#eab308', '#22c55e', '#06b6d4', '#3b82f6', '#8b5cf6'];
const BOX = 'rgba(11,15,26,0.88)';
const UP = '#22c55e', DOWN = '#ef4444', MUTED = '#94a3b8';

const mid = (a: Px, b: Px): Px => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const pct = (a: number, b: number) => `${b >= a ? '+' : '-'}${a ? Math.abs(((b - a) / a) * 100).toFixed(2) : '0.00'}%`;
const levelName = (l: number) => `${(l * 100).toFixed(l * 100 % 1 ? 1 : 0)}%`;

/** End of the line from a through b, beyond the edge of the chart. */
function beyond(a: Px, b: Px, view: ShapeView): Px {
  const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy);
  if (!len) return b;
  const far = (Math.abs(a.x) + Math.abs(a.y) + view.w + view.h) * 2;
  return { x: a.x + (dx / len) * far, y: a.y + (dy / len) * far };
}

/** Drawings of older versions have two points for tools that take three now. */
function third(type: DrawingMode, p: Px[]): Px {
  if (p[2]) return p[2];
  const [a, b] = p, dx = b.x - a.x, dy = b.y - a.y;
  if (type === 'triangle') return { x: b.x, y: a.y };
  if (type === 'arc' || type === 'bezier_curve') return { x: (a.x + b.x) / 2, y: Math.min(a.y, b.y) - Math.max(24, Math.abs(dy) * 0.5) };
  if (type === 'fib_trend_based') return b;
  return { x: a.x + dx * 0.5, y: a.y + dy * 0.5 + Math.max(24, Math.abs(dy) * 0.5) };
}

export function shapesOf(d: Pick<DrawingLine, 'type' | 'color' | 'lineWidth' | 'text'>, points: { time: number; price: number }[], p: Px[], view: ShapeView): Shape[] {
  const type = d.type, color = d.color, width = d.lineWidth || 1.5;
  const line = (pts: Px[], more: Partial<Extract<Shape, { k: 'line' }>> = {}): Shape => ({ k: 'line', pts, color, width, ...more });
  const text = (at: Px, value: string | string[], more: Partial<Extract<Shape, { k: 'text' }>> = {}): Shape => ({ k: 'text', at, lines: Array.isArray(value) ? value : value.split('\n'), color, ...more });
  const label = (at: Px, value: string | string[], tint = '#ffffff', align: 'left' | 'center' | 'right' = 'center') => text(at, value, { color: tint, align, box: { bg: BOX } });
  const [a, b] = p;
  if (!a) return [];
  const price = points[0].price;
  const out: Shape[] = [];

  // One point
  switch (type) {
    case 'hline': return [line([{ x: 0, y: a.y }, { x: view.w, y: a.y }], { dash: [6, 3] }), text({ x: 6, y: a.y - 9 }, view.format(price))];
    case 'smc_eqh_eql': return [line([{ x: 0, y: a.y }, { x: view.w, y: a.y }], { dash: [2, 4] }), text({ x: 6, y: a.y - 9 }, `${PATTERN_LABEL.smc_eqh_eql} ${view.format(price)}`)];
    case 'vline': return [line([{ x: a.x, y: 0 }, { x: a.x, y: view.h }], { dash: [6, 3] })];
    case 'cross_line': return [line([{ x: 0, y: a.y }, { x: view.w, y: a.y }], { dash: [4, 3], width: Math.min(width, 1.5) }), line([{ x: a.x, y: 0 }, { x: a.x, y: view.h }], { dash: [4, 3], width: Math.min(width, 1.5) }), text({ x: a.x + 6, y: a.y - 9 }, view.format(price))];
    case 'h_ray': return [line([a, { x: Math.max(view.w, a.x), y: a.y }], { dash: [6, 3] }), text({ x: a.x + 6, y: a.y - 9 }, view.format(price))];
    case 'v_ray': return [line([a, { x: a.x, y: Math.max(view.h, a.y) }], { dash: [6, 3] })];
    case 'arrow_marker_standalone': case 'arrow_marker_up': return [line([a, { x: a.x - 8, y: a.y + 11 }, { x: a.x - 3, y: a.y + 11 }, { x: a.x - 3, y: a.y + 24 }, { x: a.x + 3, y: a.y + 24 }, { x: a.x + 3, y: a.y + 11 }, { x: a.x + 8, y: a.y + 11 }], { closed: true, width: 1, fill: { color, alpha: 1 } })];
    case 'arrow_marker_down': return [line([a, { x: a.x - 8, y: a.y - 11 }, { x: a.x - 3, y: a.y - 11 }, { x: a.x - 3, y: a.y - 24 }, { x: a.x + 3, y: a.y - 24 }, { x: a.x + 3, y: a.y - 11 }, { x: a.x + 8, y: a.y - 11 }], { closed: true, width: 1, fill: { color, alpha: 1 } })];
    case 'flag': return [line([a, { x: a.x, y: a.y - 32 }]), line([{ x: a.x, y: a.y - 32 }, { x: a.x + 18, y: a.y - 26 }, { x: a.x, y: a.y - 20 }], { closed: true, width: 1, fill: { color, alpha: 0.75 } })];
    case 'price_label': return [line([a, { x: a.x + 14, y: a.y - 14 }], { width: 1 }), text({ x: a.x + 14, y: a.y - 20 }, view.format(price), { color: '#ffffff', box: { bg: color } })];
    case 'text': return [text(a, d.text || 'Text', { size: 13 })];
    case 'anchored_text': return [text({ x: a.x, y: a.y - 12 }, d.text || 'Text', { box: { bg: BOX } }), { k: 'ellipse', c: a, rx: 2.5, ry: 2.5, color, width: 1, fill: { color, alpha: 1 } }];
    case 'note_box': return [text(a, d.text || 'Note', { box: { bg: BOX, border: color } })];
  }

  // Free lines
  const tool = toolSpec(type);
  if (tool?.free) return p.length < 2 ? [] : [line(p, { width: d.lineWidth || tool.width, round: true, ...(type === 'highlighter' ? { alpha: 0.3 } : {}) })];
  if (tool?.open || tool?.tags) {
    if (!b) return [{ k: 'ellipse', c: a, rx: 3, ry: 3, color, width: 1, fill: { color, alpha: 1 } }];
    out.push(line(p, { round: true }));
    if (type === 'path_tool') out.push(arrowHead(p[p.length - 2], p[p.length - 1], color));
    if (!tool.tags) return out;
    const tags = tool.tags;
    if (type.startsWith('harm_') && p.length >= 3) {
      out.push(line(p.slice(0, 3), { closed: true, width: 0, fill: { color, alpha: 0.12 } }));
      if (p.length >= 5) out.push(line(p.slice(2, 5), { closed: true, width: 0, fill: { color, alpha: 0.12 } }));
      // How far each leg takes back the one before: these ratios tell the patterns apart.
      for (let i = 2; i < Math.min(points.length, tags.length); i++) {
        const leg = Math.abs(points[i - 1].price - points[i - 2].price);
        if (leg) out.push(label(mid(p[i - 2], p[i]), (Math.abs(points[i].price - points[i - 1].price) / leg).toFixed(3), color));
      }
    }
    p.slice(0, tags.length).forEach((at, i) => {
      const above = i === 0 ? (p[1]?.y ?? at.y) > at.y : (p[i - 1].y > at.y);
      out.push(text({ x: at.x, y: at.y + (above ? -14 : 14) }, tags[i], { align: 'center', color: '#ffffff', round: true, box: { bg: BOX, border: color } }));
    });
    if (p.length >= tags.length || p.length >= tool.points) out.push(label({ x: mid(p[0], p[p.length - 1]).x, y: Math.min(...p.map(q => q.y)) - 34 }, PATTERN_LABEL[type] ?? '', color));
    return out;
  }
  if (!b) return [{ k: 'ellipse', c: a, rx: 3, ry: 3, color, width: 1, fill: { color, alpha: 1 } }];

  // Two and three points
  const end = points[1]?.price ?? price;
  const left = Math.min(a.x, b.x), right = Math.max(a.x, b.x), top = Math.min(a.y, b.y), bottom = Math.max(a.y, b.y);
  const c = third(type, p);
  const offset = (q: Px, dx: number, dy: number): Px => ({ x: q.x + dx, y: q.y + dy });
  const box = (l: number, t: number, r: number, m: number): Px[] => [{ x: l, y: t }, { x: r, y: t }, { x: r, y: m }, { x: l, y: m }];
  const onBase = (x: number) => (b.x === a.x ? a.y : a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x));
  const zone = (alpha = 0.12) => line(box(left, top, right, bottom), { closed: true, fill: { color, alpha } });

  switch (type) {
    case 'trendline': return [line([a, b])];
    case 'smc_bos': case 'smc_choch': return [line([a, b]), label({ x: mid(a, b).x, y: top - 12 }, PATTERN_LABEL[type]!, color)];
    case 'ray': return [line([a, beyond(a, b, view)])];
    case 'extended_line': return [line([beyond(b, a, view), beyond(a, b, view)])];
    case 'arrow_line': return [line([a, b]), arrowHead(a, b, color)];
    case 'h_segment': return [line([a, { x: b.x, y: a.y }]), line([offset(a, 0, -4), offset(a, 0, 4)]), line([{ x: b.x, y: a.y - 4 }, { x: b.x, y: a.y + 4 }]), text({ x: left + 4, y: a.y - 10 }, view.format(price))];
    case 'info_line': return [line([a, b]), label(offset(mid(a, b), 0, -26), [`${view.format(end - price)} (${pct(price, end)})`, view.span(points[0].time, points[1].time)], end >= price ? UP : DOWN)];
    case 'trend_angle': {
      const angle = Math.atan2(a.y - b.y, b.x - a.x);
      return [line([a, b]), line([a, offset(a, 40, 0)], { dash: [3, 3], width: 1 }), { k: 'ellipse', c: a, rx: 24, ry: 24, from: angle > 0 ? -angle : 0, to: angle > 0 ? 0 : -angle, color, width: 1 }, text(offset(a, 30, angle > 0 ? -10 : 12), `${((angle * 180) / Math.PI).toFixed(1)}°`)];
    }

    case 'parallel_channel': {
      const dy = c.y - onBase(c.x);
      return [line([a, b, offset(b, 0, dy), offset(a, 0, dy)], { closed: true, width: 0, fill: { color, alpha: 0.08 } }), line([a, b]), line([offset(a, 0, dy), offset(b, 0, dy)]), line([offset(a, 0, dy / 2), offset(b, 0, dy / 2)], { dash: [4, 3], width: 1 })];
    }
    case 'disjoint_channel': {
      // The second line leans the other way by the same amount.
      const second = [{ x: a.x, y: c.y + (b.y - a.y) }, { x: b.x, y: c.y }];
      return [line([a, b, second[1], second[0]], { closed: true, width: 0, fill: { color, alpha: 0.08 } }), line([a, b]), line(second)];
    }
    case 'flat_channel': return [line([a, b, { x: b.x, y: c.y }, { x: a.x, y: c.y }], { closed: true, width: 0, fill: { color, alpha: 0.08 } }), line([a, b]), line([{ x: a.x, y: c.y }, { x: b.x, y: c.y }]), text({ x: left + 4, y: c.y - 10 }, view.format(view.priceAt(c.y)))];
    case 'regression_channel': {
      const bars = view.candles(points[0].time, points[1].time);
      if (bars.length < 3) return [line([a, b], { dash: [4, 3] }), label(offset(mid(a, b), 0, -14), 'Needs 3 candles or more', color)];
      const n = bars.length, mx = bars.reduce((s, q) => s + q.x, 0) / n, my = bars.reduce((s, q) => s + q.close, 0) / n;
      const slope = bars.reduce((s, q) => s + (q.x - mx) * (q.close - my), 0) / (bars.reduce((s, q) => s + (q.x - mx) ** 2, 0) || 1);
      const at = (x: number) => my + slope * (x - mx);
      const dev = 2 * Math.sqrt(bars.reduce((s, q) => s + (q.close - at(q.x)) ** 2, 0) / n);
      const row = (shift: number): Px[] => [bars[0].x, bars[n - 1].x].map(x => ({ x, y: view.yOf(at(x) + shift) ?? 0 }));
      const high = row(dev), low = row(-dev);
      return [line([...high, low[1], low[0]], { closed: true, width: 0, fill: { color, alpha: 0.08 } }), line(row(0)), line(high, { width: 1 }), line(low, { width: 1 })];
    }
    case 'pitchfork': case 'schiff_pitchfork': case 'inside_pitchfork': {
      const from = type === 'pitchfork' ? a : type === 'schiff_pitchfork' ? { x: a.x, y: (a.y + b.y) / 2 } : mid(a, b);
      const m = mid(b, c), dir = { x: m.x - from.x, y: m.y - from.y };
      const along = (q: Px) => beyond(q, offset(q, dir.x, dir.y), view);
      return [line([b, c], { width: 1 }), line([from, along(from)]), line([b, along(b)]), line([c, along(c)]), ...(from === a ? [] : [line([a, b], { width: 1, dash: [3, 3] })])];
    }

    case 'gann_fan': return [[1, 8], [1, 4], [1, 3], [1, 2], [1, 1], [2, 1], [3, 1], [4, 1], [8, 1]].flatMap(([t, q], i) => {
      const to = { x: b.x, y: a.y + ((b.y - a.y) * q) / t }, tint = TINT[i % TINT.length];
      const at = Math.abs(to.y - a.y) > Math.abs(b.y - a.y) ? { x: a.x + ((b.x - a.x) * t) / q, y: b.y } : to;
      return [line([a, beyond(a, to, view)], { color: t === q ? color : tint, width: t === q ? width : 1 }), text(offset(at, 4, -8), `${q}/${t}`, { color: t === q ? color : tint, size: 9 })];
    });
    case 'gann_box': return [zone(0.05), ...[0.25, 0.382, 0.5, 0.618, 0.75].flatMap((l, i) => {
      const x = a.x + (b.x - a.x) * l, y = a.y + (b.y - a.y) * l, more = { color: TINT[i + 1], width: 1, dash: [3, 3] };
      return [line([{ x, y: top }, { x, y: bottom }], more), line([{ x: left, y }, { x: right, y }], more), text({ x: left + 3, y: y - 7 }, String(l), { color: TINT[i + 1], size: 9 })];
    })];
    case 'gann_square': {
      const s = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y)), sx = b.x >= a.x ? 1 : -1, sy = b.y >= a.y ? 1 : -1;
      const corner = { x: a.x + s * sx, y: a.y + s * sy };
      const arcs = [0.25, 0.5, 0.75, 1].map((l, i): Shape => ({ k: 'ellipse', c: a, rx: s * l, ry: s * l, ...quarter(sx, sy), color: TINT[i + 1], width: 1 }));
      return [line(box(Math.min(a.x, corner.x), Math.min(a.y, corner.y), Math.max(a.x, corner.x), Math.max(a.y, corner.y)), { closed: true, fill: { color, alpha: 0.05 } }), line([a, corner], { width: 1 }), line([{ x: corner.x, y: a.y }, { x: a.x, y: corner.y }], { width: 1, dash: [3, 3] }), ...arcs];
    }

    // 0% is the end of the move and 100% its start, as traders read a pullback.
    case 'fib_retracement': return levels(LEVELS, l => end + (price - end) * l, left, right);
    case 'fib_extension': return levels(EXTENDED, l => price + (end - price) * l, left, Math.max(right, left + 60));
    case 'fib_trend_based': {
      const base = points[2]?.price ?? end;
      return [line([a, b, c], { width: 1, dash: [3, 3] }), ...levels(EXTENDED, l => base + (end - price) * l, Math.min(b.x, c.x), Math.max(b.x, c.x, Math.min(b.x, c.x) + 60))];
    }
    case 'fib_fan': return [line([a, b], { width: 1, dash: [3, 3] }), ...FAN.flatMap((l, i) => {
      const to = { x: b.x, y: b.y + (a.y - b.y) * l };
      return [line([a, beyond(a, to, view)], { color: TINT[i + 1], width: 1 }), text(offset(to, 4, -7), levelName(l), { color: TINT[i + 1], size: 9 })];
    })];
    case 'fib_arc': {
      const dist = Math.hypot(b.x - a.x, b.y - a.y), up = a.y <= b.y;
      return [line([a, b], { width: 1, dash: [3, 3] }), ...FAN.concat(1).flatMap((l, i): Shape[] => [{ k: 'ellipse', c: b, rx: dist * l, ry: dist * l, from: up ? Math.PI : 0, to: up ? 2 * Math.PI : Math.PI, color: TINT[(i + 1) % 7], width: 1 }, text({ x: b.x, y: b.y + (up ? -1 : 1) * dist * l - 6 }, levelName(l), { color: TINT[(i + 1) % 7], size: 9, align: 'center' })])];
    }
    case 'fib_speed_resistance': return [line(box(left, top, right, bottom), { closed: true, width: 1 }), ...FAN.concat(1).flatMap((l, i) => {
      const tint = TINT[(i + 1) % 7], more = { color: tint, width: 1 };
      return [line([a, beyond(a, { x: b.x, y: a.y + (b.y - a.y) * l }, view)], more), line([a, beyond(a, { x: a.x + (b.x - a.x) * l, y: b.y }, view)], more), text({ x: b.x + 4, y: a.y + (b.y - a.y) * l - 7 }, levelName(l), { color: tint, size: 9 })];
    })];
    case 'fib_spiral': {
      const start = Math.atan2(b.y - a.y, b.x - a.x), r = Math.hypot(b.x - a.x, b.y - a.y), pts: Px[] = [];
      // Grows by the golden ratio with every quarter turn and passes through the second point.
      for (let t = -4 * Math.PI; t <= 2 * Math.PI; t += Math.PI / 24) { const q = r * Math.pow(1.618034, t / (Math.PI / 2)); pts.push({ x: a.x + q * Math.cos(start + t), y: a.y + q * Math.sin(start + t) }); }
      return [line([a, b], { width: 1, dash: [3, 3] }), line(pts)];
    }
    case 'fib_time_zones': return [0, 1, 2, 3, 5, 8, 13, 21, 34, 55].flatMap((n, i) => {
      const x = a.x + (b.x - a.x) * n;
      return x < -1 || x > view.w + 1 ? [] : [line([{ x, y: 0 }, { x, y: view.h }], { color: TINT[i % 7], width: 1, dash: n > 1 ? undefined : [4, 3] }), text({ x: x + 4, y: view.h - 10 }, String(n), { color: TINT[i % 7], size: 9 })];
    });
    case 'fib_channel': {
      const dy = c.y - onBase(c.x);
      return LEVELS.flatMap((l, i) => [line([offset(a, 0, dy * l), offset(b, 0, dy * l)], { color: TINT[i], width: l % 1 ? 1 : width }), text(offset(a, 4, dy * l - 7), levelName(l), { color: TINT[i], size: 9 })]);
    }
    case 'fib_wedge': {
      const r1 = Math.atan2(b.y - a.y, b.x - a.x), r2 = Math.atan2(c.y - a.y, c.x - a.x), r = Math.hypot(b.x - a.x, b.y - a.y);
      let from = Math.min(r1, r2), to = Math.max(r1, r2);
      if (to - from > Math.PI) [from, to] = [to, from + 2 * Math.PI];
      const edge = { x: a.x + r * Math.cos(r2), y: a.y + r * Math.sin(r2) };
      return [line([a, b]), line([a, edge]), ...FAN.concat(1).map((l, i): Shape => ({ k: 'ellipse', c: a, rx: r * l, ry: r * l, from, to, color: TINT[(i + 1) % 7], width: 1 }))];
    }

    case 'rectangle': return [zone()];
    case 'smc_ob_bull': case 'smc_ob_bear': case 'smc_fvg': case 'smc_liquidity': case 'smc_breaker': case 'smc_mitigation':
      return [zone(0.16), text({ x: left + 6, y: top + 11 }, PATTERN_LABEL[type]!, { size: 10 })];
    case 'rotated_rectangle': {
      const len = Math.hypot(b.x - a.x, b.y - a.y) || 1, nx = -(b.y - a.y) / len, ny = (b.x - a.x) / len;
      const dist = (c.x - a.x) * nx + (c.y - a.y) * ny;
      return [line([a, b, offset(b, nx * dist, ny * dist), offset(a, nx * dist, ny * dist)], { closed: true, fill: { color, alpha: 0.12 } })];
    }
    case 'circle': { const r = Math.hypot(b.x - a.x, b.y - a.y); return [{ k: 'ellipse', c: a, rx: r, ry: r, color, width, fill: { color, alpha: 0.12 } }]; }
    case 'ellipse': return [{ k: 'ellipse', c: mid(a, b), rx: (right - left) / 2, ry: (bottom - top) / 2, color, width, fill: { color, alpha: 0.12 } }];
    case 'triangle': return [line([a, b, c], { closed: true, fill: { color, alpha: 0.12 } })];
    case 'arc': case 'bezier_curve': {
      // The curve passes through the third point (arc) or is pulled towards it (curve).
      const q = type === 'arc' ? { x: 2 * c.x - (a.x + b.x) / 2, y: 2 * c.y - (a.y + b.y) / 2 } : c;
      const pts = Array.from({ length: 33 }, (_, i) => { const t = i / 32, u = 1 - t; return { x: u * u * a.x + 2 * u * t * q.x + t * t * b.x, y: u * u * a.y + 2 * u * t * q.y + t * t * b.y }; });
      return type === 'arc' ? [line(pts, { fill: { color, alpha: 0.12 } })] : [line(pts), line([a, c, b], { width: 0.75, dash: [3, 3] })];
    }

    case 'callout': return [line([a, b], { width: 1 }), { k: 'ellipse', c: a, rx: 2.5, ry: 2.5, color, width: 1, fill: { color, alpha: 1 } }, text(b, d.text || 'Note', { box: { bg: BOX, border: color } })];

    case 'price_range': case 'forecast_range': {
      const m = mid(a, b), tint = end >= price ? UP : DOWN;
      return [line(box(left, top, right, bottom), { closed: true, width: 0, fill: { color: tint, alpha: 0.1 } }), line([{ x: left, y: a.y }, { x: right, y: a.y }], { width: 1 }), line([{ x: left, y: b.y }, { x: right, y: b.y }], { width: 1 }), line([{ x: m.x, y: a.y }, { x: m.x, y: b.y }]), arrowHead({ x: m.x, y: a.y }, { x: m.x, y: b.y }, color),
        label({ x: m.x, y: end >= price ? top - 16 : bottom + 16 }, [`${type === 'forecast_range' ? 'Forecast ' : ''}${view.format(end - price)} (${pct(price, end)})`], tint)];
    }
    case 'date_range': { const m = mid(a, b); return [line(box(left, top, right, bottom), { closed: true, width: 0, fill: { color, alpha: 0.1 } }), line([{ x: a.x, y: top }, { x: a.x, y: bottom }], { width: 1 }), line([{ x: b.x, y: top }, { x: b.x, y: bottom }], { width: 1 }), line([{ x: a.x, y: m.y }, { x: b.x, y: m.y }]), arrowHead({ x: a.x, y: m.y }, { x: b.x, y: m.y }, color), label({ x: m.x, y: bottom + 16 }, view.span(points[0].time, points[1].time), color)]; }
    case 'bars_pattern': {
      // A copy of the candles between the points, moved to start where the finger lifted.
      const bars = view.candles(points[0].time, points[1].time), last = bars[bars.length - 1];
      if (!last) return [zone(0.06)];
      const w = bars.length > 1 ? (last.x - bars[0].x) / (bars.length - 1) : 6, dx = last.x + w - bars[0].x, dy = end - bars[0].open;
      const y = (v: number) => view.yOf(v + dy) ?? 0;
      return [line([{ x: left, y: top }, { x: right, y: top }, { x: right, y: bottom }, { x: left, y: bottom }], { closed: true, width: 1, dash: [4, 3] }), ...bars.flatMap(q => {
        const x = q.x + dx, tint = q.close >= q.open ? UP : DOWN, half = Math.max(1, w * 0.35);
        return [line([{ x, y: y(q.high) }, { x, y: y(q.low) }], { color: tint, width: 1 }), line(box(x - half, y(Math.max(q.open, q.close)), x + half, y(Math.min(q.open, q.close)) + 1), { closed: true, color: tint, width: 1, fill: { color: tint, alpha: 0.35 } })];
      })];
    }
    case 'long_position': case 'short_position': case 'risk_reward': {
      // Entry, target, stop. Older drawings have no stop: it is as far away as the target.
      const stop = points[2]?.price ?? price - (end - price), ys = view.yOf(stop) ?? a.y;
      const r = Math.max(b.x, p[2]?.x ?? b.x, a.x + 40), risk = Math.abs(price - stop);
      const name = type === 'long_position' ? 'Long' : type === 'short_position' ? 'Short' : 'Plan';
      return [line(box(a.x, Math.min(a.y, b.y), r, Math.max(a.y, b.y)), { closed: true, width: 0, fill: { color: UP, alpha: 0.16 } }), line(box(a.x, Math.min(a.y, ys), r, Math.max(a.y, ys)), { closed: true, width: 0, fill: { color: DOWN, alpha: 0.16 } }),
        line([a, { x: r, y: a.y }], { color: MUTED, width: 1 }), line([{ x: a.x, y: b.y }, { x: r, y: b.y }], { color: UP }), line([{ x: a.x, y: ys }, { x: r, y: ys }], { color: DOWN }),
        label({ x: (a.x + r) / 2, y: b.y + (b.y <= a.y ? -14 : 14) }, `Target ${view.format(end)} (${pct(price, end)})`, UP), label({ x: (a.x + r) / 2, y: ys + (ys >= a.y ? 14 : -14) }, `Stop ${view.format(stop)} (${pct(price, stop)})`, DOWN),
        label({ x: (a.x + r) / 2, y: a.y }, `${name} ${view.format(price)}  1:${risk ? (Math.abs(end - price) / risk).toFixed(2) : '–'}`)];
    }
  }
  return [line([a, b])];

  function levels(list: number[], at: (l: number) => number, l: number, r: number): Shape[] {
    return list.flatMap((level, i) => {
      const value = at(level), y = view.yOf(value), tint = TINT[i % TINT.length];
      return y === null ? [] : [line([{ x: l, y }, { x: r, y }], { color: tint, width: Math.min(width, 1.5) }), text({ x: l + 4, y: y - 8 }, `${levelName(level)}  ${view.format(value)}`, { color: tint, size: 9 })];
    });
  }
}

/** Quarter circle of a corner that opens towards (sx, sy). */
const quarter = (sx: number, sy: number) => ({ from: sx > 0 ? (sy > 0 ? 0 : 1.5 * Math.PI) : sy > 0 ? 0.5 * Math.PI : Math.PI, to: sx > 0 ? (sy > 0 ? 0.5 * Math.PI : 2 * Math.PI) : sy > 0 ? Math.PI : 1.5 * Math.PI });

function arrowHead(from: Px, to: Px, color: string): Shape {
  const a = Math.atan2(to.y - from.y, to.x - from.x), wing = (d: number): Px => ({ x: to.x - 10 * Math.cos(a + d), y: to.y - 10 * Math.sin(a + d) });
  return { k: 'line', pts: [to, wing(0.42), wing(-0.42)], closed: true, color, width: 1, fill: { color, alpha: 1 } };
}

// ---------------------------------------------------------------- touching ----

const FONT = 11;
export const textSize = (s: Extract<Shape, { k: 'text' }>, measure: (line: string, size: number) => number) => {
  const size = s.size ?? FONT, pad = s.box ? 5 : 0;
  const w = Math.max(...s.lines.map(l => measure(l, size))) + pad * 2, h = s.lines.length * (size + 3) + pad;
  const x = s.align === 'center' ? s.at.x - w / 2 : s.align === 'right' ? s.at.x - w : s.at.x;
  return { x, y: s.at.y - h / 2, w, h, size, pad };
};
const roughly = (line: string, size: number) => line.length * size * 0.6;

function toSegment(q: Px, a: Px, b: Px): number {
  const dx = b.x - a.x, dy = b.y - a.y, len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, ((q.x - a.x) * dx + (q.y - a.y) * dy) / len)) : 0;
  return Math.hypot(q.x - a.x - t * dx, q.y - a.y - t * dy);
}
function inside(q: Px, poly: Px[]): boolean {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) if ((poly[i].y > q.y) !== (poly[j].y > q.y) && q.x < ((poly[j].x - poly[i].x) * (q.y - poly[i].y)) / (poly[j].y - poly[i].y) + poly[i].x) hit = !hit;
  return hit;
}

/** Pixels from the touch to the drawing: 0 on it, a little more for a touch into a filled area, null for no hit. */
export function distanceTo(shapes: readonly Shape[], q: Px, reach: number): number | null {
  let best = Infinity;
  for (const s of shapes) {
    if (s.k === 'text') {
      const r = textSize(s, roughly);
      if (q.x >= r.x - 4 && q.x <= r.x + r.w + 4 && q.y >= r.y - 4 && q.y <= r.y + r.h + 4) best = Math.min(best, 1);
    } else if (s.k === 'ellipse') {
      const n = Math.hypot((q.x - s.c.x) / (s.rx || 1), (q.y - s.c.y) / (s.ry || 1));
      let at = Math.atan2(q.y - s.c.y, q.x - s.c.x);
      if (s.from !== undefined) { while (at < s.from) at += 2 * Math.PI; if (at > s.to!) continue; }
      best = Math.min(best, Math.abs(n - 1) * Math.min(s.rx, s.ry), s.fill && n <= 1 ? reach * 0.9 : Infinity);
    } else {
      if (s.width || !s.closed) for (let i = 1; i < s.pts.length; i++) best = Math.min(best, Math.max(0, toSegment(q, s.pts[i - 1], s.pts[i]) - s.width / 2));
      if (s.closed && s.width) best = Math.min(best, toSegment(q, s.pts[s.pts.length - 1], s.pts[0]));
      if (s.fill && inside(q, s.pts)) best = Math.min(best, reach * 0.9);
    }
  }
  return best <= reach ? best : null;
}

/** Leaves out points that lie on the way anyway; a freehand line keeps its look with a tenth of them. */
export function simplify<T extends Px>(pts: T[], tolerance = 0.75): T[] {
  if (pts.length < 3) return pts;
  let far = 0, at = 0;
  for (let i = 1; i < pts.length - 1; i++) { const d = toSegment(pts[i], pts[0], pts[pts.length - 1]); if (d > far) { far = d; at = i; } }
  return far <= tolerance ? [pts[0], pts[pts.length - 1]] : [...simplify(pts.slice(0, at + 1), tolerance).slice(0, -1), ...simplify(pts.slice(at), tolerance)];
}
