import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { CandlestickSeries, createChart, createSeriesMarkers, HistogramSeries, type IChartApi, type ISeriesApi, type ISeriesMarkersPluginApi, type SeriesMarker, type Time } from 'lightweight-charts';
import { BarChart3, Crosshair, Minus, TrendingUp, Undo2, Redo2, Settings2 } from 'lucide-react';
import ChartReadout from '@/components/chart/ChartReadout';
import FnoChartAnnotations, { type ChartPositionLine, type LimitOrderLine } from '@/components/fno/terminal/FnoChartAnnotations';
import ChartSettingsSheet from '@/components/chart/ChartSettingsSheet';
import { chartLookOptions, useChartAnnotations, useChartLook } from '@/hooks/useChartLook';
import { chartScope, chartSettings, readoutPrice, volumeColor } from '@/lib/chartSettings';
import { priceSeriesOptions } from '@/lib/chartTypes';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import ChartOverlay from '@/components/ChartOverlay';
import ChartDrawingTools from '@/components/ChartDrawingTools';
import IndicatorManagerModal from '@/components/IndicatorManagerModal';
import { useChartDrawings } from '@/hooks/useChartDrawings';
import { useChartIndicators } from '@/hooks/useChartIndicators';
import { syncIndicators, type IndicatorSeriesMap } from '@/lib/chartIndicatorRenderer';
import { replayChartTimestamps, validReplayChartBars } from '@/lib/replay/chartData';
import { visibleReplayBars } from '../../../supabase/functions/_shared/replay/engine';
import type { ReplayBar, ReplayContract, ReplayDataset } from '../../../supabase/functions/_shared/replay/types';
import { getActiveCurrency, getCachedUsdToInrRate, subscribeToCurrency, subscribeToRate } from '@/lib/exchangeRate';

