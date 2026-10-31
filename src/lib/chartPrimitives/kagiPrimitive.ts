import type { IChartApi, ISeriesApi, ISeriesPrimitive, IPrimitivePaneView, IPrimitivePaneRenderer, SeriesAttachedParameter, Time } from 'lightweight-charts';

export interface KagiSegment {
  from: { time: Time; price: number };
  to: { time: Time; price: number };
  yang: boolean;
}

/** Exact orthogonal geometry: repeated price vertices at one source timestamp
 * cannot be represented by native setData (which requires unique times). */
export class KagiPrimitive implements ISeriesPrimitive<Time> {
  private chart: IChartApi | null = null;
  private series: ISeriesApi<any> | null = null;
  private requestUpdate?: () => void;
  private segments: KagiSegment[] = [];
  private gain = '';
  private loss = '';
  private readonly view: IPrimitivePaneView = {
    zOrder: () => 'normal',
    renderer: (): IPrimitivePaneRenderer => ({
      draw: (target) => target.useBitmapCoordinateSpace(scope => {
        if (!this.chart || !this.series) return;
        const ctx = scope.context;
        for (const segment of this.segments) {
          const x1 = this.chart.timeScale().timeToCoordinate(segment.from.time);
          const x2 = this.chart.timeScale().timeToCoordinate(segment.to.time);
          const y1 = this.series.priceToCoordinate(segment.from.price);
          const y2 = this.series.priceToCoordinate(segment.to.price);
          if (x1 == null || x2 == null || y1 == null || y2 == null) continue;
          ctx.beginPath();
          ctx.strokeStyle = segment.yang ? this.gain : this.loss;
          ctx.lineWidth = (segment.yang ? 3 : 1) * scope.verticalPixelRatio;
          ctx.lineCap = 'butt';
          ctx.moveTo(x1 * scope.horizontalPixelRatio, y1 * scope.verticalPixelRatio);
          ctx.lineTo(x2 * scope.horizontalPixelRatio, y2 * scope.verticalPixelRatio);
          ctx.stroke();
        }
      }),
    }),
  };
  attached({ chart, series, requestUpdate }: SeriesAttachedParameter<Time>) {
    this.chart = chart; this.series = series; this.requestUpdate = requestUpdate;
  }
  detached() { this.chart = null; this.series = null; this.requestUpdate = undefined; }
  updateAllViews() {}
  paneViews() { return [this.view]; }
  setData(segments: KagiSegment[], gain: string, loss: string) {
    this.segments = segments; this.gain = gain; this.loss = loss;
    this.requestUpdate?.();
  }
}