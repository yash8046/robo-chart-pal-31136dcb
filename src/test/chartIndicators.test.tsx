import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/contexts/GamificationContext', () => ({ useGamificationContext: () => ({ awardXP: async () => {} }) }));
vi.mock('lightweight-charts', () => ({ LineSeries: 'Line' }));

import { useChartIndicators, type IndicatorConfig } from '@/hooks/useChartIndicators';
import { indicatorPlots, syncIndicators, withLiveCandles, type IndicatorSeriesMap } from '@/lib/chartIndicatorRenderer';
import { INDICATOR_LIBRARY, defaultParamsFor } from '@/lib/indicatorLibrary';
import type { OHLCV } from '@/lib/technicalIndicators';

const candles = (n: number, step = 300, from = 0): OHLCV[] => Array.from({ length: n }, (_, i) => { const c = 100 + 10 * Math.sin((i + from) / 7) + (i + from) * 0.05; return { time: 1_800_000_000 + i * step, open: c - 0.5, high: c + 1, low: c - 1, close: c, volume: 1000 + i }; });
const ind = (type: string, params?: Record<string, number>, id = type): IndicatorConfig => ({ id, type, params: { ...defaultParamsFor(type), ...params }, color: '#fff' });

/** Records what is sent to the chart. */
function fakeChart() {
  const panes: { factor: number; series: Set<unknown> }[] = [{ factor: 1, series: new Set() }];
  const log = { set: 0, update: 0, removed: 0 };
  const chart = {
    panes: () => panes.map(p => ({ setStretchFactor: (f: number) => { p.factor = f; } })),
    addSeries: (_: unknown, options: { title: string }, index = 0) => {
      while (panes.length <= index) panes.push({ factor: 1, series: new Set() });
      const series = { options, data: [] as { time: number; value: number }[], guides: [] as number[], setData(d: never[]) { log.set++; this.data = d; }, update(p: never) { log.update++; const l = this.data; this.data = l.length && l[l.length - 1].time === (p as { time: number }).time ? [...l.slice(0, -1), p] : [...l, p]; }, createPriceLine(o: { price: number }) { this.guides.push(o.price); }, getPane: () => ({ paneIndex: () => panes.findIndex(q => q.series.has(series)) }) };
      panes[index].series.add(series);
      return series;
    },
    applyOptions: () => {}, removeSeries: (s: unknown) => { log.removed++; const i = panes.findIndex(p => p.series.delete(s)); if (i > 0 && !panes[i].series.size) panes.splice(i, 1); },
  };
  return { chart: chart as never, panes, log, lines: () => panes.map(p => [...p.series] as { options: { title: string }; data: { time: number; value: number }[]; guides: number[] }[]) };
}

