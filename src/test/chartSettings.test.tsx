import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CHART_SETTINGS_KEY, DEFAULT_CHART_SETTINGS, chartColors, chartSettings, chartTheme, cleanChartSettings, setChartSettings, withAlpha,
} from '@/lib/chartSettings';
import { AnnotationsPrimitive, visibleMarks } from '@/lib/chartPrimitives/annotationsPrimitive';
import { formatIstFull, formatIstTick, openingRange } from '@/lib/chartTime';
import { priceSeriesOptions } from '@/lib/chartTypes';
import ChartLoading from '@/components/chart/ChartLoading';
import ChartReadout from '@/components/chart/ChartReadout';

beforeEach(() => { setChartSettings(DEFAULT_CHART_SETTINGS); localStorage.clear(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe('chart settings', () => {
  it('keeps known values and replaces the rest with the default', () => {
    const clean = cleanChartSettings({ palette: 'blue', scale: 'cubic', wicks: 'yes', up: 'red', down: '#123456', other: 1 });
    expect(clean).toEqual({ ...DEFAULT_CHART_SETTINGS, palette: 'blue', down: '#123456' });
    expect(cleanChartSettings(null)).toEqual(DEFAULT_CHART_SETTINGS);
  });

  it('saves on the device and announces the change, so it reaches the account', () => {
    const heard = vi.fn();
    window.addEventListener('storage', heard);
    setChartSettings({ volume: false });
    setChartSettings({ volume: false });
    window.removeEventListener('storage', heard);
    expect(JSON.parse(localStorage.getItem(CHART_SETTINGS_KEY)!)).toMatchObject({ volume: false });
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it('takes over settings that came from the account', () => {
    localStorage.setItem(CHART_SETTINGS_KEY, JSON.stringify({ palette: 'mono' }));
    window.dispatchEvent(new StorageEvent('storage', { key: CHART_SETTINGS_KEY }));
    expect(chartSettings().palette).toBe('mono');
  });

  it('colours candles from the palette, or from the own colours', () => {
    expect(chartColors()).toEqual({ up: '#089981', down: '#F23645' });
    setChartSettings({ palette: 'custom', up: '#112233', down: '#445566', wicks: false });
    expect(priceSeriesOptions('candles')).toMatchObject({ upColor: '#112233', downColor: '#445566', wickVisible: false, borderVisible: false });
    // A hollow candle without its outline would be invisible.
    expect(priceSeriesOptions('hollow')).toMatchObject({ borderVisible: true });
    expect(withAlpha('#112233', 0.5)).toBe('rgba(17, 34, 51, 0.5)');
  });

  it('picks light or dark labels from the background behind the chart', () => {
    const el = document.createElement('div');
    document.body.append(el);
    el.style.setProperty('--chart-bg', '0 0% 100%');
    expect(chartTheme(el).dark).toBe(false);
    el.style.setProperty('--chart-bg', '222 18% 11%');
    expect(chartTheme(el).dark).toBe(true);
    el.remove();
  });

  it('writes the time on the axis as a 24-hour or a 12-hour clock', () => {
    const t = Date.UTC(2026, 9, 23, 10, 0) / 1000; // 15:30 IST
    expect(formatIstTick(t, 3)).toBe('15:30');
    setChartSettings({ clock: '12' });
    expect(formatIstTick(t, 3)).toBe('3:30 pm');
    expect(formatIstFull(t)).toMatch(/3:30/);
    expect(formatIstTick(Date.UTC(2026, 9, 23, 18, 45) / 1000, 3)).toBe('12:15 am');
  });
});

describe('what an intraday chart shows first', () => {
  const session = (start: number, bars: number) => Array.from({ length: bars }, (_, i) => start + i * 300);
  it('opens on the last session, also when today has no candles, with room on the right', () => {
    const times = [...session(0, 75), ...session(86_400, 75)];
    expect(openingRange(times, 200)).toEqual({ from: 74.5, to: 155 });
  });
  it('shows earlier candles while the session is young, and never more than fit', () => {
    expect(openingRange([...session(0, 75), ...session(86_400, 3)], 200)!.from).toBe(37.5);
    expect(openingRange(session(0, 375), 60)!.from).toBe(314.5);
    expect(openingRange([], 60)).toBeNull();
  });
});

describe('marks on the candles', () => {
  const bar = (time: number, high: number, low: number) => ({ time, open: low, high, low, close: high });
  const ist = (d: number, h: number) => Date.UTC(2026, 9, d, h) / 1000 - 19_800;
  const bars = [bar(ist(22, 10), 50, 1), bar(ist(22, 14), 12, 9), bar(ist(23, 10), 15, 8), bar(ist(23, 11), 14, 7)];

  it('finds the high and low only among the candles on screen', () => {
    expect(visibleMarks(bars, 0.4, 3.2)).toEqual({ high: 2, low: 3, days: [bars[2].time] });
    expect(visibleMarks(bars, -5, 9)).toMatchObject({ high: 0, low: 0 });
    expect(visibleMarks([], 0, 5)).toEqual({ high: -1, low: -1, days: [] });
  });

  it('leaves out the day lines when they would cover the chart', () => {
    const daily = Array.from({ length: 30 }, (_, i) => bar(ist(1, 10) + i * 86_400, 2, 1));
    expect(visibleMarks(daily, 0, 29).days).toEqual([]);
  });
});

describe('time left in the candle', () => {
  it('gives the axis the same label until it changes, or the axis would draw it over the price', () => {
    const primitive = new AnnotationsPrimitive();
    let y = 40;
    primitive.attached({ chart: {}, series: { priceToCoordinate: () => y }, requestUpdate: () => {} } as never);
    const bars = [{ time: 1, open: 1, high: 2, low: 1, close: 2 }];
    primitive.set(bars, { countdown: '01:10' });
    const first = primitive.priceAxisViews();
    expect(first[0].text()).toBe('01:10');
    expect(primitive.priceAxisViews()).toBe(first);
    primitive.set(bars, { countdown: '01:09' });
    expect(primitive.priceAxisViews()[0].text()).toBe('01:09');
    y = 60;
    expect(primitive.priceAxisViews()[0].coordinate()).toBe(61);
    primitive.set(bars, { countdown: null });
    expect(primitive.priceAxisViews()).toHaveLength(0);
  });
});

describe('chart loading', () => {
  it('says so when it takes long, and disappears once the candles are there', () => {
    vi.useFakeTimers();
    const view = render(<ChartLoading state="loading" />);
    expect(screen.getByRole('status').textContent).toBe('Loading chart');
    act(() => { vi.advanceTimersByTime(6100); });
    expect(screen.getByRole('status').textContent).toMatch(/Still loading/);
    view.rerender(<ChartLoading state="ready" />);
    act(() => { vi.advanceTimersByTime(300); });
    expect(view.container.firstChild).toBeNull();
  });

  it('offers a retry after a failure and covers the chart again while it loads', () => {
    const retry = vi.fn();
    const view = render(<ChartLoading state="error" onRetry={retry} />);
    expect(screen.getByRole('alert')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(retry).toHaveBeenCalledOnce();
    view.rerender(<ChartLoading state="loading" onRetry={retry} />);
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('price readout', () => {
  const bars = [{ time: 1, open: 10, high: 12, low: 9, close: 10 }, { time: 2, open: 10, high: 12, low: 10, close: 11, volume: 1500 }];
  let move: (e: unknown) => void = () => {};
  const chart = { subscribeCrosshairMove: (f: typeof move) => { move = f; }, unsubscribeCrosshairMove: vi.fn() } as never;

  it('shows the newest candle, then the one that is touched', () => {
    vi.stubGlobal('requestAnimationFrame', (f: () => void) => { f(); return 0; });
    const view = render(<ChartReadout chart={chart} bars={bars} />);
    expect(view.container.textContent).toContain('C 11.00');
    expect(view.container.textContent).toContain('+10.00%');
    act(() => move({ point: { x: 1, y: 1 }, time: 1 }));
    expect(view.container.textContent).toContain('C 10.00');
    act(() => move({}));
    expect(view.container.textContent).toContain('C 11.00');
    vi.unstubAllGlobals();
  });

  it('is empty when switched off or without candles', () => {
    expect(render(<ChartReadout chart={chart} bars={[]} />).container.textContent).toBe('');
    act(() => setChartSettings({ readout: false }));
    expect(render(<ChartReadout chart={chart} bars={bars} />).container.textContent).toBe('');
  });
});
