import { useEffect, useRef, useState } from 'react';
import { AreaSeries, CandlestickSeries, ColorType, HistogramSeries, createChart, type IChartApi, type ISeriesApi } from 'lightweight-charts';
import { formatIstFull, formatIstTick } from '@/lib/chartTime';
import type { OHLCVCandle } from '@/lib/detailTimeframes';

/** Keep the canvas mounted while history refreshes and live candles change. */
export default function DetailPriceChart({ candles, context, mode, multiplier = 1, currencySymbol, intraday, loading, error, livePrice }: {
  candles: OHLCVCandle[]; context: string; mode: 'candle' | 'line'; multiplier?: number;
  currencySymbol: string; intraday: boolean; loading?: boolean; error?: string | null; livePrice?: number;
}) {
  const container = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const prices = useRef<ISeriesApi<'Candlestick'> | ISeriesApi<'Area'> | null>(null);
  const volume = useRef<ISeriesApi<'Histogram'> | null>(null);
  const fitted = useRef('');

  const [isDark, setIsDark] = useState(() => document.documentElement.classList.contains('dark'));
  useEffect(() => {
    const observer = new MutationObserver(() => setIsDark(document.documentElement.classList.contains('dark')));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const element = container.current;
    if (!element) return;
    const tokens = getComputedStyle(document.documentElement);
    const color = (name: string) => `hsl(${tokens.getPropertyValue(name).trim()})`;
    // Dark mode keeps the classic pitch-black chart with faint white grid.
    const bg = isDark ? 'hsl(0 0% 0%)' : 'transparent';
    const grid = isDark ? 'hsl(0 0% 100% / 0.08)' : color('--border');
    const api = createChart(element, {
      width: element.clientWidth, height: 280,
      layout: { background: { type: ColorType.Solid, color: bg }, textColor: isDark ? 'hsl(0 0% 70% / 0.78)' : color('--muted-foreground'), fontSize: 10 },
      grid: { vertLines: { color: grid }, horzLines: { color: grid } },
      rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.1, bottom: 0.2 } },
      timeScale: { borderVisible: false, tickMarkFormatter: formatIstTick },
      localization: { timeFormatter: formatIstFull, priceFormatter: p => currencySymbol + p.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 8 }) },
      handleScroll: { vertTouchDrag: false },
    });
    chart.current = api;
    prices.current = mode === 'candle' ? api.addSeries(CandlestickSeries, {
      upColor: color('--gain'), downColor: color('--loss'), borderUpColor: color('--gain'), borderDownColor: color('--loss'),
      wickUpColor: color('--gain'), wickDownColor: color('--loss'),
    }) : api.addSeries(AreaSeries, { lineColor: color('--primary'), topColor: color('--primary') , bottomColor: 'transparent', lineWidth: 2 });
    volume.current = api.addSeries(HistogramSeries, { priceFormat: { type: 'volume' }, priceScaleId: 'vol', color: color('--muted') });
    api.priceScale('vol').applyOptions({ scaleMargins: { top: 0.85, bottom: 0 } });
    fitted.current = '';
    const observer = new ResizeObserver(() => api.applyOptions({ width: element.clientWidth }));
    observer.observe(element);
    return () => { observer.disconnect(); chart.current = null; prices.current = null; volume.current = null; api.remove(); };
  }, [mode, currencySymbol, isDark]);

  useEffect(() => {
    const api = chart.current;
    const series = prices.current;
    if (!api || !series || !candles.length) return;
    const bars = candles.map(c => ({ ...c, time: c.time as never, open: c.open * multiplier, high: c.high * multiplier, low: c.low * multiplier, close: c.close * multiplier }));
    if (mode === 'candle') (series as ISeriesApi<'Candlestick'>).setData(bars);
    else (series as ISeriesApi<'Area'>).setData(bars.map(c => ({ time: c.time, value: c.close })));
    volume.current?.setData(candles.map(c => ({ time: c.time as never, value: c.volume })));
    api.applyOptions({ timeScale: { timeVisible: intraday } });
    if (fitted.current !== context) { api.timeScale().fitContent(); fitted.current = context; }
  }, [candles, context, mode, multiplier, currencySymbol, intraday, isDark]);

  useEffect(() => {
    const series = prices.current;
    const last = candles[candles.length - 1];
    if (!series || !last || !livePrice || loading) return;
    const price = livePrice * multiplier;
    if (mode === 'candle') (series as ISeriesApi<'Candlestick'>).update({
      time: last.time as never, open: last.open * multiplier,
      high: Math.max(last.high * multiplier, price), low: Math.min(last.low * multiplier, price), close: price,
    });
    else (series as ISeriesApi<'Area'>).update({ time: last.time as never, value: price });
  }, [livePrice, candles, mode, multiplier, loading]);

  return <div className="relative h-[280px]">
    <div ref={container} data-detail-chart={context} className="h-full w-full touch-pan-x [&_a]:!hidden" />
    {(loading || error || !candles.length) && <span role="status" className="absolute left-3 top-2 text-xs text-muted-foreground">{error || (loading ? 'Loading chart…' : 'No chart data available')}</span>}
  </div>;
}