const BAR_SPACING = 7;
const RIGHT_OFFSET = 6;
const cssColor = (token: string, alpha = 1) => `hsl(${getComputedStyle(document.documentElement).getPropertyValue(token).trim()} / ${alpha})`;
const inr = (n: number) => `${n < 0 ? '-' : '+'}₹${Math.abs(n).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

// Match the LIVE chart exactly: currency-aware price labels (₹/$) and a
// compact K/L/Cr volume formatter with no currency prefix. Replay must look
// identical to live — same price axis, same volume strip, same candles.
const makeReplayPriceFormatter = () => (p: number) => {
  const ccy = getActiveCurrency();
  if (ccy === 'USD') {
    const rate = getCachedUsdToInrRate();
    if (rate > 0) return `$${(p / rate).toFixed(2)}`;
  }
  return `₹${p.toFixed(2)}`;
};
// On the candles and not chart-wide (`localization`): there it also turned an RSI of 61 into ₹61.
const priceFormat = () => ({ type: 'custom' as const, minMove: 0.01, formatter: makeReplayPriceFormatter() });
const compactVolume = (v: number) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return '—';
  const a = Math.abs(n);
  if (a >= 1e7) return `${(n / 1e7).toFixed(2)}Cr`;
  if (a >= 1e5) return `${(n / 1e5).toFixed(2)}L`;
  if (a >= 1e3) return `${(n / 1e3).toFixed(2)}K`;
  return String(Math.round(n));
};

/** What can be touched on the chart: the open position, waiting orders, its stop-loss and target. */
export interface ReplayMarks {
  position: ChartPositionLine | null;
  lines: LimitOrderLine[];
  onMove: (id: string, price: number) => void;
  onRemove: (id: string) => void;
  draftLimit: number | null;
  onDraftLimit: (price: number) => void;
}
/** A ledger action plotted on the chart: entry or exit at a bar, exits carry the realized P&L. */
export interface ChartFill { time: number; side: 'buy' | 'sell'; kind: 'entry' | 'exit'; lots: number; pnl?: number }

function ReplayChart({ dataset, contract, timestamp, timeframe, userId, advanced, marks, fills = [], contextBars = [], timeframeControls, header }: { dataset: ReplayDataset; contract: ReplayContract; timestamp: number; timeframe: number; userId: string; advanced: boolean; marks: ReplayMarks; fills?: ChartFill[]; contextBars?: ReplayBar[]; /** Phone layout: timeframes share the tool row, so tools collapse to icons. */ timeframeControls?: ReactNode; /** Contract and price in the corner of the chart. */ header?: ReactNode }) {
  const container = useRef<HTMLDivElement>(null);
  const [api, setApi] = useState<IChartApi | null>(null);
  const [series, setSeries] = useState<ISeriesApi<'Candlestick'> | null>(null);
  const volume = useRef<ISeriesApi<'Histogram'> | null>(null);
  const { settings, colors } = useChartLook({ chart: api, series, volume: api && volume.current, element: container });
  const [settingsOpen, setSettingsOpen] = useState(false);
  const disposed = useRef(false);
  const indicatorSeries = useRef<IndicatorSeriesMap>(new Map());
  const drawings = useChartDrawings(`replay:${userId}:${dataset.id}:${contract.id}`);
  const indicators = useChartIndicators('replay');
  const [indicatorsOpen, setIndicatorsOpen] = useState(false);
  const bars = useMemo(() => validReplayChartBars(replayChartTimestamps([...contextBars.filter(b => b.time < (dataset.underlyingReference[0]?.time ?? 0)), ...visibleReplayBars(contract, timestamp, timeframe, dataset.intervalSeconds)], timeframe, dataset.intervalSeconds)), [contract, timestamp, timeframe, dataset.intervalSeconds, dataset.underlyingReference, contextBars]);
  const last = useRef<{ dataset: string; contract: string; timeframe: number; length: number; first?: number; colors?: string }>({ dataset: '', contract: '', timeframe: 0, length: 0 });
  useEffect(() => {
    const element = container.current;
    if (!element) return;
    let chart: IChartApi | null = null;
    let frame = 0;
    const resizeObserver = new ResizeObserver(() => {
      if (frame) cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const { width, height } = element.getBoundingClientRect();
        if (width <= 0 || height <= 0) return;
        if (!chart) initialize(width, height);
        else { chart.resize(width, height); }
      });
    });
    const initialize = (width: number, height: number) => {
    disposed.current = false;
    last.current = { dataset: '', contract: '', timeframe: 0, length: 0 };
    const look = chartLookOptions(element, chartSettings());
    const created = createChart(element, {
      width, height,
      autoSize: false,
      ...look,
      layout: { ...look.layout, fontFamily: 'Poppins, sans-serif' },
      // Fixed spacing: a lone opening bar is never stretched across the chart.
      timeScale: { ...look.timeScale, timeVisible: true, secondsVisible: false, barSpacing: BAR_SPACING, minBarSpacing: 2, rightOffset: RIGHT_OFFSET, shiftVisibleRangeOnNewBar: true },
      rightPriceScale: { ...look.rightPriceScale, scaleMargins: { top: 0.08, bottom: 0.18 } },
    } as never);
    chart = created;
    const candles = created.addSeries(CandlestickSeries, { ...priceSeriesOptions('candles'), priceFormat: priceFormat() });
    // Volume lives on its own overlay scale in the bottom ~14% band and never prints a value
    // or price line on the price axis (that label read as a stray "₹1000" level).
    // Match LIVE chart exactly: 25% volume strip at the bottom of the SAME
    // price pane with a compact K/L/Cr axis formatter (no ₹ prefix — volume
    // is a count, not a price).
    volume.current = created.addSeries(HistogramSeries, {
      priceFormat: { type: 'custom', minMove: 1, formatter: compactVolume },
      priceScaleId: '',
      visible: chartSettings().volume,
      // See FnoTerminalChart: overlay scale + lastValueVisible paints the
      // volume count on the right PRICE axis as a stray ₹-prefixed label.
      lastValueVisible: false,
      priceLineVisible: false,
    });
    volume.current.priceScale().applyOptions({ scaleMargins: { top: 0.75, bottom: 0 } });
    setApi(created); setSeries(candles);
    };
    const rect = element.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) initialize(rect.width, rect.height);
    resizeObserver.observe(element);
    return () => {
      disposed.current = true;
      resizeObserver.disconnect(); cancelAnimationFrame(frame);
      indicatorSeries.current.clear(); volume.current = null; fillMarkers.current = null;
      const old = chart;
      requestAnimationFrame(() => old?.remove());
    };
  }, [dataset.id]);
  useEffect(() => {
    if (!api || !series || disposed.current) return;
    const changed = last.current.dataset !== dataset.id || last.current.contract !== contract.id || last.current.timeframe !== timeframe;
    // Match LIVE chart: volume bars inherit each candle's direction colour
    // (green for close ≥ open, red for close < open) at 40% alpha so the
    // histogram reinforces the OHLC story instead of a flat gray band.
    const up = volumeColor(true);
    const down = volumeColor(false);
    if (changed || last.current.colors !== colors || bars.length < last.current.length || bars[0]?.time !== last.current.first) {
      const priceBars = bars.map(bar => ({ ...bar, time: bar.time as Time }));
      const volumeBars = bars.filter(bar => bar.volume !== undefined).map(bar => ({ time: bar.time as Time, value: bar.volume ?? 0, color: bar.close >= bar.open ? up : down }));
      series.setData(priceBars);
      volume.current?.setData(volumeBars);
      // Frame the view once per contract/timeframe (warm-up bars + right gap); afterwards the
      // view stays put and new bars scroll in, so the cursor advancing never refits the chart.
      if (changed) { api.timeScale().applyOptions({ barSpacing: BAR_SPACING, rightOffset: RIGHT_OFFSET }); api.timeScale().scrollToRealTime(); }
    } else {
      // Update previous aggregate tail and every newly completed bar, preserving viewport and drawings.
      for (let i = Math.max(0, last.current.length - 1); i < bars.length; i++) {
        const tail = { ...bars[i], time: bars[i].time as Time };
        series.update(tail);
        if (tail.volume !== undefined) volume.current?.update({ time: tail.time, value: tail.volume, color: tail.close >= tail.open ? up : down });
      }
    }
    last.current = { dataset: dataset.id, contract: contract.id, timeframe, length: bars.length, first: bars[0]?.time, colors };
    if (indicators.indicators.length || indicatorSeries.current.size) syncIndicators(api, indicators.indicators, bars.map(bar => ({ ...bar, volume: bar.volume ?? 0 })), indicatorSeries.current);
  }, [api, series, bars, timeframe, contract.id, dataset.id, indicators.indicators, colors]);

  // Entry/exit markers at the bars where ledger actions happened; exits carry the P&L badge.
  const fillMarkers = useRef<ISeriesMarkersPluginApi<Time> | null>(null);
  useEffect(() => {
    if (!series || disposed.current) return;
    const markers: SeriesMarker<Time>[] = [];
    for (const fill of fills) {
      // Snap to the visible (possibly aggregated) bar at or before the action's bar.
      let target: number | undefined;
      for (const bar of bars) { if (bar.time <= fill.time - dataset.intervalSeconds) target = bar.time; else break; }
      if (target === undefined) continue;
      const isBuy = fill.side === 'buy';
      markers.push({
        time: target as Time,
        position: isBuy ? 'belowBar' : 'aboveBar',
        shape: isBuy ? 'arrowUp' : 'arrowDown',
        color: fill.kind === 'exit' ? (fill.pnl !== undefined && fill.pnl < 0 ? cssColor('--loss') : cssColor('--gain')) : isBuy ? cssColor('--gain') : cssColor('--loss'),
        text: fill.kind === 'exit' && fill.pnl !== undefined ? `${fill.lots}L · ${inr(fill.pnl)}` : `${fill.lots}L`,
        size: 1,
      });
    }
    markers.sort((a, b) => Number(a.time) - Number(b.time));
    try {
      if (fillMarkers.current) fillMarkers.current.setMarkers(markers);
      else fillMarkers.current = createSeriesMarkers(series, markers);
    } catch { /* series gone */ }
  }, [series, fills, bars, dataset.intervalSeconds]);
  useEffect(() => () => { fillMarkers.current = null; }, []);

  // Keep the price axis in step with currency flips + rate refreshes, same
  // live-chart treatment. Without this the axis sticks at ₹ until a chart
  // rebuild, which never happens inside a replay session.
  useEffect(() => {
    if (!series) return;
    const refresh = () => { try { series.applyOptions({ priceFormat: priceFormat() }); } catch {} };
    const u1 = subscribeToCurrency(() => refresh());
    const u2 = subscribeToRate(() => refresh());
    return () => { try { u1(); } catch {} try { u2(); } catch {} };
  }, [series]);
  // No countdown: replay time runs at the speed of the cursor, not of the clock.
  useChartAnnotations({ series, element: container, bars, barSeconds: timeframe, live: false, format: readoutPrice, settings });
  const compact = !!timeframeControls;
  return <div className="flex h-full min-h-0 flex-col">
    <div className={cn('replay-glass flex shrink-0 items-center border-b border-border', compact ? 'px-1' : 'gap-1 overflow-x-auto px-2 py-1')}>
      {timeframeControls}
      <Button variant="ghost" size={compact ? 'icon' : 'sm'} className={cn('min-h-11', compact && 'min-w-11 shrink-0')} aria-label="Indicators" onClick={() => setIndicatorsOpen(true)}><BarChart3 />{!compact && 'Indicators'}</Button>
      <Button variant="ghost" size={compact ? 'icon' : 'sm'} className={cn('min-h-11', compact && 'min-w-11 shrink-0')} aria-label="Chart settings" onClick={() => setSettingsOpen(true)}><Settings2 />{!compact && 'Settings'}</Button>
      {advanced ? <ChartDrawingTools activeMode={drawings.drawingMode} onModeChange={drawings.setDrawingMode} drawings={drawings.drawings} onClearAll={drawings.clearAllDrawings} onUndo={drawings.undo} onRedo={drawings.redo} canUndo={drawings.canUndo} canRedo={drawings.canRedo} /> : <>
        {(!compact || drawings.drawingMode !== 'none') && <Button variant="ghost" size="icon" className="min-h-11 min-w-11" title="Crosshair" aria-label="Crosshair" onClick={() => drawings.setDrawingMode('none')}><Crosshair /></Button>}
        <Button variant="ghost" size="icon" className="min-h-11 min-w-11" title="Horizontal level" aria-label="Horizontal level" onClick={() => drawings.setDrawingMode('hline')}><Minus /></Button>
        <Button variant="ghost" size="icon" className="min-h-11 min-w-11" title="Trendline" aria-label="Trendline" onClick={() => drawings.setDrawingMode('trendline')}><TrendingUp /></Button>
        {(!compact || drawings.canUndo) && <Button variant="ghost" size="icon" className="min-h-11 min-w-11" title="Undo drawing" aria-label="Undo drawing" disabled={!drawings.canUndo} onClick={drawings.undo}><Undo2 /></Button>}
        {(!compact || drawings.canRedo) && <Button variant="ghost" size="icon" className="min-h-11 min-w-11" title="Redo drawing" aria-label="Redo drawing" disabled={!drawings.canRedo} onClick={drawings.redo}><Redo2 /></Button>}
      </>}
    </div>
    <div className="relative min-h-0 flex-1 overscroll-contain touch-none" data-replay-chart style={chartScope(settings)}>
      <div ref={container} className="absolute inset-0" />
      {header && <div className="absolute left-2.5 top-2 z-10 max-w-[calc(100%-5rem)]">{header}</div>}
      <ChartReadout chart={api} bars={bars} onlyTouched={!!header} className={header ? 'top-[52px]' : undefined} />
      <div className="absolute inset-0" style={{ pointerEvents: drawings.drawingMode === 'none' ? 'none' : 'auto' }}>
        <ChartOverlay chart={api} series={series} drawingMode={drawings.drawingMode} drawingModeRef={drawings.drawingModeRef} drawings={drawings.drawings} onAddDrawing={drawings.addDrawing} onFinishDrawing={drawings.finishDrawing} onRemoveDrawing={drawings.removeDrawing} onUpdateDrawing={drawings.updateDrawing} candleData={bars} />
      </div>
      {api && series && drawings.drawingMode === 'none' && <FnoChartAnnotations chart={api} series={series} tickSize={contract.tickSize} orders={marks.lines} onModifyLimit={marks.onMove} onCancelLimit={marks.onRemove} draftLimit={marks.draftLimit} onDraftLimitChange={marks.onDraftLimit} position={marks.position} marketOpen />}
    </div>
    <ChartSettingsSheet open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    <IndicatorManagerModal open={indicatorsOpen} onClose={() => setIndicatorsOpen(false)} indicators={indicators.indicators} favorites={indicators.favorites} recent={indicators.recent} onAdd={indicators.addIndicator} onToggle={indicators.toggleIndicator} onRemove={indicators.removeIndicator} onUpdateParams={indicators.updateIndicatorParams} onToggleFavorite={indicators.toggleFavorite} />
  </div>;
}
export default memo(ReplayChart);