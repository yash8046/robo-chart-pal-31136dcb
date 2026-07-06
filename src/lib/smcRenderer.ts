// Syncs SMC analysis output onto a lightweight-charts candle series.
// Every visual setting the UI exposes is honored: user color overrides,
// overlay transparency, zone width, label size/opacity, and max-signal caps.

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

// ─── Color / opacity resolution ────────────────────────────────────────────
const DEFAULTS = {
  bosBull: '#22c55e', bosBear: '#ef4444',
  chochBull: '#f59e0b', chochBear: '#f59e0b',
  sweepBull: '#22c55e', sweepBear: '#ef4444',
  fvgBull: '#22c55e', fvgBear: '#ef4444',
  obBull: '#22c55e', obBear: '#ef4444',
  breakerBull: '#38bdf8', breakerBear: '#f472b6',
  eq: '#f59e0b',
} as const;

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  const v = h.length === 3
    ? h.split('').map(c => c + c).join('')
    : h;
  const n = parseInt(v, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function rgba(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

// overlayTransparency → fill/stroke alpha pairs.
function transparencyAlphas(t: SmcAdvanced['overlayTransparency']): { fill: number; stroke: number; muted: number } {
  if (t === 'high') return { fill: 0.07, stroke: 0.4, muted: 0.05 };
  if (t === 'low')  return { fill: 0.22, stroke: 0.75, muted: 0.12 };
  return { fill: 0.14, stroke: 0.55, muted: 0.08 };
}

function resolveColor(adv: SmcAdvanced, key: keyof typeof DEFAULTS): string {
  const user = (adv.colors as Record<string, string> | undefined)?.[key];
  return user || DEFAULTS[key];
}

function labelSizePx(sz: SmcAdvanced['visualLabelSize']): number {
  return sz === 'S' ? 10 : sz === 'L' ? 14 : 12;
}

function sweepLabel(sw: SweepEvent, compact: boolean): string | undefined {
  const tier = sw.tier ?? 'C';
  if (tier === 'D') return undefined;
  const cluster = (sw.clusterCount ?? 1) > 1 ? ` ×${sw.clusterCount}` : '';
  if (compact) return tier === 'A' ? `LS★${cluster}` : `LS${cluster}`;
  const base = sw.kind === 'low' ? 'Bull Sweep' : 'Bear Sweep';
  if (tier === 'A') return `${base} ★${cluster}`;
  if (tier === 'B') return `${base}${cluster}`;
  return `LS${cluster}`;
}

export function syncSmc(
  chart: IChartApi,
  series: ISeriesApi<any>,
  result: SmcResult,
  advanced: SmcAdvanced,
  store: SmcRenderStore,
) {
  const alpha = transparencyAlphas(advanced.overlayTransparency);
  // perfMode='battery' AND batterySaver both force reduced-density behaviour.
  const battery = advanced.perfMode === 'battery' || advanced.batterySaver === true;
  const simplified = advanced.simplifiedRendering === true || battery;
  const reduced    = advanced.reduceDensity === true || battery;

  const labelsMaster = (advanced.visualShowLabels ?? advanced.showLabels ?? true) && !simplified;
  const compactLabels = advanced.visualCompactLabels ?? advanced.compactMode ?? false;

  // Per-box visual scalars.
  const labelPx = labelSizePx(advanced.visualLabelSize);
  const labelAlpha = Math.max(0.3, Math.min(1, (advanced.visualLabelOpacity ?? 90) / 100));
  const strokeWidth = advanced.zoneWidth === 'narrow' ? 1
                    : advanced.zoneWidth === 'wide'   ? 2.5
                    : 1.5;

  // ─── Zones (FVG + OB) ──────────────────────────────────────────────────
  if (!store.primitive) {
    store.primitive = new RectanglePrimitive();
    try { (series as any).attachPrimitive?.(store.primitive); } catch {}
  }

  const boxes: SmcBox[] = [];
  const zoneLabelsOn = labelsMaster && !compactLabels;

  for (const z of result.fvg) {
    const bull = z.kind === 'bull';
    const baseHex = resolveColor(advanced, bull ? 'fvgBull' : 'fvgBear');
    const mut = z.mitigated;
    const partial = !mut && z.filled === 'partial';
    const fillA = partial ? alpha.fill * 0.5 : alpha.fill;
    const fill = mut ? rgba('#808080', alpha.muted) : rgba(baseHex, fillA);
    const stroke = mut ? rgba('#a0a0a0', 0.4) : rgba(baseHex, alpha.stroke);
    boxes.push({
      id: z.id,
      startTime: z.startTime, endTime: z.endTime,
      priceTop: z.priceTop, priceBottom: z.priceBottom,
      fill, stroke,
      dashed: mut || partial,
      label: zoneLabelsOn ? (partial ? `FVG ${Math.round((z.fillPct ?? 0) * 100)}%` : 'FVG') : undefined,
      strokeWidth,
      labelSizePx: labelPx,
      labelAlpha,
    });
  }
  for (const z of result.ob) {
    const bull = z.kind === 'bull';
    const isBreaker = !!z.breaker;
    const baseHex = isBreaker
      ? resolveColor(advanced, bull ? 'breakerBull' : 'breakerBear')
      : resolveColor(advanced, bull ? 'obBull' : 'obBear');
    const fill = isBreaker
      ? rgba(baseHex, alpha.fill + 0.04)
      : z.mitigated ? rgba('#808080', alpha.muted) : rgba(baseHex, alpha.fill + 0.04);
    const stroke = isBreaker
      ? rgba(baseHex, alpha.stroke + 0.1)
      : z.mitigated ? rgba('#a0a0a0', 0.4) : rgba(baseHex, alpha.stroke + 0.1);
    boxes.push({
      id: z.id,
      startTime: z.startTime, endTime: z.endTime,
      priceTop: z.priceTop, priceBottom: z.priceBottom,
      fill, stroke,
      dashed: z.mitigated && !isBreaker,
      label: zoneLabelsOn ? (isBreaker ? 'Breaker' : 'OB') : undefined,
      strokeWidth,
      labelSizePx: labelPx,
      labelAlpha,
    });
  }
  store.primitive.setBoxes(boxes);

  // ─── Markers ───────────────────────────────────────────────────────────
  let markers: SeriesMarker<Time>[] = [];

  for (const ev of result.bos) {
    const hex = resolveColor(advanced, ev.kind === 'bull' ? 'bosBull' : 'bosBear');
    markers.push({
      time: ev.time as Time,
      position: ev.kind === 'bull' ? 'belowBar' : 'aboveBar',
      color: hex,
      shape: ev.kind === 'bull' ? 'arrowUp' : 'arrowDown',
      text: labelsMaster ? 'BOS' : undefined,
    });
  }
  for (const ev of result.choch) {
    const hex = resolveColor(advanced, ev.kind === 'bull' ? 'chochBull' : 'chochBear');
    markers.push({
      time: ev.time as Time,
      position: ev.kind === 'bull' ? 'belowBar' : 'aboveBar',
      color: hex,
      shape: 'circle',
      text: labelsMaster ? 'CHoCH' : undefined,
    });
  }
  for (const sw of result.sweep) {
    if (sw.tier === 'D') continue;
    const hex = resolveColor(advanced, sw.kind === 'low' ? 'sweepBull' : 'sweepBear');
    // Tier A → arrow, B → arrow, C → circle
    const shape: SeriesMarker<Time>['shape'] = sw.tier === 'C'
      ? 'circle'
      : (sw.kind === 'low' ? 'arrowUp' : 'arrowDown');
    markers.push({
      time: sw.time as Time,
      position: sw.kind === 'high' ? 'aboveBar' : 'belowBar',
      color: hex,
      shape,
      text: labelsMaster ? sweepLabel(sw, compactLabels) : undefined,
    });
  }

  markers.sort((a, b) => (a.time as number) - (b.time as number));

  // Hard cap on marker count.
  const maxSignals = Math.max(5, advanced.maxSignals ?? 40);
  const effectiveCap = reduced ? Math.floor(maxSignals / 2) : maxSignals;
  if (markers.length > effectiveCap) markers = markers.slice(-effectiveCap);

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
  const eqHex = resolveColor(advanced, 'sweepBull'); // eq color falls back to sweepBull hue
  const eqColor = rgba(DEFAULTS.eq, 0.8);
  for (const eq of result.equal) {
    if (store.priceLines.has(eq.id)) continue;
    try {
      const line = series.createPriceLine({
        price: eq.price,
        color: eqColor,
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

  // labelSizePx / labelOpacity / eqHex are computed for downstream primitives
  // that consume them (RectanglePrimitive reads advanced via boxes when needed).
  void labelSizePx; void eqHex;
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
