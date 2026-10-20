import { useEffect, useRef } from 'react';
import { AreaSeries, CandlestickSeries, ColorType, HistogramSeries, createChart, type IChartApi, type ISeriesApi } from 'lightweight-charts';
import { formatIstFull, formatIstTick } from '@/lib/chartTime';
import type { OHLCVCandle } from '@/lib/detailTimeframes';

/** Keep the canvas mounted while history refreshes and live candles change. */
export default function DetailPriceChart({ candles, context, mode, multiplier = 1, currencySymbol, intraday, loading, error }: {
  candles: OHLCVCandle[]; context: string; mode: 'candle' | 'line'; multiplier?: number;
  currencySymbol: string; intraday: boolean; loading?: boolean; error?: string | null;
}) {
  const container = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const prices = useRef<ISeriesApi<'Candlestick'> | ISeriesApi<'Area'> | null>(null);
  const volume = useRef<ISeriesApi<'Histogram'> | null>(null);
  const fitted = useRef('');

  useEffect(() => {
    const element = container.current;
    if (!element) return;
    const tokens = getComputedStyle(document.documentElement);
    const color = (name: string) => `hsl(${tokens.getPropertyValue(name).trim()})`;
    const api = createChart(element, {
      width: element.clientWidth, height: 280,
      layout: { background: { type: ColorType.Solid, color: 'transparent' }, textColor: color('--muted-foreground'), fontSize: 10 },
      grid: { vertLines: { color: color('--border') }, horzLines: { color: color('--border') } },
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
  }, [mode, currencySymbol]);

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
  }, [candles, context, mode, multiplier, currencySymbol, intraday]);

  return <div className="relative h-[280px]">
    <div ref={container} data-detail-chart={context} className="h-full w-full touch-pan-x [&_a]:!hidden" />
    {(loading || error) && <span role="status" className="absolute left-3 top-2 text-xs text-muted-foreground">{error || 'Loading chart…'}</span>}
  </div>;
}