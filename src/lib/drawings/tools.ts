import type { DrawingLine, DrawingMode } from '@/components/ChartDrawingTools';

/**
 * How each drawing tool is placed. One list for all charts: the drawing layer, the shapes and the tests
 * read it, so a tool cannot be offered without a way to place it (src/test/drawingTools.test.ts).
 */
export interface ToolSpec {
  /** Points the user sets. A drag sets two, every further tap one more. */
  points: number;
  /** A line under the finger from press to release. */
  free?: boolean;
  /** Any number of points; tapping the last one again ends it. */
  open?: boolean;
  /** Asks for a text first. */
  text?: boolean;
  /** Letters or numbers at the points of a pattern. */
  tags?: string[];
  color: string;
  width?: number;
}

const GREEN = '#22c55e', AMBER = '#f59e0b', CYAN = '#06b6d4', BLUE = '#3b82f6', VIOLET = '#8b5cf6', RED = '#ef4444', YELLOW = '#eab308', GREY = '#94a3b8';
const XABCD = ['X', 'A', 'B', 'C', 'D'];
const spec = (points: number, color: string, more: Partial<ToolSpec> = {}): ToolSpec => ({ points, color, ...more });

export const TOOLS: Record<Exclude<DrawingMode, 'none' | 'eraser' | 'laser'>, ToolSpec> = {
  trendline: spec(2, GREEN), ray: spec(2, GREEN), extended_line: spec(2, GREEN), arrow_line: spec(2, GREEN), info_line: spec(2, CYAN), trend_angle: spec(2, AMBER), h_segment: spec(2, AMBER),
  hline: spec(1, AMBER), vline: spec(1, CYAN), cross_line: spec(1, GREY), h_ray: spec(1, AMBER), v_ray: spec(1, CYAN), arrow_marker_standalone: spec(1, AMBER),

  parallel_channel: spec(3, CYAN), disjoint_channel: spec(3, CYAN), flat_channel: spec(3, CYAN), regression_channel: spec(2, VIOLET),
  pitchfork: spec(3, VIOLET), schiff_pitchfork: spec(3, VIOLET), inside_pitchfork: spec(3, VIOLET),

  gann_fan: spec(2, AMBER), gann_box: spec(2, AMBER), gann_square: spec(2, AMBER),

  fib_retracement: spec(2, AMBER), fib_extension: spec(2, VIOLET), fib_trend_based: spec(3, AMBER), fib_fan: spec(2, AMBER), fib_arc: spec(2, AMBER),
  fib_speed_resistance: spec(2, VIOLET), fib_spiral: spec(2, AMBER), fib_time_zones: spec(2, CYAN), fib_channel: spec(3, AMBER), fib_wedge: spec(3, AMBER),

  rectangle: spec(2, BLUE), rotated_rectangle: spec(3, BLUE), circle: spec(2, BLUE), ellipse: spec(2, BLUE), triangle: spec(3, BLUE), arc: spec(3, BLUE), bezier_curve: spec(3, VIOLET),
  polyline: spec(2, GREEN, { open: true }), path_tool: spec(2, GREEN, { open: true }),

  pen: spec(2, GREEN, { free: true, width: 1.5 }), brush: spec(2, GREEN, { free: true, width: 3 }), highlighter: spec(2, YELLOW, { free: true, width: 12 }),

  text: spec(1, AMBER, { text: true }), anchored_text: spec(1, AMBER, { text: true }), note_box: spec(1, YELLOW, { text: true }), callout: spec(2, AMBER, { text: true }),
  arrow_marker_up: spec(1, GREEN), arrow_marker_down: spec(1, RED), flag: spec(1, AMBER), price_label: spec(1, BLUE),

  price_range: spec(2, AMBER), date_range: spec(2, CYAN), bars_pattern: spec(2, CYAN), risk_reward: spec(3, AMBER), long_position: spec(1, GREEN), short_position: spec(1, RED),
  forecast_range: spec(2, '#fb7185'),

  harm_gartley: spec(5, '#22d3ee', { tags: XABCD }), harm_bat: spec(5, '#a78bfa', { tags: XABCD }), harm_alt_bat: spec(5, '#c084fc', { tags: XABCD }), harm_butterfly: spec(5, '#f472b6', { tags: XABCD }),
  harm_crab: spec(5, '#fb7185', { tags: XABCD }), harm_deep_crab: spec(5, RED, { tags: XABCD }), harm_cypher: spec(5, '#facc15', { tags: XABCD }), harm_anti_bat: spec(5, '#60a5fa', { tags: XABCD }),
  harm_shark: spec(5, '#fb923c', { tags: ['0', 'X', 'A', 'B', 'C'] }), harm_abcd: spec(4, '#84cc16', { tags: ['A', 'B', 'C', 'D'] }), harm_3drives: spec(7, '#34d399', { tags: ['0', '1', 'A', '2', 'B', '3', 'C'] }),

  ell_impulse: spec(6, GREEN, { tags: ['0', '1', '2', '3', '4', '5'] }), ell_diagonal: spec(6, CYAN, { tags: ['0', '1', '2', '3', '4', '5'] }), ell_corrective: spec(4, RED, { tags: ['0', 'A', 'B', 'C'] }),
  ell_triangle: spec(6, YELLOW, { tags: ['0', 'A', 'B', 'C', 'D', 'E'] }), ell_double: spec(4, '#a855f7', { tags: ['0', 'W', 'X', 'Y'] }), ell_triple: spec(6, '#ec4899', { tags: ['0', 'W', 'X', 'Y', 'X', 'Z'] }),

  smc_ob_bull: spec(2, GREEN), smc_ob_bear: spec(2, RED), smc_fvg: spec(2, '#a855f7'), smc_liquidity: spec(2, '#facc15'), smc_breaker: spec(2, '#fb923c'), smc_mitigation: spec(2, '#60a5fa'),
  smc_bos: spec(2, GREEN), smc_choch: spec(2, RED), smc_eqh_eql: spec(1, GREY),
};

