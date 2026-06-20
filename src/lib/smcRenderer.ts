// Syncs SMC analysis output onto a lightweight-charts candle series:
// - filled zones (FVG, OB) via RectanglePrimitive
// - markers (BOS, CHoCH, Sweep) via createSeriesMarkers
// - equal highs/lows via createPriceLine (auto-managed)

import { createSeriesMarkers, type IChartApi, type ISeriesApi, type SeriesMarker, type Time, type IPriceLine } from 'lightweight-charts';
import { RectanglePrimitive, type SmcBox } from './chartPrimitives/rectanglePrimitive';
import type { SmcResult, SmcAdvanced } from './smcTypes';

export interface SmcRenderStore {
  primitive: RectanglePrimitive | null;
  markers: ReturnType<typeof createSeriesMarkers> | null;
  priceLines: Map<string, IPriceLine>;
}

export function createSmcStore(): SmcRenderStore {
  return { primitive: null, markers: null, priceLines: new Map() };
}

const COLORS = {
  bullFill:   'rgba(34, 197, 94, 0.14)',
  bullStroke: 'rgba(34, 197, 94, 0.55)',
  bearFill:   'rgba(239, 68, 68, 0.14)',
  bearStroke: 'rgba(239, 68, 68, 0.55)',
  obBullFill: 'rgba(34, 197, 94, 0.18)',
  obBullStroke: 'rgba(34, 197, 94, 0.65)',
  obBearFill: 'rgba(239, 68, 68, 0.18)',
  obBearStroke: 'rgba(239, 68, 68, 0.65)',
  mutedFill: 'rgba(120, 120, 120, 0.08)',
  mutedStroke: 'rgba(160, 160, 160, 0.4)',
  neutral: '#f59e0b',
  bull: '#22c55e',
  bear: '#ef4444',
  eq: 'rgba(245, 158, 11, 0.8)',
};

export function syncSmc(
  chart: IChartApi,
  series: ISeriesApi<any>,
  result: SmcResult,
  advanced: SmcAdvanced,
  store: SmcRenderStore,
) {
  // ─── Zones (FVG + OB) ──────────────────────────────────────────────────
  if (!store.primitive) {
    store.primitive = new RectanglePrimitive();
    try { (series as any).attachPrimitive?.(store.primitive); } catch {}
  }

  const boxes: SmcBox[] = [];

  for (const z of result.fvg) {
    const bull = z.kind === 'bull';
    const mut = z.mitigated;
    boxes.push({
      id: z.id,
      startTime: z.startTime,
      endTime: z.endTime,
      priceTop: z.priceTop,
      priceBottom: z.priceBottom,
      fill: mut ? COLORS.mutedFill : (bull ? COLORS.bullFill : COLORS.bearFill),
      stroke: mut ? COLORS.mutedStroke : (bull ? COLORS.bullStroke : COLORS.bearStroke),
      dashed: mut,
      label: advanced.showLabels && !advanced.compactMode ? 'FVG' : undefined,
    });
  }
  for (const z of result.ob) {
    const bull = z.kind === 'bull';
    const mut = z.mitigated;
    boxes.push({
      id: z.id,
      startTime: z.startTime,
      endTime: z.endTime,
      priceTop: z.priceTop,
      priceBottom: z.priceBottom,
      fill: mut ? COLORS.mutedFill : (bull ? COLORS.obBullFill : COLORS.obBearFill),
      stroke: mut ? COLORS.mutedStroke : (bull ? COLORS.obBullStroke : COLORS.obBearStroke),
      dashed: mut,
      label: advanced.showLabels && !advanced.compactMode ? 'OB' : undefined,
    });
  }
  store.primitive.setBoxes(boxes);

  // ─── Markers (BOS, CHoCH, Sweep) ───────────────────────────────────────
  const markers: SeriesMarker<Time>[] = [];
  const labels = advanced.showLabels && !advanced.compactMode;

  for (const ev of result.bos) {
    markers.push({
      time: ev.time as Time,
      position: ev.kind === 'bull' ? 'belowBar' : 'aboveBar',
      color: ev.kind === 'bull' ? COLORS.bull : COLORS.bear,
      shape: ev.kind === 'bull' ? 'arrowUp' : 'arrowDown',
      text: labels ? 'BOS' : undefined,
    });
  }
  for (const ev of result.choch) {
    markers.push({
      time: ev.time as Time,
      position: ev.kind === 'bull' ? 'belowBar' : 'aboveBar',
      color: COLORS.neutral,
      shape: 'circle',
      text: labels ? 'CHoCH' : undefined,
    });
  }
  for (const ev of result.sweep) {
    markers.push({
      time: ev.time as Time,
      position: ev.kind === 'high' ? 'aboveBar' : 'belowBar',
      color: ev.kind === 'high' ? COLORS.bear : COLORS.bull,
      shape: ev.kind === 'high' ? 'arrowDown' : 'arrowUp',
      text: labels ? 'Sweep' : undefined,
    });
  }
  markers.sort((a, b) => (a.time as number) - (b.time as number));

  if (store.markers) {
    try { store.markers.setMarkers(markers); } catch {
      try { store.markers.detach(); } catch {}
      store.markers = markers.length ? createSeriesMarkers(series, markers) : null;
    }
  } else if (markers.length) {
    try { store.markers = createSeriesMarkers(series, markers); } catch {}
  }

  // ─── Equal H/L (price lines) ───────────────────────────────────────────
  const wantedIds = new Set(result.equal.map(e => e.id));
  for (const eq of result.equal) {
    if (store.priceLines.has(eq.id)) continue;
    try {
      const line = series.createPriceLine({
        price: eq.price,
        color: COLORS.eq,
        lineWidth: 1,
        lineStyle: 2, // dashed
        axisLabelVisible: false,
        title: eq.kind === 'eqh' ? 'EQH' : 'EQL',
      });
      store.priceLines.set(eq.id, line);
    } catch {}
  }
  for (const [id, line] of Array.from(store.priceLines.entries())) {
    if (!wantedIds.has(id)) {
      try { series.removePriceLine(line); } catch {}
      store.priceLines.delete(id);
    }
  }
}

export function clearSmc(series: ISeriesApi<any> | null, store: SmcRenderStore) {
  if (store.primitive) {
    try { (series as any)?.detachPrimitive?.(store.primitive); } catch {}
    store.primitive = null;
  }
  if (store.markers) {
    try { store.markers.detach(); } catch {}
    store.markers = null;
  }
  if (series) {
    for (const line of store.priceLines.values()) {
      try { series.removePriceLine(line); } catch {}
    }
  }
  store.priceLines.clear();
}
