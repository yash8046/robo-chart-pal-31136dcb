import { describe, it, expect, beforeEach, vi } from 'vitest';
import { CHART_TYPES, toColumns, toKagi, loadChartType, saveChartType, loadKagiSettings, saveKagiSettings, addPriceSeries, applyPriceData, removePriceSeries } from '@/lib/chartTypes';
import { HistogramSeries, LineSeries } from 'lightweight-charts';

const bars = (prices: number[]) => prices.map((close, i) => ({ time: 1000 + i * 60, open: close + (i % 2 ? 1 : -1), high: close + 2, low: close - 2, close }));
const amount = { mode: 'amount' as const, reversal: 5, atrPeriod: 14 };

describe('additive chart types', () => {
  beforeEach(() => localStorage.clear());
  it('retains all eight existing types and adds two persisted selections', () => {
    expect(CHART_TYPES.map(t => t.value)).toEqual(['candles', 'hollow', 'heikin', 'bars', 'line', 'area', 'baseline', 'renko', 'columns', 'kagi']);
    for (const type of ['columns', 'kagi'] as const) { saveChartType(type); expect(loadChartType()).toBe(type); }
    localStorage.setItem('algoinsight:chartType', 'invalid');
    expect(loadChartType()).toBe('candles');
  });
  it('columns use actual closes, original times and direction tokens', () => {
    expect(toColumns(bars([100, 102]), { gain: 'gain', loss: 'loss' })).toEqual([{ time: 1000, value: 100, color: 'gain' }, { time: 1060, value: 102, color: 'loss' }]);
  });
  it('Kagi ignores movements below reversal and preserves input', () => {
    const input = bars([100, 102, 104]); const copy = structuredClone(input);
    expect(toKagi(input, amount)).toEqual([]); expect(input).toEqual(copy);
    expect(toKagi([], amount)).toEqual([]);
  });
  it('reverses at equality but does not change thickness merely on reversal', () => {
    const result = toKagi(bars([100, 110, 106, 105]), amount);
    expect(result).toEqual([
      { from: { time: 1000, price: 100 }, to: { time: 1000, price: 110 }, yang: true },
      { from: { time: 1000, price: 110 }, to: { time: 1180, price: 110 }, yang: true },
      { from: { time: 1180, price: 110 }, to: { time: 1180, price: 105 }, yang: true },
    ]);
  });
  it('splits yin/yang exactly at the prior waist/shoulder', () => {
    const result = toKagi(bars([100, 110, 100, 106, 95, 112]), amount);
    expect(result).toContainEqual({ from: { time: 1240, price: 100 }, to: { time: 1240, price: 95 }, yang: false });
    expect(result).toContainEqual({ from: { time: 1300, price: 106 }, to: { time: 1300, price: 112 }, yang: true });
    for (const segment of result) expect(segment.from.time === segment.to.time || segment.from.price === segment.to.price).toBe(true);
    expect(result.every(s => bars([100, 110, 100, 106, 95, 112]).some(b => b.time === s.to.time))).toBe(true);
  });
  it('supports percentage thresholds rather than fixed-price thresholds', () => {
    expect(toKagi(bars([100, 109, 110]), { mode: 'percent', reversal: 10, atrPeriod: 14 })).toHaveLength(1);
    expect(toKagi(bars([1000, 1010]), { mode: 'percent', reversal: 10, atrPeriod: 14 })).toEqual([]);
  });
  it('ATR reversal uses causal true ranges and configurable multiplier', () => {
    const input = bars([100, 104, 108, 100]);
    expect(toKagi(input, { mode: 'atr', reversal: 1, atrPeriod: 2 }).length).toBeGreaterThan(0);
    expect(toKagi(input, { mode: 'atr', reversal: 10, atrPeriod: 2 })).toEqual([]);
    const prefix = toKagi(input.slice(0, 3), { mode: 'atr', reversal: 1, atrPeriod: 2 });
    expect(toKagi(input, { mode: 'atr', reversal: 1, atrPeriod: 2 }).slice(0, prefix.length)).toEqual(prefix);
  });
  it('persists valid reversal settings and rejects corrupt settings', () => {
    saveKagiSettings(amount); expect(loadKagiSettings()).toEqual(amount);
    localStorage.setItem('algoinsight:kagi', JSON.stringify({ ...amount, reversal: -5 }));
    expect(loadKagiSettings().mode).toBe('percent');
  });
  it('factory uses histogram price scale and cleans up both Kagi series', () => {
    const made: any[] = [];
    const chart = { addSeries: vi.fn((type, options) => {
      const series = { type, options, setData: vi.fn(), applyOptions: vi.fn(), attachPrimitive: vi.fn(), detachPrimitive: vi.fn() };
      made.push(series); return series;
    }), removeSeries: vi.fn() };
    const columns = addPriceSeries(chart as any, 'columns');
    expect(made[0].type).toBe(HistogramSeries); expect(made[0].options.priceScaleId).toBe('right');
    applyPriceData(columns, bars([100, 102]), 'columns');
    expect(made[0].setData.mock.calls[0][0][1].value).toBe(102);
    const kagi = addPriceSeries(chart as any, 'kagi');
    expect(made.slice(1).map(s => s.type)).toEqual([LineSeries, LineSeries]);
    expect(made.slice(1).map(s => s.options.lineWidth)).toEqual([3, 1]);
    applyPriceData(kagi, bars([100, 110]), 'kagi');
    expect(made[1].setData.mock.calls[0][0].map((p: any) => p.time)).toEqual([1000, 1060]);
    removePriceSeries(chart as any, kagi);
    expect(chart.removeSeries.mock.calls.map(c => c[0])).toEqual([made[2], made[1]]);
  });
});