// Smart drawings renderer — syncs a set of toggle-driven auto drawings
// (Anchored VWAP, auto S/R, auto trendlines, auto Fib) onto a
// lightweight-charts IChartApi using LineSeries.
// Diffs against a store map keyed by stable IDs so toggling a single
// drawing only touches its own series.

import { LineSeries, type IChartApi, type ISeriesApi } from 'lightweight-charts';
import { anchoredVWAP, autoSupportResistance, autoTrendlines, autoFib, type Bar } from './smartDrawings';
import type { SmartToggles } from '@/components/ChartSmartPanel';

const PALETTE = {
  vwap: 'hsl(280 70% 65%)',
  support: 'hsl(142 70% 48%)',
  resistance: 'hsl(0 80% 62%)',
  trendUp: 'hsl(142 65% 50%)',
  trendDown: 'hsl(0 75% 62%)',
  fib: 'hsl(38 92% 58%)',
};

const timeToNum = (t: any): number =>
  typeof t === 'number' ? t : (t?.timestamp ?? Date.parse(String(t)) / 1000);

export function syncSmartDrawings(
  chart: IChartApi,
  toggles: SmartToggles,
  bars: Bar[],
  store: Map<string, ISeriesApi<any>>,
) {
  const wanted = new Set<string>();

  const upsert = (key: string, color: string, title: string, data: { time: any; value: number }[], dash = false) => {
    // Drop NaNs and sort by time ascending — lightweight-charts requirement.
    const clean = data
      .filter(d => Number.isFinite(d.value))
      .sort((a, b) => timeToNum(a.time) - timeToNum(b.time));
    if (clean.length < 2 && !key.startsWith('smart_vwap')) return;

    let s = store.get(key);
    if (!s) {
      s = chart.addSeries(LineSeries, {
        color, lineWidth: 2 as any, title,
        lineStyle: dash ? 2 : 0,
        lastValueVisible: false, priceLineVisible: false,
      } as any);
      store.set(key, s);
    } else {
      try { s.applyOptions({ color, title, lineStyle: dash ? 2 : 0 } as any); } catch {}
    }
    try { s.setData(clean as any); } catch {}
    wanted.add(key);
  };

  if (toggles.vwap && bars.length) {
    upsert('smart_vwap', PALETTE.vwap, 'Anchored VWAP', anchoredVWAP(bars, 0));
  }

  if (toggles.sr && bars.length >= 8) {
    const levels = autoSupportResistance(bars);
    const t0 = bars[0].time, tN = bars[bars.length - 1].time;
    levels.forEach((lvl, i) => {
      const color = lvl.kind === 'support' ? PALETTE.support : PALETTE.resistance;
      upsert(
        `smart_sr_${i}`,
        color,
        `${lvl.kind === 'support' ? 'Sup' : 'Res'} ${lvl.price}`,
        [{ time: t0, value: lvl.price }, { time: tN, value: lvl.price }],
        true,
      );
    });
  }

  if (toggles.trendlines && bars.length >= 10) {
    const tls = autoTrendlines(bars);
    tls.forEach((t, i) => {
      const color = t.kind === 'up' ? PALETTE.trendUp : PALETTE.trendDown;
      upsert(
        `smart_tl_${i}`,
        color,
        `Trend ${t.kind}`,
        [{ time: t.from.time, value: t.from.value }, { time: t.to.time, value: t.to.value }],
      );
    });
  }

  if (toggles.fib && bars.length >= 12) {
    const fib = autoFib(bars);
    if (fib) {
      fib.levels.forEach((lv, i) => {
        upsert(
          `smart_fib_${i}`,
          PALETTE.fib,
          `Fib ${lv.label}`,
          [{ time: fib.from.time, value: lv.price }, { time: fib.to.time, value: lv.price }],
          true,
        );
      });
    }
  }

  // Sweep stale series.
  for (const [key, s] of Array.from(store.entries())) {
    if (!wanted.has(key)) {
      try { chart.removeSeries(s); } catch {}
      store.delete(key);
    }
  }
}

export function clearSmartDrawings(chart: IChartApi, store: Map<string, ISeriesApi<any>>) {
  for (const [, s] of store) {
    try { chart.removeSeries(s); } catch {}
  }
  store.clear();
}
