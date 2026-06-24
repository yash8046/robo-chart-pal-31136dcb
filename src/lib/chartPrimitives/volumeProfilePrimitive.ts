// Volume Profile primitive — horizontal volume histogram drawn on a bitmap
// canvas inside the main price pane, anchored to (time, price) coordinates
// so it tracks pan/zoom correctly. Mirrors rectanglePrimitive.ts patterns.
//
// Renders:
//   • per-bin horizontal bar (right/left/symmetric)
//   • POC dashed horizontal line
//   • VAH / VAL dotted lines
//   • optional HVN / LVN markers
//
// Bars span a fixed pixel width (widthPct of chart width, clamped 80–240) so
// they remain readable regardless of zoom — only their vertical position is
// price-anchored.

import type {
  ISeriesApi, ISeriesPrimitive, IChartApi, Time,
  IPrimitivePaneView, IPrimitivePaneRenderer, SeriesAttachedParameter,
} from 'lightweight-charts';
import type { VolumeProfileResult } from '../volumeProfile';

export type VpSide = 'right' | 'left' | 'symmetric';

export interface VolumeProfilePrimitiveOptions {
  side: VpSide;
  widthPct: number;          // 8..50, % of chart width
  showPoc: boolean;
  showVa: boolean;
  showHvnLvn: boolean;
  // CSS colors — resolved by caller from theme tokens.
  binColor: string;          // in-VA bin fill
  binOutColor: string;       // outside-VA bin fill
  pocColor: string;
  vaLineColor: string;
  hvnColor: string;
  lvnColor: string;
}

export const DEFAULT_VP_PRIMITIVE_OPTIONS: VolumeProfilePrimitiveOptions = {
  side: 'right',
  widthPct: 28,
  showPoc: true,
  showVa: true,
  showHvnLvn: false,
  binColor: 'rgba(120, 160, 255, 0.85)',
  binOutColor: 'rgba(120, 160, 255, 0.32)',
  pocColor: 'hsl(38 92% 58%)',
  vaLineColor: 'rgba(180, 180, 200, 0.55)',
  hvnColor: 'hsl(142 65% 50%)',
  lvnColor: 'hsl(0 75% 62%)',
};

class VolumeProfileRenderer implements IPrimitivePaneRenderer {
  constructor(private readonly src: VolumeProfilePrimitive) {}

