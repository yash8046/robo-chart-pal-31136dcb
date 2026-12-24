import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { CandlestickSeries, ColorType, createChart, createSeriesMarkers, HistogramSeries, LineStyle, type IChartApi, type IPriceLine, type ISeriesApi, type ISeriesMarkersPluginApi, type SeriesMarker, type Time } from 'lightweight-charts';
import { BarChart3, Crosshair, Minus, TrendingUp, Undo2, Redo2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import ChartOverlay from '@/components/ChartOverlay';
import ChartDrawingTools from '@/components/ChartDrawingTools';
import IndicatorManagerModal from '@/components/IndicatorManagerModal';
import { useChartDrawings } from '@/hooks/useChartDrawings';
import { useChartIndicators } from '@/hooks/useChartIndicators';
import { syncIndicators } from '@/lib/chartIndicatorRenderer';
import { replayChartTimestamps, validReplayChartBars } from '@/lib/replay/chartData';
import { visibleReplayBars } from '../../../supabase/functions/_shared/replay/engine';
import type { ReplayBar, ReplayContract, ReplayDataset } from '../../../supabase/functions/_shared/replay/types';
import { getActiveCurrency, getCachedUsdToInrRate, subscribeToCurrency, subscribeToRate } from '@/lib/exchangeRate';

const BAR_SPACING = 7;
/** Session times are NSE (IST); the axis must not show the viewer's or UTC clock. */
const istClock = (seconds: number) => new Date(seconds * 1000).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false });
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
const compactVolume = (v: number) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return '—';
  const a = Math.abs(n);
  if (a >= 1e7) return `${(n / 1e7).toFixed(2)}Cr`;
  if (a >= 1e5) return `${(n / 1e5).toFixed(2)}L`;
  if (a >= 1e3) return `${(n / 1e3).toFixed(2)}K`;
  return String(Math.round(n));
};

/** Open positions on the charted contract, for on-chart entry lines + P&L badge. */
export interface ChartPosition { id: string; side: 'buy' | 'sell'; lots: number; entry: number }
/** A ledger action plotted on the chart: entry or exit at a bar, exits carry the realized P&L. */
export interface ChartFill { time: number; side: 'buy' | 'sell'; kind: 'entry' | 'exit'; lots: number; pnl?: number }

