import { beforeEach, describe, expect, it } from 'vitest';
import { categories, type DrawingLine, type DrawingMode } from '@/components/ChartDrawingTools';
import { change, loadHistory, saveHistory, stepBack, stepForward } from '@/lib/drawings/history';
import { distanceTo, shapesOf, simplify, type Px, type Shape, type ShapeView } from '@/lib/drawings/shapes';
import { candleStep, timeAxis, toSeconds } from '@/lib/drawings/timeAxis';
import { finishedDrawing, placingHint, pointsOf, toolSpec } from '@/lib/drawings/tools';

const MIN = 60, DAY = 86_400;
const T0 = Date.UTC(2026, 11, 21, 3, 45) / 1000; // Monday 9:15 in India
/** Two days of 5-minute candles with the night between them. */
const five = [0, 1].flatMap(d => Array.from({ length: 75 }, (_, i) => T0 + d * DAY + i * 5 * MIN));
const axisOf = (times: number[], spacing = 6, left = 10) => timeAxis(times, i => left + i * spacing, spacing);

describe('where a moment lies on the chart', () => {
  const axis = axisOf(five);

  it('finds the candle, a place between two candles and the empty space around them', () => {
    expect(axis.toX(five[10])).toBe(10 + 60);
    expect(axis.toX(five[10] + 150)).toBeCloseTo(10 + 63);
    expect(axis.toX(five[149] + 10 * MIN)).toBeCloseTo(10 + 151 * 6);
    expect(axis.toX(five[0] - 5 * MIN)).toBeCloseTo(4);
    for (const x of [-20, 10, 64, 459, 1000]) expect(axis.toX(axis.toTime(x)!)).toBeCloseTo(x, 6);
  });

  it('keeps a point in place when the timeframe changes', () => {
    const at = five[20]; // no 15-minute candle and no daily candle starts there
    const fifteen = axisOf(five.filter((_, i) => i % 3 === 0)), daily = axisOf([0, 1].map(d => Math.floor((T0 + d * DAY) / DAY) * DAY));
    expect(fifteen.toX(at)).toBeCloseTo(10 + (20 / 3) * 6);
    // Between the candle of its day and the next one. The chart itself has no answer for such a time.
    expect(daily.toX(at)!).toBeGreaterThan(10);
    expect(daily.toX(at)!).toBeLessThan(16);
  });

  it('snaps to candles, also in the empty space after the last one', () => {
    expect(axis.toTime(10 + 61, true)).toBe(five[10]);
    expect(axis.toTime(10 + 151 * 6 + 2, true)).toBe(five[149] + 10 * MIN);
    expect(axis.nearest(10_000)).toBe(149);
  });

  it('places what older versions saved as the position of a candle', () => {
    expect(axis.toX(12)).toBe(10 + 72);
    expect(axis.toX(12.5)).toBeCloseTo(10 + 75);
  });

  it('reads every kind of chart time, and counts candles without the night', () => {
    expect(toSeconds('2026-12-24')).toBe(Date.UTC(2026, 11, 24) / 1000);
    expect(toSeconds({ year: 2026, month: 12, day: 24 })).toBe(Date.UTC(2026, 11, 24) / 1000);
    expect(candleStep(five)).toBe(300);
    expect(axis.bars(five[74], five[75])).toBe(1);
  });

  it('answers nothing without candles', () => {
    const none = timeAxis([], () => null);
    expect([none.toX(5e8), none.toTime(10), none.nearest(3)]).toEqual([null, null, -1]);
  });
});

const view: ShapeView = {
  w: 320, h: 500, priceAt: y => 1000 - y, yOf: p => 1000 - p, span: () => '10 bars, 50m', format: p => p.toFixed(2),
  candles: (a, b) => five.filter(t => t >= Math.min(a, b) && t <= Math.max(a, b)).map((t, i) => ({ x: 10 + five.indexOf(t) * 6, open: 700 + i, close: 701 + i, high: 703 + i, low: 698 + i })),
};
const axis = axisOf(five);
const SPOTS: Px[] = [{ x: 40, y: 300 }, { x: 100, y: 200 }, { x: 160, y: 330 }, { x: 190, y: 180 }, { x: 220, y: 300 }, { x: 250, y: 240 }, { x: 280, y: 360 }];
const chartPoint = (p: Px) => ({ time: axis.toTime(p.x, true)!, price: view.priceAt(p.y) });
const draw = (d: DrawingLine): Shape[] => { const pts = pointsOf(d); return shapesOf(d, pts, pts.map(p => ({ x: Number.isNaN(p.time) ? 160 : axis.toX(p.time)!, y: view.yOf(p.price)! })), view); };
const modes = [...new Set(categories.flatMap(c => c.tools).map(t => t.mode))].filter(m => m !== 'eraser' && m !== 'laser');
const make = (mode: DrawingMode) => finishedDrawing(mode, 'd', SPOTS.slice(0, Math.max(toolSpec(mode)!.points, toolSpec(mode)!.open || toolSpec(mode)!.free ? 4 : 1)).map(chartPoint), { span: 3000, height: 20 }, toolSpec(mode)!.text ? 'Watch this level' : undefined);

