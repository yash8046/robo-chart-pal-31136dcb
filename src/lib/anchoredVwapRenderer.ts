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

  // Global line style is the single source of truth — instance.dashed is ignored.
  const globalLineStyle = settings.lineStyle === 'dashed' ? 2 : 0;

  for (const inst of instances) {
    wanted.add(inst.id);
    // anchorIndex is already validated & resolved by useAnchoredVwap.
    if (inst.anchorIndex < 0 || inst.anchorIndex >= candles.length) continue;
    const data = calculateAnchoredVWAP(candles, inst.anchorIndex);
    if (data.length < 2) continue;

    let line = store.lines.get(inst.id);
    const opts = {
      color: inst.color,
      lineWidth: 2 as any,
      lineStyle: globalLineStyle,
      title: `AVWAP · ${inst.shortLabel}`,
      lastValueVisible: true,
      priceLineVisible: false,
    };
    if (!line) {
      line = chart.addSeries(LineSeries, opts as any);
      store.lines.set(inst.id, line);
    } else {
      try { line.applyOptions(opts as any); } catch (err) { console.warn('[AVWAP] applyOptions', err); }
    }
    try { line.setData(data as any); } catch (err) { console.warn('[AVWAP] setData', err); }
  }

  // Remove stale lines
  for (const [id, s] of Array.from(store.lines.entries())) {
    if (!wanted.has(id)) {
      try { chart.removeSeries(s); } catch {}
      store.lines.delete(id);
    }
  }

  // Anchor markers (on candle series). Indexes are pre-validated by the hook;
  // any instance whose index is out of range is skipped — never clamped.
  const markers: SeriesMarker<Time>[] = [];
  if (settings.showAnchorLabels) {
    for (const inst of instances) {
      if (inst.anchorIndex < 0 || inst.anchorIndex >= candles.length) continue;
      const c = candles[inst.anchorIndex];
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
    try { store.markers.setMarkers(markers); } catch (err) { console.warn('[AVWAP] setMarkers', err); }
  }
}

export function clearAnchoredVwap(chart: IChartApi, store: AvwapRenderStore) {
  for (const [, s] of store.lines) {
    try { chart.removeSeries(s); } catch (err) { console.warn('[AVWAP] removeSeries', err); }
  }
  store.lines.clear();
  // Detach marker primitive too — it is bound to the now-disposed series and
  // must be recreated against the new series on the next sync. Without this
  // reset, `syncAnchoredVwap` would call setMarkers on an orphan primitive.
  if (store.markers) {
    try { store.markers.setMarkers([]); } catch (err) { console.warn('[AVWAP] setMarkers cleanup', err); }
    store.markers = null;
  }
}