  draw(target: any) {
    target.useBitmapCoordinateSpace((scope: any) => {
      const ctx: CanvasRenderingContext2D = scope.context;
      const chart = this.src.chart;
      const series = this.src.series;
      const result = this.src.result;
      const opts = this.src.options;
      if (!chart || !series || !result || result.bins.length === 0) return;

      const hx = scope.horizontalPixelRatio;
      const vy = scope.verticalPixelRatio;
      const canvasW = scope.bitmapSize.width;
      const canvasH = scope.bitmapSize.height;

      // Determine the maximum bin volume for normalization.
      let maxVol = 0;
      for (const b of result.bins) if (b.volume > maxVol) maxVol = b.volume;
      if (maxVol <= 0) return;

      // Profile width in CSS pixels → bitmap pixels.
      const cssWidth = canvasW / hx;
      const profileWidthCss = Math.min(
        240,
        Math.max(80, (opts.widthPct / 100) * cssWidth),
      );
      const profileWidthPx = profileWidthCss * hx;

      // Origin: where the bars start growing from.
      let originX: number;
      if (opts.side === 'right') originX = canvasW;
      else if (opts.side === 'left') originX = 0;
      else originX = canvasW / 2;

      // Sign for bar growth direction.
      const dir = opts.side === 'left' ? 1 : -1;

      ctx.save();

      // ─── Bars ─────────────────────────────────────────────────────────
      for (const b of result.bins) {
        const yTopRaw = series.priceToCoordinate(b.priceHigh);
        const yBotRaw = series.priceToCoordinate(b.priceLow);
        if (yTopRaw == null || yBotRaw == null) continue;
        const yTop = Math.min(yTopRaw, yBotRaw) * vy;
        const yBot = Math.max(yTopRaw, yBotRaw) * vy;
        const h = Math.max(1, yBot - yTop);
        // Cull off-screen.
        if (yBot < 0 || yTop > canvasH) continue;

        const barLen = (b.volume / maxVol) * profileWidthPx;
        if (barLen < 0.5) continue;

        if (opts.side === 'symmetric') {
          const half = barLen / 2;
          ctx.fillStyle = b.inValueArea ? opts.binColor : opts.binOutColor;
          ctx.fillRect(originX - half, yTop, half * 2, h);
        } else {
          const x = dir > 0 ? originX : originX - barLen;
          ctx.fillStyle = b.inValueArea ? opts.binColor : opts.binOutColor;
          ctx.fillRect(x, yTop, barLen, h);
        }

        if (opts.showHvnLvn && (b.isHvn || b.isLvn)) {
          ctx.fillStyle = b.isHvn ? opts.hvnColor : opts.lvnColor;
          const dotSize = 3 * vy;
          const dotX = opts.side === 'right'
            ? originX - barLen - dotSize - 2 * hx
            : opts.side === 'left'
              ? originX + barLen + 2 * hx
              : originX + barLen / 2 + 2 * hx;
          ctx.fillRect(dotX, yTop + h / 2 - dotSize / 2, dotSize, dotSize);
        }
      }

      // ─── POC line ─────────────────────────────────────────────────────
      if (opts.showPoc && Number.isFinite(result.poc)) {
        const yRaw = series.priceToCoordinate(result.poc);
        if (yRaw != null) {
          const y = yRaw * vy;
          ctx.strokeStyle = opts.pocColor;
          ctx.lineWidth = Math.max(1, 1.25 * vy);
          ctx.setLineDash([6 * hx, 4 * hx]);
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.lineTo(canvasW, y);
          ctx.stroke();
          ctx.setLineDash([]);
        }
      }

      // ─── VAH / VAL lines ──────────────────────────────────────────────
      if (opts.showVa) {
        ctx.strokeStyle = opts.vaLineColor;
        ctx.lineWidth = Math.max(1, vy);
        ctx.setLineDash([2 * hx, 4 * hx]);
        for (const price of [result.vah, result.val]) {
          if (!Number.isFinite(price)) continue;
          const yRaw = series.priceToCoordinate(price);
          if (yRaw == null) continue;
          const y = yRaw * vy;
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.lineTo(canvasW, y);
          ctx.stroke();
        }
        ctx.setLineDash([]);
      }

      ctx.restore();
    });
  }
}

class VolumeProfilePaneView implements IPrimitivePaneView {
  constructor(private readonly src: VolumeProfilePrimitive) {}
  zOrder() { return 'top' as const; }
  renderer() { return new VolumeProfileRenderer(this.src); }
}

export class VolumeProfilePrimitive implements ISeriesPrimitive<Time> {
  result: VolumeProfileResult | null = null;
  options: VolumeProfilePrimitiveOptions;
  chart: IChartApi | null = null;
  series: ISeriesApi<any> | null = null;
  private _requestUpdate: (() => void) | null = null;
  private _paneViews: VolumeProfilePaneView[];

  constructor(options: Partial<VolumeProfilePrimitiveOptions> = {}) {
    this.options = { ...DEFAULT_VP_PRIMITIVE_OPTIONS, ...options };
    this._paneViews = [new VolumeProfilePaneView(this)];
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

  setResult(result: VolumeProfileResult | null) {
    this.result = result;
    this._requestUpdate?.();
  }

  setOptions(patch: Partial<VolumeProfilePrimitiveOptions>) {
    this.options = { ...this.options, ...patch };
    this._requestUpdate?.();
  }
}
