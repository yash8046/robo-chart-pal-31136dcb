import { useEffect, useRef } from 'react';
import ChartLoading from '@/components/chart/ChartLoading';
import { useDarkClass } from '@/hooks/useDarkClass';
import { chartColors, useChartSettings } from '@/lib/chartSettings';
import { AreaSeries, CandlestickSeries, ColorType, HistogramSeries, createChart, type IChartApi, type ISeriesApi } from 'lightweight-charts';
import { formatIstFull, formatIstTick } from '@/lib/chartTime';
import { nextLiveBar, type OHLCVCandle } from '@/lib/detailTimeframes';

/** Keep the canvas mounted while history refreshes and live candles change. */
export default function DetailPriceChart({ candles, context, mode, multiplier = 1, currencySymbol, intraday, loading, error, livePrice, sessionSeconds, bucketSeconds, stockRegion, onRetry }: {
  candles: OHLCVCandle[]; context: string; mode: 'candle' | 'line'; multiplier?: number;
  currencySymbol: string; intraday: boolean; loading?: boolean; error?: string | null; livePrice?: number;
  /** Zoom the initial view to the latest trading session (e.g. the 1D preset). */
  sessionSeconds?: number;
  /** Live-tick candle duration; lets a new bar start instead of overwriting the last one. */
  bucketSeconds?: number;
  stockRegion?: 'IN' | 'US';
  onRetry?: () => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const prices = useRef<ISeriesApi<'Candlestick'> | ISeriesApi<'Area'> | null>(null);
  const volume = useRef<ISeriesApi<'Histogram'> | null>(null);
  const fitted = useRef('');
  const liveHistory = useRef<{ source: OHLCVCandle[]; context: string; bars: OHLCVCandle[] } | null>(null);

  const settings = useChartSettings();
  const isDark = useDarkClass();
  const { up, down } = chartColors(settings);

  useEffect(() => {
    const element = container.current;
    if (!element) return;
    // Original detail-chart palette: soft blue area line and faint grid.
    const grid = isDark ? 'rgba(255,255,255,0.03)' : 'rgba(15,23,42,0.08)';
    const api = createChart(element, {
      width: element.clientWidth, height: 280,
      layout: { background: { type: ColorType.Solid, color: 'transparent' }, textColor: isDark ? 'rgba(255,255,255,0.6)' : 'rgba(15,23,42,0.7)', fontSize: settings.textSize === 'large' ? 12 : 10, attributionLogo: false },
      grid: { vertLines: { color: grid }, horzLines: { color: grid } },
      crosshair: { mode: 0 },
      rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.1, bottom: 0.2 } },
      // New functions each time, so the clock setting reaches labels the chart has already made.
      timeScale: { borderVisible: false, tickMarkFormatter: (time: unknown, type: number) => formatIstTick(time, type) },
      localization: { timeFormatter: (time: unknown) => formatIstFull(time), priceFormatter: p => currencySymbol + p.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: Math.abs(p) >= 1 ? 2 : 8 }) },
      handleScroll: { vertTouchDrag: false },
    });
    chart.current = api;
    prices.current = mode === 'candle' ? api.addSeries(CandlestickSeries, {
      upColor: up, downColor: down, borderVisible: settings.borders, borderUpColor: up, borderDownColor: down, wickVisible: settings.wicks, wickUpColor: up, wickDownColor: down,
    }) : api.addSeries(AreaSeries, { lineColor: 'hsl(217, 91%, 60%)', topColor: 'rgba(59, 130, 246, 0.28)', bottomColor: 'rgba(59, 130, 246, 0.02)', lineWidth: 2 });
    // No axis label: the chart's ₹ formatter would print the volume as a price ("₹0.00").
    volume.current = api.addSeries(HistogramSeries, { priceFormat: { type: 'volume' }, priceScaleId: 'vol', lastValueVisible: false, priceLineVisible: false, visible: settings.volume, color: isDark ? 'rgba(255,255,255,0.12)' : 'rgba(15,23,42,0.12)' });
    api.priceScale('vol').applyOptions({ scaleMargins: { top: 0.85, bottom: 0 } });
    fitted.current = '';
    const observer = new ResizeObserver(() => api.applyOptions({ width: element.clientWidth }));
    observer.observe(element);
    return () => { observer.disconnect(); chart.current = null; prices.current = null; volume.current = null; api.remove(); };
  }, [mode, currencySymbol, isDark, up, down, settings]);

  useEffect(() => {
    const api = chart.current;
    const series = prices.current;
    if (!api || !series || !candles.length) return;
    if (liveHistory.current?.source !== candles || liveHistory.current.context !== context) {
      liveHistory.current = { source: candles, context, bars: [...candles] };
    }
    const bars = liveHistory.current.bars.map(c => ({ ...c, time: c.time as never, open: c.open * multiplier, high: c.high * multiplier, low: c.low * multiplier, close: c.close * multiplier }));
    if (mode === 'candle') (series as ISeriesApi<'Candlestick'>).setData(bars);
    else (series as ISeriesApi<'Area'>).setData(bars.map(c => ({ time: c.time, value: c.close })));
    volume.current?.setData(candles.map(c => ({ time: c.time as never, value: c.volume })));
    api.applyOptions({ timeScale: { timeVisible: intraday } });
    if (fitted.current !== context) {
      api.timeScale().fitContent();
      if (sessionSeconds) {
        const lastBar = candles[candles.length - 1].time;
        api.timeScale().setVisibleRange({ from: (lastBar - sessionSeconds) as never, to: (lastBar + 300) as never });
      }
      fitted.current = context;
    }
  }, [candles, context, mode, multiplier, currencySymbol, intraday, isDark, sessionSeconds, settings]);

  useEffect(() => {
    const series = prices.current;
    const history = liveHistory.current;
    const last = history?.bars[history.bars.length - 1];
    if (!series || !history || history.context !== context || !last || !livePrice || loading) return;
    const price = livePrice;
    // Roll into a new candle once the clock passes the last bar's bucket,
    // so a page left open during market hours keeps drawing fresh bars.
    const bar = bucketSeconds
      ? nextLiveBar(last, price, bucketSeconds, Math.floor(Date.now() / 1000), stockRegion)
      : { time: last.time, open: last.open, high: Math.max(last.high, price), low: Math.min(last.low, price), close: price };
    if (!bar) return;
    const accumulated = { ...bar, volume: bar.time === last.time ? last.volume : 0 };
    if (bar.time === last.time) history.bars[history.bars.length - 1] = accumulated;
    else history.bars.push(accumulated);
    const scaled = { ...bar, open: bar.open * multiplier, high: bar.high * multiplier, low: bar.low * multiplier, close: bar.close * multiplier };
    if (mode === 'candle') (series as ISeriesApi<'Candlestick'>).update(scaled as never);
    else (series as ISeriesApi<'Area'>).update({ time: bar.time as never, value: scaled.close });
  }, [livePrice, candles, context, mode, multiplier, currencySymbol, isDark, loading, bucketSeconds, stockRegion, settings]);

  return <div className="relative h-[280px]">
    <div ref={container} data-detail-chart={context} className="h-full w-full touch-pan-x [&_a]:!hidden" />
    <ChartLoading state={candles.length ? 'ready' : loading ? 'loading' : error ? 'error' : 'empty'} message={error} onRetry={onRetry} className="bg-background" />
  </div>;
}