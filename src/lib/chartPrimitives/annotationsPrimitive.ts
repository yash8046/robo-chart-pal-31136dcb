/**
 * Marks that belong to the candles on screen: highest and lowest price, day separators and the time
 * left in the current candle. Drawn on the chart's own canvas, so panning costs no React render.
 */
import type { IChartApi, ISeriesApi, ISeriesPrimitive, ISeriesPrimitiveAxisView, SeriesAttachedParameter, SeriesType, Time } from 'lightweight-charts';

export interface AnnotationBar { time: number; open: number; high: number; low: number; close: number }
export interface AnnotationOptions {
  highLow: boolean;
  dayBreaks: boolean;
  /** Text for the price axis under the last price, or null. */
  countdown: string | null;
  color: string;
  lineColor: string;
  countdownColor: string;
  format: (price: number) => string;
}

/** The part of the chart's canvas target that is used here. */
interface Target {
  useBitmapCoordinateSpace(draw: (scope: { context: CanvasRenderingContext2D; horizontalPixelRatio: number; verticalPixelRatio: number; bitmapSize: { width: number; height: number } }) => void): void;
}

const IST = 19_800;
const day = (t: number) => Math.floor((t + IST) / 86_400);
/** More separators than this turn into a pattern of their own. */
const MAX_DAYS = 8;
const NO_LABELS: readonly ISeriesPrimitiveAxisView[] = [];

/** What is on screen between two (fractional) bar positions. */
export function visibleMarks(bars: readonly AnnotationBar[], from: number, to: number) {
  const first = Math.max(0, Math.ceil(from));
  const last = Math.min(bars.length - 1, Math.floor(to));
  let high = -1, low = -1;
  const days: number[] = [];
  for (let i = first; i <= last; i++) {
    if (high < 0 || bars[i].high > bars[high].high) high = i;
    if (low < 0 || bars[i].low < bars[low].low) low = i;
    if (i > 0 && day(bars[i].time) !== day(bars[i - 1].time)) days.push(bars[i].time);
  }
  return { high, low, days: days.length > MAX_DAYS ? [] : days };
}

export class AnnotationsPrimitive implements ISeriesPrimitive<Time> {
  private chart: IChartApi | null = null;
  private series: ISeriesApi<SeriesType> | null = null;
  private update: (() => void) | null = null;
  private bars: readonly AnnotationBar[] = [];
  private label: { key: string; views: readonly ISeriesPrimitiveAxisView[] } = { key: '', views: NO_LABELS };
  private options: AnnotationOptions = { highLow: false, dayBreaks: false, countdown: null, color: '#fff', lineColor: '#888', countdownColor: '#089981', format: String };

  attached(p: SeriesAttachedParameter<Time>) { this.chart = p.chart as unknown as IChartApi; this.series = p.series; this.update = p.requestUpdate; }
  detached() { this.chart = null; this.series = null; this.update = null; }
  set(bars: readonly AnnotationBar[], options: Partial<AnnotationOptions>) {
    this.bars = bars;
    this.options = { ...this.options, ...options };
    this.update?.();
  }

  paneViews() { return [{ zOrder: () => 'top' as const, renderer: () => ({ draw: (target: Target) => this.draw(target) }) }]; }

  /** The same list until something changes: the axis stores the moved position of a label in it. */
  priceAxisViews(): readonly ISeriesPrimitiveAxisView[] {
    const { countdown, countdownColor } = this.options;
    const last = this.bars[this.bars.length - 1];
    const y = countdown && last && this.series ? this.series.priceToCoordinate(last.close) : null;
    if (y == null) return NO_LABELS;
    const key = `${y}|${countdown}|${countdownColor}`;
    if (key !== this.label.key) {
      this.label = {
        key,
        // One pixel lower than the price label: the axis then pushes it just below.
        views: [{ coordinate: () => y + 1, text: () => countdown!, textColor: () => '#fff', backColor: () => countdownColor, tickVisible: () => false }],
      };
    }
    return this.label.views;
  }

  private draw(target: Target) {
    const { chart, series, bars, options: o } = this;
    if (!chart || !series || !bars.length || !(o.highLow || o.dayBreaks)) return;
    target.useBitmapCoordinateSpace(({ context: ctx, horizontalPixelRatio: h, verticalPixelRatio: v, bitmapSize }) => {
      const scale = chart.timeScale();
      const range = scale.getVisibleLogicalRange();
      if (!range) return;
      const marks = visibleMarks(bars, range.from, range.to);
      ctx.save();
      if (o.dayBreaks) {
        ctx.strokeStyle = o.lineColor;
        ctx.lineWidth = Math.max(1, Math.round(h));
        ctx.setLineDash([4 * v, 4 * v]);
        for (const time of marks.days) {
          const x = scale.timeToCoordinate(time as Time);
          if (x == null) continue;
          ctx.beginPath();
          ctx.moveTo(Math.round(x * h) + 0.5, 0);
          ctx.lineTo(Math.round(x * h) + 0.5, bitmapSize.height);
          ctx.stroke();
        }
        ctx.setLineDash([]);
      }
      if (o.highLow && marks.high >= 0) {
        ctx.font = `${Math.round(11 * v)}px Inter, system-ui, sans-serif`;
        ctx.textBaseline = 'middle';
        ctx.fillStyle = o.color;
        ctx.strokeStyle = o.color;
        ctx.lineWidth = Math.max(1, Math.round(v));
        const mark = (index: number, price: number) => {
          const x = scale.timeToCoordinate(bars[index].time as Time);
          const y = series.priceToCoordinate(price);
          if (x == null || y == null) return;
          const px = x * h, py = y * v;
          const text = o.format(price);
          // Towards the side with room for the text.
          const side = px + 24 * h + ctx.measureText(text).width > bitmapSize.width ? -1 : 1;
          ctx.globalAlpha = 0.6;
          ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px + side * 16 * h, py); ctx.stroke();
          ctx.globalAlpha = 1;
          ctx.textAlign = side > 0 ? 'left' : 'right';
          ctx.fillText(text, px + side * 20 * h, py);
        };
        mark(marks.high, bars[marks.high].high);
        if (marks.low !== marks.high) mark(marks.low, bars[marks.low].low);
      }
      ctx.restore();
    });
  }
}
