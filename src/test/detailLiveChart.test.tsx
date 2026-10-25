import { cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const charts = vi.hoisted(() => ({ updates: [] as Array<{ time: number; open: number; high: number; low: number; close: number }> }));
vi.mock('lightweight-charts', () => ({
  AreaSeries: 'area', CandlestickSeries: 'candle', HistogramSeries: 'volume', ColorType: { Solid: 'solid' },
  createChart: () => ({
    addSeries: () => ({ setData: vi.fn(), update: (bar: typeof charts.updates[number]) => charts.updates.push(bar) }),
    priceScale: () => ({ applyOptions: vi.fn() }), applyOptions: vi.fn(), remove: vi.fn(),
    timeScale: () => ({ fitContent: vi.fn(), setVisibleRange: vi.fn() }),
  }),
}));
import DetailPriceChart from '@/components/DetailPriceChart';

const open = Date.parse('2026-10-23T03:45:00Z') / 1000;
const candles = [{ time: open, open: 100, high: 104, low: 99, close: 102, volume: 10 }];
const props = { candles, context: 'RELIANCE.NS:1D', mode: 'candle' as const, currencySymbol: '₹', intraday: true, bucketSeconds: 300, stockRegion: 'IN' as const };
beforeEach(() => {
  vi.useFakeTimers();
  charts.updates.length = 0;
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('mounted stock detail live series', () => {
  it('never sends a phantom weekend candle to the chart', () => {
    vi.setSystemTime(new Date('2026-10-25T09:18:00Z'));
    const view = render(<DetailPriceChart {...props} livePrice={102} />);
    view.rerender(<DetailPriceChart {...props} livePrice={103} />);
    expect(charts.updates).toHaveLength(0);
  });
  it('retains rolled candle OHLC on rerender instead of reusing the history tail', () => {
    vi.setSystemTime(new Date((open + 300) * 1000));
    const view = render(<DetailPriceChart {...props} livePrice={110} />);
    vi.setSystemTime(new Date((open + 310) * 1000));
    view.rerender(<DetailPriceChart {...props} livePrice={115} />);
    view.rerender(<DetailPriceChart {...props} livePrice={108} />);
    expect(charts.updates.at(-1)).toEqual({ time: open + 300, open: 110, high: 115, low: 108, close: 108 });
    // Display conversion must not discard the raw accumulated history.
    view.rerender(<DetailPriceChart {...props} livePrice={108} multiplier={2} />);
    expect(charts.updates.at(-1)).toEqual({ time: open + 300, open: 220, high: 230, low: 216, close: 216 });
  });
});