function ReplayChart({ dataset, contract, timestamp, timeframe, userId, advanced, positions = [], pnl = null, netLots = 0, fills = [], contextBars = [], timeframeControls }: { dataset: ReplayDataset; contract: ReplayContract; timestamp: number; timeframe: number; userId: string; advanced: boolean; positions?: ChartPosition[]; pnl?: number | null; netLots?: number; fills?: ChartFill[]; contextBars?: ReplayBar[]; /** Phone layout: timeframes share the tool row, so tools collapse to icons. */ timeframeControls?: ReactNode }) {
  const container = useRef<HTMLDivElement>(null);
  const [api, setApi] = useState<IChartApi | null>(null);
  const [series, setSeries] = useState<ISeriesApi<'Candlestick'> | null>(null);
  const volume = useRef<ISeriesApi<'Histogram'> | null>(null);
  const priceLines = useRef<Map<string, IPriceLine>>(new Map());
  const disposed = useRef(false);
  const indicatorSeries = useRef<Map<string, ISeriesApi<never>[]>>(new Map());
  const drawings = useChartDrawings(`replay:${userId}:${dataset.id}:${contract.id}`);
  const indicators = useChartIndicators();
  const [indicatorsOpen, setIndicatorsOpen] = useState(false);
  const bars = useMemo(() => validReplayChartBars(replayChartTimestamps([...contextBars.filter(b => b.time < (dataset.underlyingReference[0]?.time ?? 0)), ...visibleReplayBars(contract, timestamp, timeframe, dataset.intervalSeconds)], timeframe, dataset.intervalSeconds)), [contract, timestamp, timeframe, dataset.intervalSeconds, dataset.underlyingReference, contextBars]);
  const last = useRef<{ dataset: string; contract: string; timeframe: number; length: number; first?: number }>({ dataset: '', contract: '', timeframe: 0, length: 0 });
  useEffect(() => {
    const element = container.current;
    if (!element) return;
    let chart: IChartApi | null = null;
    let themeObserver: MutationObserver | null = null;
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
    const color = cssColor;
    const created = createChart(element, {
      width, height,
      autoSize: false,
      // The lightweight-charts attribution logo sat over the newest candles; credit is kept in the app's notices.
      layout: { background: { type: ColorType.Solid, color: color('--chart-bg') }, textColor: color('--muted-foreground'), fontFamily: 'Poppins, sans-serif', fontSize: 11, attributionLogo: false },
      grid: { vertLines: { color: color('--border') }, horzLines: { color: color('--border') } },
      // Fixed spacing: a lone opening bar is never stretched across the chart.
      timeScale: { timeVisible: true, secondsVisible: false, borderColor: color('--border'), barSpacing: BAR_SPACING, minBarSpacing: 2, rightOffset: RIGHT_OFFSET, shiftVisibleRangeOnNewBar: true, tickMarkFormatter: (time: number) => istClock(Number(time)) },
      rightPriceScale: { borderColor: color('--border'), scaleMargins: { top: 0.08, bottom: 0.18 } },
      localization: { priceFormatter: makeReplayPriceFormatter(), timeFormatter: (time: number) => istClock(Number(time)) },
      crosshair: { mode: 0 },
    });
    chart = created;
    const candleColors = () => ({ upColor: color('--gain'), downColor: color('--loss'), wickUpColor: color('--gain'), wickDownColor: color('--loss') });
    const candles = created.addSeries(CandlestickSeries, { ...candleColors(), borderVisible: false });
    // Volume lives on its own overlay scale in the bottom ~14% band and never prints a value
    // or price line on the price axis (that label read as a stray "₹1000" level).
    // Match LIVE chart exactly: 25% volume strip at the bottom of the SAME
    // price pane with a compact K/L/Cr axis formatter (no ₹ prefix — volume
    // is a count, not a price).
    volume.current = created.addSeries(HistogramSeries, {
      priceFormat: { type: 'custom', minMove: 1, formatter: compactVolume },
      priceScaleId: '',
      color: color('--muted-foreground'),
      // See FnoTerminalChart: overlay scale + lastValueVisible paints the
      // volume count on the right PRICE axis as a stray ₹-prefixed label.
      lastValueVisible: false,
      priceLineVisible: false,
    });
    volume.current.priceScale().applyOptions({ scaleMargins: { top: 0.75, bottom: 0 } });
    setApi(created); setSeries(candles);
    const observer = new MutationObserver(() => {
      created.applyOptions({ layout: { background: { type: ColorType.Solid, color: color('--chart-bg') }, textColor: color('--muted-foreground') }, grid: { vertLines: { color: color('--border') }, horzLines: { color: color('--border') } } });
      candles.applyOptions(candleColors());
      volume.current?.applyOptions({ color: color('--muted-foreground') });
    });
    themeObserver = observer;
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    };
    const rect = element.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) initialize(rect.width, rect.height);
    resizeObserver.observe(element);
    return () => {
      disposed.current = true;
      resizeObserver.disconnect(); themeObserver?.disconnect(); cancelAnimationFrame(frame);
      indicatorSeries.current.clear(); volume.current = null; priceLines.current.clear(); fillMarkers.current = null;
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
    const up = cssColor('--gain', 0.4);
    const down = cssColor('--loss', 0.4);
    if (changed || bars.length < last.current.length || bars[0]?.time !== last.current.first) {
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
    last.current = { dataset: dataset.id, contract: contract.id, timeframe, length: bars.length, first: bars[0]?.time };
    if (indicators.indicators.length || indicatorSeries.current.size) syncIndicators(api, indicators.indicators, bars.map(bar => ({ ...bar, volume: bar.volume ?? 0 })), indicatorSeries.current);
  }, [api, series, bars, timeframe, contract.id, dataset.id, indicators.indicators]);

  // Dashed entry line + axis label for each open position on the charted contract (reconciled by id).
  useEffect(() => {
    if (!series || disposed.current) return;
    const lines = priceLines.current;
    const wanted = new Map(positions.map(p => [p.id, p]));
    for (const [id, line] of [...lines]) if (!wanted.has(id)) { try { series.removePriceLine(line); } catch { /* series gone */ } lines.delete(id); }
    for (const p of positions) {
      const opts = { price: p.entry, color: p.side === 'buy' ? cssColor('--gain') : cssColor('--loss'), lineWidth: 1 as const, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: `${p.side === 'buy' ? '+' : '-'}${p.lots} lot${p.lots > 1 ? 's' : ''}` };
      const existing = lines.get(p.id);
      if (existing) existing.applyOptions(opts); else lines.set(p.id, series.createPriceLine(opts));
    }
  }, [series, positions]);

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
    if (!api) return;
    const refresh = () => { try { api.applyOptions({ localization: { priceFormatter: makeReplayPriceFormatter() } }); } catch {} };
    const u1 = subscribeToCurrency(() => refresh());
    const u2 = subscribeToRate(() => refresh());
    return () => { try { u1(); } catch {} try { u2(); } catch {} };
  }, [api]);
  const compact = !!timeframeControls;
  return <div className="flex h-full min-h-0 flex-col">
    <div className={cn('replay-glass flex shrink-0 items-center border-b border-border', compact ? 'px-1' : 'gap-1 overflow-x-auto px-2 py-1')}>
      {timeframeControls}
      <Button variant="ghost" size={compact ? 'icon' : 'sm'} className={cn('min-h-11', compact && 'min-w-11 shrink-0')} aria-label="Indicators" onClick={() => setIndicatorsOpen(true)}><BarChart3 />{!compact && 'Indicators'}</Button>
      {advanced ? <ChartDrawingTools activeMode={drawings.drawingMode} onModeChange={drawings.setDrawingMode} drawings={drawings.drawings} onClearAll={drawings.clearAllDrawings} onUndo={drawings.undo} onRedo={drawings.redo} canUndo={drawings.canUndo} canRedo={drawings.canRedo} /> : <>
        {(!compact || drawings.drawingMode !== 'none') && <Button variant="ghost" size="icon" className="min-h-11 min-w-11" title="Crosshair" aria-label="Crosshair" onClick={() => drawings.setDrawingMode('none')}><Crosshair /></Button>}
        <Button variant="ghost" size="icon" className="min-h-11 min-w-11" title="Horizontal level" aria-label="Horizontal level" onClick={() => drawings.setDrawingMode('hline')}><Minus /></Button>
        <Button variant="ghost" size="icon" className="min-h-11 min-w-11" title="Trendline" aria-label="Trendline" onClick={() => drawings.setDrawingMode('trendline')}><TrendingUp /></Button>
        {(!compact || drawings.canUndo) && <Button variant="ghost" size="icon" className="min-h-11 min-w-11" title="Undo drawing" aria-label="Undo drawing" disabled={!drawings.canUndo} onClick={drawings.undo}><Undo2 /></Button>}
        {(!compact || drawings.canRedo) && <Button variant="ghost" size="icon" className="min-h-11 min-w-11" title="Redo drawing" aria-label="Redo drawing" disabled={!drawings.canRedo} onClick={drawings.redo}><Redo2 /></Button>}
      </>}
    </div>
    <div className="relative min-h-0 flex-1 overscroll-contain touch-none" data-replay-chart>
      <div ref={container} className="absolute inset-0" />
      {netLots !== 0 && <div className="pointer-events-none absolute left-2 top-2 z-10 flex items-center gap-2 rounded-full border border-border bg-card px-2.5 py-1 text-xs font-semibold shadow-sm">
        <span className={netLots > 0 ? 'text-gain' : 'text-loss'}>{netLots > 0 ? '+' : ''}{netLots} lot{Math.abs(netLots) > 1 ? 's' : ''}</span>
        {pnl !== null && <span className={pnl >= 0 ? 'text-gain' : 'text-loss'}>{inr(pnl)}</span>}
      </div>}
      <div className="absolute inset-0" style={{ pointerEvents: drawings.drawingMode === 'none' ? 'none' : 'auto' }}>
        <ChartOverlay chart={api} series={series} drawingMode={drawings.drawingMode} drawingModeRef={drawings.drawingModeRef} drawings={drawings.drawings} onAddDrawing={drawings.addDrawing} onFinishDrawing={drawings.finishDrawing} onRemoveDrawing={drawings.removeDrawing} onUpdateDrawing={drawings.updateDrawing} onCommitDragUndo={drawings.commitDragUndo} candleData={bars} />
      </div>
    </div>
    <IndicatorManagerModal open={indicatorsOpen} onClose={() => setIndicatorsOpen(false)} indicators={indicators.indicators} favorites={indicators.favorites} recent={indicators.recent} onAdd={indicators.addIndicator} onToggle={indicators.toggleIndicator} onRemove={indicators.removeIndicator} onUpdateParams={indicators.updateIndicatorParams} onToggleFavorite={indicators.toggleFavorite} />
  </div>;
}
export default memo(ReplayChart);