import type { ISeriesPrimitive, IPrimitivePaneView, SeriesAttachedParameter, Time } from 'lightweight-charts';
import { textSize, type Px, type Shape } from '@/lib/drawings/shapes';

/** What is painted: the drawings, and for the chosen one the points that can be dragged. */
export interface DrawnLayer { shapes: Shape[]; alpha?: number; handles?: Px[]; color?: string }

/**
 * The layer of the user's drawings. The chart paints it together with the candles, so a drawing moves with
 * them while scrolling, zooming and scaling, lies above them on every chart, and costs nothing while the
 * chart rests. A separate canvas on top was always a step behind, and on two charts it lay underneath.
 */
export class DrawingsPrimitive implements ISeriesPrimitive<Time> {
  private update: (() => void) | null = null;
  private readonly views: IPrimitivePaneView[];

  constructor(private readonly paint: (size: { width: number; height: number }) => DrawnLayer[]) {
    this.views = [{
      zOrder: () => 'top',
      renderer: () => ({
        draw: target => target.useMediaCoordinateSpace(({ context, mediaSize }) => {
          for (const layer of this.paint(mediaSize)) paintLayer(context, layer);
        }),
      }),
    }];
  }
  attached({ requestUpdate }: SeriesAttachedParameter<Time>) { this.update = requestUpdate; }
  detached() { this.update = null; }
  paneViews() { return this.views; }
  updateAllViews() { /* positions are worked out while painting */ }
  redraw() { this.update?.(); }
}

function paintLayer(ctx: CanvasRenderingContext2D, { shapes, alpha = 1, handles, color = '#3b82f6' }: DrawnLayer) {
  ctx.save();
  for (const s of shapes) {
    ctx.globalAlpha = alpha;
    ctx.setLineDash([]);
    ctx.lineCap = ctx.lineJoin = 'round';
    if (s.k === 'text') {
      const r = textSize(s, (line, size) => { ctx.font = `600 ${size}px Inter, system-ui, sans-serif`; return ctx.measureText(line).width; });
      if (s.box) {
        ctx.beginPath();
        ctx.roundRect(r.x, r.y, r.w, r.h, s.round ? r.h / 2 : 4);
        ctx.fillStyle = s.box.bg; ctx.fill();
        if (s.box.border) { ctx.strokeStyle = s.box.border; ctx.lineWidth = 1; ctx.stroke(); }
      }
      ctx.font = `600 ${r.size}px Inter, system-ui, sans-serif`;
      ctx.fillStyle = s.color; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
      s.lines.forEach((line, i) => ctx.fillText(line, r.x + r.pad, r.y + r.pad / 2 + (i + 0.5) * (r.size + 3)));
      continue;
    }
    ctx.beginPath();
    if (s.k === 'ellipse') ctx.ellipse(s.c.x, s.c.y, Math.max(0, s.rx), Math.max(0, s.ry), 0, s.from ?? 0, s.to ?? Math.PI * 2);
    else {
      s.pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      if (s.closed) ctx.closePath();
    }
    if (s.fill) { ctx.globalAlpha = alpha * s.fill.alpha; ctx.fillStyle = s.fill.color; ctx.fill(); }
    if (s.width) {
      ctx.globalAlpha = alpha * (s.k === 'line' ? s.alpha ?? 1 : 1);
      ctx.strokeStyle = s.color; ctx.lineWidth = s.width;
      if (s.k === 'line' && s.dash) ctx.setLineDash(s.dash);
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;
  ctx.setLineDash([]);
  for (const p of handles ?? []) {
    ctx.beginPath(); ctx.arc(p.x, p.y, 6, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff'; ctx.fill();
    ctx.strokeStyle = color; ctx.lineWidth = 2.5; ctx.stroke();
  }
  ctx.restore();
}