describe('every tool of the menu', () => {
  it.each(modes)('%s can be placed, is drawn and can be touched where it is drawn', mode => {
    const d = make(mode), shapes = draw(d);
    expect(shapes.length).toBeGreaterThan(0);
    const numbers = JSON.stringify(shapes);
    expect(numbers).not.toMatch(/null|NaN/); // JSON writes NaN and Infinity as null
    const line = shapes.find(s => s.k === 'line' && s.width) as Extract<Shape, { k: 'line' }> | undefined;
    const round = shapes.find(s => s.k === 'ellipse') as Extract<Shape, { k: 'ellipse' }> | undefined;
    const spot = line ? { x: (line.pts[0].x + line.pts[1].x) / 2, y: (line.pts[0].y + line.pts[1].y) / 2 } : round ? { x: round.c.x + round.rx, y: round.c.y } : (shapes.find(s => s.k === 'text') as Extract<Shape, { k: 'text' }>).at;
    expect(distanceTo(shapes, spot, 22)).toBeLessThanOrEqual(2);
    for (let n = 0; n < toolSpec(mode)!.points; n++) expect(placingHint(mode, n)).not.toBe('');
  });

  it('draws what older versions saved with two points only', () => {
    for (const mode of ['pitchfork', 'schiff_pitchfork', 'parallel_channel', 'triangle', 'fib_channel', 'fib_wedge', 'long_position', 'risk_reward', 'bezier_curve', 'rotated_rectangle', 'disjoint_channel', 'callout'] as const) {
      const shapes = draw({ id: 'old', type: mode, color: '#fff', points: SPOTS.slice(0, 2).map(chartPoint) });
      expect(shapes.length, mode).toBeGreaterThan(0);
      expect(JSON.stringify(shapes), mode).not.toMatch(/null/);
    }
  });

  it('is not chosen by a tap somewhere else', () => {
    expect(distanceTo(draw(make('trendline')), { x: 250, y: 450 }, 22)).toBeNull();
    // Into a filled area counts, but less than a line that passes there.
    const inside = distanceTo(draw(make('rectangle')), { x: 70, y: 250 }, 22);
    expect(inside).toBeGreaterThan(distanceTo(draw(make('trendline')), { x: 70, y: 250 }, 22)!);
  });
});

