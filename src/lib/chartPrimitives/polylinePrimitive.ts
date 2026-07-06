// Series primitive that draws pattern outlines (line segments), a label at the
// last anchor, plus optional neckline / target / invalidation guides. Anchored
// to (time, price) so geometry follows pan/zoom.
//
// Segment kinds:
//   'outline'      — solid, primary color
//   'neckline'     — dashed, primary color
//   'target'       — dotted, muted
//   'invalidation' — dotted, warning
//
// Never uses raw color literals for domain semantics — colors are read from
// the caller (theme-aware). Falls back to safe defaults if omitted.

import type {
  ISeriesApi, ISeriesPrimitive, IChartApi, Time,
  IPrimitivePaneView, IPrimitivePaneRenderer, SeriesAttachedParameter,
} from 'lightweight-charts';

export interface CpSegmentInput {
  a: { time: number; price: number };
  b: { time: number; price: number };
  kind: 'outline' | 'neckline' | 'target' | 'invalidation';
}

export interface CpDrawing {
  id: string;
  segments: CpSegmentInput[];
  label?: string;
  labelAt?: { time: number; price: number };
  color: string;           // primary stroke color (bullish/bearish tint)
  mutedColor?: string;     // fallback for target/invalidation lines
  labelBg?: string;
  labelFg?: string;
}

class Renderer implements IPrimitivePaneRenderer {
  constructor(private readonly src: PolylinePrimitive) {}
  draw(target: any) {
    target.useBitmapCoordinateSpace((scope: any) => {
      const ctx: CanvasRenderingContext2D = scope.context;
      const chart = this.src.chart, series = this.src.series;
      if (!chart || !series) return;
      const ts = chart.timeScale();
      const hx = scope.horizontalPixelRatio, vy = scope.verticalPixelRatio;

      for (const d of this.src.drawings) {
        for (const s of d.segments) {
          const x1 = ts.timeToCoordinate(s.a.time as Time);
          const x2 = ts.timeToCoordinate(s.b.time as Time);
          const y1 = series.priceToCoordinate(s.a.price);
          const y2 = series.priceToCoordinate(s.b.price);
          if (x1 == null || x2 == null || y1 == null || y2 == null) continue;

          ctx.beginPath();
          ctx.moveTo(x1 * hx, y1 * vy);
          ctx.lineTo(x2 * hx, y2 * vy);
          if (s.kind === 'outline') {
            ctx.strokeStyle = d.color; ctx.lineWidth = 1.5 * vy; ctx.setLineDash([]);
          } else if (s.kind === 'neckline') {
            ctx.strokeStyle = d.color; ctx.lineWidth = 1 * vy; ctx.setLineDash([6 * hx, 4 * hx]);
          } else if (s.kind === 'target') {
            ctx.strokeStyle = d.mutedColor ?? d.color; ctx.lineWidth = 1 * vy; ctx.setLineDash([2 * hx, 4 * hx]);
          } else {
            ctx.strokeStyle = d.mutedColor ?? d.color; ctx.lineWidth = 1 * vy; ctx.setLineDash([2 * hx, 4 * hx]);
          }
          ctx.stroke();
          ctx.setLineDash([]);
        }

        if (d.label && d.labelAt) {
          const lx = ts.timeToCoordinate(d.labelAt.time as Time);
          const ly = series.priceToCoordinate(d.labelAt.price);
          if (lx == null || ly == null) continue;
          const px = 10;
          ctx.font = `600 ${px * vy}px Inter, system-ui, sans-serif`;
          const metrics = ctx.measureText(d.label);
          const padX = 6 * hx, padY = 3 * vy;
          const w = metrics.width + padX * 2;
          const h = px * vy + padY * 2;
          const bx = lx * hx + 4 * hx;
          const by = ly * vy - h - 4 * vy;
          ctx.fillStyle = d.labelBg ?? 'rgba(0,0,0,0.72)';
          ctx.fillRect(bx, by, w, h);
          ctx.strokeStyle = d.color; ctx.lineWidth = 1 * vy;
          ctx.strokeRect(bx, by, w, h);
          ctx.fillStyle = d.labelFg ?? '#fff';
          ctx.textBaseline = 'top';
          ctx.fillText(d.label, bx + padX, by + padY);
        }
      }
    });
  }
}

class PaneView implements IPrimitivePaneView {
  constructor(private readonly src: PolylinePrimitive) {}
  zOrder() { return 'top' as const; }
  renderer() { return new Renderer(this.src); }
}

export class PolylinePrimitive implements ISeriesPrimitive<Time> {
  drawings: CpDrawing[] = [];
  chart: IChartApi | null = null;
  series: ISeriesApi<any> | null = null;
  private _requestUpdate: (() => void) | null = null;
  private _paneViews: PaneView[];

  constructor() { this._paneViews = [new PaneView(this)]; }
  attached({ chart, series, requestUpdate }: SeriesAttachedParameter<Time>) {
    this.chart = chart; this.series = series; this._requestUpdate = requestUpdate;
  }
  detached() { this.chart = null; this.series = null; this._requestUpdate = null; }
  updateAllViews() {}
  paneViews() { return this._paneViews; }
  setDrawings(d: CpDrawing[]) { this.drawings = d; this._requestUpdate?.(); }
}