export const toolSpec = (mode: DrawingMode): ToolSpec | null => (TOOLS as Partial<Record<DrawingMode, ToolSpec>>)[mode] ?? null;

/** Tools that mark one price across the whole chart; they are saved with `price` and without points. */
export const isPriceLine = (type: DrawingMode) => type === 'hline' || type === 'smc_eqh_eql';

export interface ChartPoint { time: number; price: number }

/** Points as they are drawn and moved, whatever version saved them. */
export function pointsOf(d: Pick<DrawingLine, 'type' | 'price' | 'points'>): ChartPoint[] {
  return d.points?.length ? d.points : d.price != null ? [{ time: NaN, price: d.price }] : [];
}

/** What is saved. `span` and `height` size the plan of a trade that is placed with one tap. */
export function finishedDrawing(mode: DrawingMode, id: string, points: ChartPoint[], size: { span: number; height: number }, text?: string): DrawingLine {
  const tool = toolSpec(mode)!;
  const base = { id, type: mode, color: tool.color, ...(tool.width ? { lineWidth: tool.width } : {}), ...(text ? { text } : {}) };
  if (isPriceLine(mode)) return { ...base, price: points[0].price };
  if (mode === 'long_position' || mode === 'short_position') {
    const [entry] = points, up = mode === 'long_position' ? 1 : -1, end = entry.time + size.span;
    return { ...base, points: [entry, { time: end, price: entry.price + up * size.height * 2 }, { time: end, price: entry.price - up * size.height }] };
  }
  return { ...base, points };
}

/** One line for the user while a tool is active. */
export function placingHint(mode: DrawingMode, placed: number): string {
  if (mode === 'eraser') return 'Tap or wipe over a drawing to delete it';
  if (mode === 'laser') return 'Move over the chart to point at something. Nothing is saved';
  const tool = toolSpec(mode);
  if (!tool) return '';
  if (tool.free) return 'Draw with your finger';
  if (tool.open) return placed ? 'Tap the next point, or Done' : 'Tap the first point';
  if (tool.points === 1) return 'Tap the chart. Hold and move to place it exactly';
  const next = tool.tags?.[placed];
  if (next) return `Tap point ${next} (${placed + 1} of ${tool.points})`;
  return placed ? `Tap point ${placed + 1} of ${tool.points}` : tool.points === 2 ? 'Drag over the chart, or tap 2 points' : `Drag the first line, then tap point 3`;
}