describe('what the tools show', () => {
  const texts = (d: DrawingLine) => draw(d).flatMap(s => (s.k === 'text' ? s.lines : []));

  it('a retracement counts from the end of the move: 0% there, 100% at its start', () => {
    const d: DrawingLine = { id: 'f', type: 'fib_retracement', color: '#fff', points: [{ time: five[5], price: 700 }, { time: five[20], price: 800 }] };
    expect(texts(d)).toContain('0%  800.00');
    expect(texts(d)).toContain('38.2%  761.80');
    expect(texts(d)).toContain('100%  700.00');
  });

  it('a trade plan gets target and stop with one tap, on the right side of the price', () => {
    const long = finishedDrawing('long_position', 'l', [{ time: five[10], price: 750 }], { span: 3000, height: 10 });
    expect(long.points!.map(p => p.price)).toEqual([750, 770, 740]);
    expect(finishedDrawing('short_position', 's', [{ time: five[10], price: 750 }], { span: 3000, height: 10 }).points!.map(p => p.price)).toEqual([750, 730, 760]);
    expect(texts(long)).toEqual(['Target 770.00 (+2.67%)', 'Stop 740.00 (-1.33%)', 'Long 750.00  1:2.00']);
  });

  it('a pitchfork runs from the first point through the middle of the other two', () => {
    const [, median] = draw(make('pitchfork')).filter(s => s.k === 'line') as Extract<Shape, { k: 'line' }>[];
    const p = make('pitchfork').points!.map(q => ({ x: axis.toX(q.time)!, y: view.yOf(q.price)! })), m = { x: (p[1].x + p[2].x) / 2, y: (p[1].y + p[2].y) / 2 };
    const slope = (a: Px, b: Px) => (b.y - a.y) / (b.x - a.x);
    expect(median.pts[0]).toEqual(p[0]);
    expect(slope(median.pts[0], median.pts[1])).toBeCloseTo(slope(p[0], m));
  });

  it('a regression follows the candles between its points, not the points', () => {
    const d: DrawingLine = { id: 'r', type: 'regression_channel', color: '#fff', points: [{ time: five[0], price: 100 }, { time: five[10], price: 100 }] };
    const middle = (draw(d) as Extract<Shape, { k: 'line' }>[])[1];
    expect(middle.pts.map(p => view.priceAt(p.y))).toEqual([expect.closeTo(701, 4), expect.closeTo(711, 4)]);
  });

  it('a pattern names its points and shows how far each leg goes back', () => {
    const t = texts(make('harm_bat'));
    expect(t.filter(x => 'XABCD'.includes(x) && x.length === 1)).toEqual(['X', 'A', 'B', 'C', 'D']);
    expect(t.filter(x => /^\d\.\d{3}$/.test(x))).toHaveLength(3);
    expect(texts(make('ell_impulse')).filter(x => /^[0-5]$/.test(x))).toEqual(['0', '1', '2', '3', '4', '5']);
  });

  it('a horizontal line is saved with its price, as before', () => {
    expect(make('hline')).toEqual({ id: 'd', type: 'hline', color: expect.any(String), price: 700 });
  });
});

it('a freehand line keeps its shape with fewer points', () => {
  const wave = Array.from({ length: 400 }, (_, i) => ({ x: i, y: 100 + 40 * Math.sin(i / 30) }));
  const kept = simplify(wave);
  expect(kept.length).toBeLessThan(60);
  for (const p of wave) expect(distanceTo([{ k: 'line', pts: kept, color: '', width: 1 }], p, 5)).toBeLessThan(1);
  expect(simplify([{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 10, y: 0 }])).toHaveLength(2);
});

describe('saving, undo and redo', () => {
  beforeEach(() => localStorage.clear());
  const line = (id: string, price = 1): DrawingLine => ({ id, type: 'hline', color: '#fff', price });

  it('keeps the drawings of each symbol apart', () => {
    saveHistory(change(loadHistory('TCS'), [line('a')], 'add'));
    expect(loadHistory('TCS').list).toEqual([line('a')]);
    expect(loadHistory('INFY').list).toEqual([]);
  });

  it('undoes and redoes adding, moving, colouring and deleting', () => {
    const steps = [[line('a')], [line('a', 5)], [{ ...line('a', 5), color: '#f00' }], []];
    let h = loadHistory('TCS');
    ['add', 'move:a:price', 'style:a:color', 'remove'].forEach((what, i) => { h = change(h, steps[i], what, i * 5000); });
    const seen = [];
    while (h.undo.length) { h = stepBack(h); seen.push(h.list); }
    expect(seen).toEqual([steps[2], steps[1], steps[0], []]);
    while (h.redo.length) h = stepForward(h);
    expect(h.list).toEqual([]);
    expect(stepForward(h)).toBe(h);
  });

  it('joins the steps of one slider, and nothing else', () => {
    let h = change(loadHistory('TCS'), [line('a')], 'add', 0);
    for (let i = 1; i <= 10; i++) h = change(h, [{ ...line('a'), opacity: i / 10 }], 'style:a:opacity', 1000 + i * 50);
    expect(h.undo).toHaveLength(2);
    expect(stepBack(h).list).toEqual([line('a')]);
  });

  it('starts empty with unreadable data and survives a full device', () => {
    localStorage.setItem('chart_drawings_TCS', '{broken');
    expect(loadHistory('TCS').list).toEqual([]);
    localStorage.setItem('chart_drawings_TCS', JSON.stringify([null, { id: 'x' }, line('ok')]));
    expect(loadHistory('TCS').list).toEqual([line('ok')]);
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = () => { throw new Error('QuotaExceededError'); };
    try { expect(saveHistory(change(loadHistory('TCS'), [line('b')], 'add'))).toBe(false); } finally { Storage.prototype.setItem = setItem; }
  });
});