describe('indicators on the chart', () => {
  it('are worked out again when their length changes', () => {
    const { chart, lines } = fakeChart(), drawn: IndicatorSeriesMap = new Map(), bars = candles(120);
    syncIndicators(chart, [ind('sma', { period: 20 }, 'a')], bars, drawn);
    const before = lines()[0][0].data;
    syncIndicators(chart, [ind('sma', { period: 50 }, 'a')], bars, drawn);
    expect(lines()[0]).toHaveLength(1);
    expect(lines()[0][0].options.title).toBe('SMA 50');
    expect(lines()[0][0].data).not.toEqual(before);
  });

  it('follow another timeframe', () => {
    const { chart, lines } = fakeChart(), drawn: IndicatorSeriesMap = new Map();
    syncIndicators(chart, [ind('ema')], candles(120), drawn);
    const day = candles(80, 86_400);
    syncIndicators(chart, [ind('ema')], day, drawn);
    expect(lines()[0][0].data.every(p => day.some(b => b.time === p.time))).toBe(true);
    expect(lines()[0][0].data).toEqual(indicatorPlots(ind('ema'), day)[0].data);
  });

  it('send only the end to the chart when only the end is new, with the same result', () => {
    const { chart, lines, log } = fakeChart(), drawn: IndicatorSeriesMap = new Map(), all = [ind('ema'), ind('bollinger'), ind('rsi'), ind('macd')];
    syncIndicators(chart, all, candles(200), drawn);
    const { set } = log;
    const moved = candles(200); moved[199] = { ...moved[199], close: moved[199].close + 2, high: moved[199].high + 2 };
    syncIndicators(chart, all, moved, drawn);
    syncIndicators(chart, all, candles(202), drawn);
    expect(log.set).toBe(set);
    expect(log.update).toBeGreaterThan(0);
    for (const i of all) indicatorPlots(i, candles(202)).forEach(plot => expect(lines().flat().find(s => s.options.title === plot.title)!.data.slice(-3)).toEqual(plot.data.slice(-3)));
  });

  it('give every oscillator a pane of its own below the candles, and close it again', () => {
    const { chart, panes, lines } = fakeChart(), drawn: IndicatorSeriesMap = new Map(), bars = candles(120);
    syncIndicators(chart, [ind('sma'), ind('rsi'), ind('macd'), ind('rsi', { period: 7 }, 'rsi7')], bars, drawn);
    expect(lines().map(p => p.map(s => s.options.title))).toEqual([['SMA 20'], ['RSI 14', 'RSI 7'], ['MACD', 'Signal']]);
    expect(lines()[1][0].guides).toEqual([70, 30]);
    expect(panes[1].factor).toBeLessThan(panes[0].factor);
    syncIndicators(chart, [ind('sma'), ind('macd')], bars, drawn);
    expect(lines().map(p => p.map(s => s.options.title))).toEqual([['SMA 20'], ['MACD', 'Signal']]);
    syncIndicators(chart, [], bars, drawn);
    expect(lines()).toEqual([[]]);
  });

  it('end where the last candle ends while the market trades', () => {
    const bars = candles(50), last = bars[49];
    expect(withLiveCandles(bars, bars)).toBe(bars);
    const live = withLiveCandles(bars, [...bars.slice(0, -1), { ...last, close: 200, high: 200 }, { time: last.time + 300, open: 200, high: 201, low: 199, close: 201 }]);
    expect(live).toHaveLength(51);
    expect(live[49]).toMatchObject({ close: 200, volume: last.volume });
    expect(live[50].close).toBe(201);
  });
});

it('every indicator of the library gives values at the times of the candles', () => {
  const bars = candles(600), times = new Set(bars.map(b => b.time)), broken: string[] = [];
  for (const def of INDICATOR_LIBRARY) {
    const plots = indicatorPlots(ind(def.type), bars);
    // Candle patterns and single-candle signals show a value only where one occurs.
    const rare = /^pat_|^(inside|outside)_bar$/.test(def.type);
    if (!plots.length || (!rare && !plots.some(p => p.data.length)) || plots.some(p => p.data.some(d => !Number.isFinite(d.value) || !times.has(d.time as number)))) broken.push(def.type);
  }
  expect(broken).toEqual([]);
});

describe('the chosen indicators', () => {
  beforeEach(() => localStorage.clear());

  it('are still there after leaving the chart, for each chart on its own', () => {
    const first = renderHook(() => useChartIndicators('stocks'));
    act(() => first.result.current.addIndicator('sma', { period: 50 }));
    first.unmount();
    expect(renderHook(() => useChartIndicators('stocks')).result.current.indicators).toMatchObject([{ type: 'sma', params: { period: 50 } }]);
    expect(renderHook(() => useChartIndicators('fno')).result.current.indicators).toEqual([]);
  });

  it('skip what an older or newer app saved and this one does not know', () => {
    localStorage.setItem('algo.chart.indicators.active.crypto', JSON.stringify([{ type: 'gone' }, null, { type: 'rsi', params: { period: 'x' } }]));
    expect(renderHook(() => useChartIndicators('crypto')).result.current.indicators).toMatchObject([{ type: 'rsi', params: { period: 14 } }]);
    localStorage.setItem('algo.chart.indicators.active.crypto', '{broken');
    expect(renderHook(() => useChartIndicators('crypto')).result.current.indicators).toEqual([]);
  });
});
