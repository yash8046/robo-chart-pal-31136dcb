// Syncs SMC analysis output onto a lightweight-charts candle series.
// Sweep markers are now tiered (A/B/C/D) and adaptive — labels shorten as
// confidence drops and stars/cluster badges decorate institutional-grade hits.

import { createSeriesMarkers, type IChartApi, type ISeriesApi, type SeriesMarker, type Time, type IPriceLine } from 'lightweight-charts';
import { RectanglePrimitive, type SmcBox } from './chartPrimitives/rectanglePrimitive';
import type { SmcResult, SmcAdvanced, SweepEvent } from './smcTypes';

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
  // Breaker blocks — same hue family as their NEW polarity but cooler/lower opacity
  breakerBullFill:   'rgba(56, 189, 248, 0.16)',
  breakerBullStroke: 'rgba(56, 189, 248, 0.7)',
  breakerBearFill:   'rgba(244, 114, 182, 0.16)',
  breakerBearStroke: 'rgba(244, 114, 182, 0.7)',
  mutedFill: 'rgba(120, 120, 120, 0.08)',
  mutedStroke: 'rgba(160, 160, 160, 0.4)',
  neutral: '#f59e0b',
  bull: '#22c55e',
  bullStrong: '#15803d',
  bear: '#ef4444',
  bearStrong: '#b91c1c',
  eq: 'rgba(245, 158, 11, 0.8)',
};

function sweepLabel(sw: SweepEvent, compact: boolean): string | undefined {
  const tier = sw.tier ?? 'C';
  if (tier === 'D') return undefined;
  const cluster = (sw.clusterCount ?? 1) > 1 ? ` ×${sw.clusterCount}` : '';
  if (compact) return tier === 'A' ? `LS★${cluster}` : `LS${cluster}`;
  const base = sw.kind === 'low' ? 'Bull Sweep' : 'Bear Sweep';
  if (tier === 'A') return `${base} ★${cluster}`;
  if (tier === 'B') return `${base}${cluster}`;
  return `LS${cluster}`; // C → minimal
}

function sweepColor(sw: SweepEvent): string {
  const strong = sw.tier === 'A';
  if (sw.kind === 'low') return strong ? COLORS.bullStrong : COLORS.bull;
  return strong ? COLORS.bearStrong : COLORS.bear;
}

function sweepShape(sw: SweepEvent): SeriesMarker<Time>['shape'] {
  // Tier A → arrow (most visible); B → arrow; C → circle (low-key dot)
  if (sw.tier === 'C') return 'circle';
  return sw.kind === 'low' ? 'arrowUp' : 'arrowDown';
}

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
  const labelsOn = advanced.showLabels && !advanced.compactMode;
  for (const z of result.fvg) {
    const bull = z.kind === 'bull';
    const mut = z.mitigated;
    const partial = !mut && z.filled === 'partial';
    // Dim partials proportionally; fully filled gaps already handled by fvgAutoHideFilled.
    const fill = mut ? COLORS.mutedFill : partial
      ? (bull ? 'rgba(34, 197, 94, 0.07)' : 'rgba(239, 68, 68, 0.07)')
      : (bull ? COLORS.bullFill : COLORS.bearFill);
    boxes.push({
      id: z.id,
      startTime: z.startTime, endTime: z.endTime,
      priceTop: z.priceTop, priceBottom: z.priceBottom,
      fill,
      stroke: mut ? COLORS.mutedStroke : (bull ? COLORS.bullStroke : COLORS.bearStroke),
      dashed: mut || partial,
      label: labelsOn ? (partial ? `FVG ${Math.round((z.fillPct ?? 0) * 100)}%` : 'FVG') : undefined,
    });
  }
  for (const z of result.ob) {
    const bull = z.kind === 'bull';
    const isBreaker = !!z.breaker;
    // Breakers stay active — use the breaker palette, never muted.
    const fill = isBreaker
      ? (bull ? COLORS.breakerBullFill : COLORS.breakerBearFill)
      : z.mitigated
        ? COLORS.mutedFill
        : (bull ? COLORS.obBullFill : COLORS.obBearFill);
    const stroke = isBreaker
      ? (bull ? COLORS.breakerBullStroke : COLORS.breakerBearStroke)
      : z.mitigated
        ? COLORS.mutedStroke
        : (bull ? COLORS.obBullStroke : COLORS.obBearStroke);
    boxes.push({
      id: z.id,
      startTime: z.startTime, endTime: z.endTime,
      priceTop: z.priceTop, priceBottom: z.priceBottom,
      fill,
      stroke,
      dashed: z.mitigated && !isBreaker,
      label: labelsOn ? (isBreaker ? 'Breaker' : 'OB') : undefined,
    });
  }
  store.primitive.setBoxes(boxes);

  // ─── Markers ───────────────────────────────────────────────────────────
  const markers: SeriesMarker<Time>[] = [];
  const labels = advanced.showLabels && !advanced.compactMode;
  const compactLabels = advanced.visualCompactLabels ?? advanced.compactMode;

  // BOS (cap already enforced upstream)
  for (const ev of result.bos) {
    markers.push({
      time: ev.time as Time,
      position: ev.kind === 'bull' ? 'belowBar' : 'aboveBar',
      color: ev.kind === 'bull' ? COLORS.bull : COLORS.bear,
      shape: ev.kind === 'bull' ? 'arrowUp' : 'arrowDown',
      text: labels ? 'BOS' : undefined,
    });
  }
  // CHoCH
  for (const ev of result.choch) {
    markers.push({
      time: ev.time as Time,
      position: ev.kind === 'bull' ? 'belowBar' : 'aboveBar',
      color: COLORS.neutral,
      shape: 'circle',
      text: labels ? 'CHoCH' : undefined,
    });
  }
  // Sweeps (already scored, clustered, and capped by pipeline)
  for (const sw of result.sweep) {
    if (sw.tier === 'D') continue;
    markers.push({
      time: sw.time as Time,
      position: sw.kind === 'high' ? 'aboveBar' : 'belowBar',
      color: sweepColor(sw),
      shape: sweepShape(sw),
      text: advanced.showLabels ? sweepLabel(sw, compactLabels) : undefined,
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
        lineStyle: 2,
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
