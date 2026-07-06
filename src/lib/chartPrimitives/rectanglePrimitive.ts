// Minimal series primitive for lightweight-charts v5 — draws filled rectangles
// anchored to (time, price) coordinates so zones move correctly on pan/zoom.

import type {
  ISeriesApi, ISeriesPrimitive, IChartApi, Time,
  IPrimitivePaneView, IPrimitivePaneRenderer, SeriesAttachedParameter,
} from 'lightweight-charts';

export interface SmcBox {
  id: string;
  startTime: number;
  endTime: number;
  priceTop: number;
  priceBottom: number;
  fill: string;
  stroke: string;
  dashed?: boolean;
  label?: string;
  /** Optional per-box visual overrides. */
  strokeWidth?: number;      // px (pre-DPR). Default 1.
  labelSizePx?: number;      // font size (pre-DPR). Default 10.
  labelAlpha?: number;       // 0..1. Default 1 (uses stroke color as-is).
}

class RectangleRenderer implements IPrimitivePaneRenderer {
  constructor(private readonly src: RectanglePrimitive) {}
  draw(target: any) {
    target.useBitmapCoordinateSpace((scope: any) => {
      const ctx: CanvasRenderingContext2D = scope.context;
      const chart = this.src.chart;
      const series = this.src.series;
      if (!chart || !series) return;
      const ts = chart.timeScale();
      const hx = scope.horizontalPixelRatio;
      const vy = scope.verticalPixelRatio;

      for (const b of this.src.boxes) {
        const x1raw = ts.timeToCoordinate(b.startTime as Time);
        const x2raw = ts.timeToCoordinate(b.endTime as Time);
        const y1raw = series.priceToCoordinate(b.priceTop);
        const y2raw = series.priceToCoordinate(b.priceBottom);
        if (x1raw == null || x2raw == null || y1raw == null || y2raw == null) continue;
        const x1 = Math.min(x1raw, x2raw) * hx;
        const x2 = Math.max(x1raw, x2raw) * hx;
        const y1 = Math.min(y1raw, y2raw) * vy;
        const y2 = Math.max(y1raw, y2raw) * vy;
        const w = Math.max(1, x2 - x1);
        const h = Math.max(1, y2 - y1);

        ctx.fillStyle = b.fill;
        ctx.fillRect(x1, y1, w, h);
        ctx.lineWidth = Math.max(1, (b.strokeWidth ?? 1) * vy);
        ctx.strokeStyle = b.stroke;
        if (b.dashed) ctx.setLineDash([4 * hx, 3 * hx]);
        ctx.strokeRect(x1, y1, w, h);
        ctx.setLineDash([]);

        if (b.label) {
          const alpha = Math.max(0, Math.min(1, b.labelAlpha ?? 1));
          const prev = ctx.globalAlpha;
          ctx.globalAlpha = prev * alpha;
          ctx.fillStyle = b.stroke;
          const px = b.labelSizePx ?? 10;
          ctx.font = `${px * vy}px Inter, system-ui, sans-serif`;
          ctx.textBaseline = 'top';
          ctx.fillText(b.label, x1 + 4 * hx, y1 + 2 * vy);
          ctx.globalAlpha = prev;
        }
      }
    });
  }
}

class RectanglePaneView implements IPrimitivePaneView {
  constructor(private readonly src: RectanglePrimitive) {}
  zOrder() { return 'normal' as const; }
  renderer() { return new RectangleRenderer(this.src); }
}

export class RectanglePrimitive implements ISeriesPrimitive<Time> {
  boxes: SmcBox[] = [];
  chart: IChartApi | null = null;
  series: ISeriesApi<any> | null = null;
  private _requestUpdate: (() => void) | null = null;
  private _paneViews: RectanglePaneView[];

  constructor() {
    this._paneViews = [new RectanglePaneView(this)];
  }

  attached({ chart, series, requestUpdate }: SeriesAttachedParameter<Time>) {
    this.chart = chart;
    this.series = series;
    this._requestUpdate = requestUpdate;
  }
  detached() {
    this.chart = null;
    this.series = null;
    this._requestUpdate = null;
  }
  updateAllViews() {}
  paneViews() { return this._paneViews; }

  setBoxes(boxes: SmcBox[]) {
    this.boxes = boxes;
    this._requestUpdate?.();
  }
}
