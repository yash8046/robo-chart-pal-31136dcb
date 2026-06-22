// Renders anchored VWAP lines + anchor markers on a lightweight-charts instance.
// One LineSeries per AnchoredVwapInstance, diffed against a store map.

import { LineSeries, createSeriesMarkers, type IChartApi, type ISeriesApi, type SeriesMarker, type Time } from 'lightweight-charts';
import type { OHLCV } from './technicalIndicators';
import { calculateAnchoredVWAP, type AnchoredVwapInstance, type AnchoredVwapSettings } from './anchoredVwap';

export interface AvwapRenderStore {
  lines: Map<string, ISeriesApi<'Line'>>;
  markers: ReturnType<typeof createSeriesMarkers> | null;
}

export function createAvwapStore(): AvwapRenderStore {
  return { lines: new Map(), markers: null };
}

export function syncAnchoredVwap(
  chart: IChartApi,
  candleSeries: ISeriesApi<any>,
  candles: OHLCV[],
  instances: AnchoredVwapInstance[],
  settings: AnchoredVwapSettings,
  store: AvwapRenderStore,
) {
  const wanted = new Set<string>();

  for (const inst of instances) {
    wanted.add(inst.id);
    // Clamp anchor index to current candle array (handles replay/timeframe change)
    const idx = Math.max(0, Math.min(inst.anchorIndex, candles.length - 1));
    const data = calculateAnchoredVWAP(candles, idx);
    if (data.length < 2) continue;

    let line = store.lines.get(inst.id);
    const opts = {
      color: inst.color,
      lineWidth: 2 as any,
      lineStyle: (inst.dashed ?? settings.lineStyle === 'dashed') ? 2 : 0,
      title: `AVWAP · ${inst.shortLabel}`,
      lastValueVisible: true,
      priceLineVisible: false,
    };
    if (!line) {
      line = chart.addSeries(LineSeries, opts as any);
      store.lines.set(inst.id, line);
    } else {
      try { line.applyOptions(opts as any); } catch {}
    }
    try { line.setData(data as any); } catch {}
  }

  // Remove stale lines
  for (const [id, s] of Array.from(store.lines.entries())) {
    if (!wanted.has(id)) {
      try { chart.removeSeries(s); } catch {}
      store.lines.delete(id);
    }
  }

  // Anchor markers (on candle series)
  const markers: SeriesMarker<Time>[] = [];
  if (settings.showAnchorLabels) {
    for (const inst of instances) {
      const idx = Math.max(0, Math.min(inst.anchorIndex, candles.length - 1));
      const c = candles[idx];
      if (!c) continue;
      markers.push({
        time: (c as any).time as Time,
        position: 'inBar',
        color: inst.color,
        shape: 'circle',
        text: `⚓ ${inst.shortLabel}`,
        size: 1,
      });
    }
  }
  markers.sort((a, b) => Number(a.time) - Number(b.time));
  if (!store.markers) {
    store.markers = createSeriesMarkers(candleSeries, markers);
  } else {
    try { store.markers.setMarkers(markers); } catch {}
  }
}

export function clearAnchoredVwap(chart: IChartApi, store: AvwapRenderStore) {
  for (const [, s] of store.lines) {
    try { chart.removeSeries(s); } catch {}
  }
  store.lines.clear();
  if (store.markers) {
    try { store.markers.setMarkers([]); } catch {}
  }
}
