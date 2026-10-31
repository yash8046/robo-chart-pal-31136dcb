import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { CandlestickSeries, ColorType, createChart, HistogramSeries, type IChartApi, type ISeriesApi, type Time } from 'lightweight-charts';
import { BarChart3, Crosshair, Minus, TrendingUp, Undo2, Redo2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import ChartOverlay from '@/components/ChartOverlay';
import ChartDrawingTools from '@/components/ChartDrawingTools';
import IndicatorManagerModal from '@/components/IndicatorManagerModal';
import { useChartDrawings } from '@/hooks/useChartDrawings';
import { useChartIndicators } from '@/hooks/useChartIndicators';
import { syncIndicators } from '@/lib/chartIndicatorRenderer';
import { visibleReplayBars } from '../../../supabase/functions/_shared/replay/engine';
import type { ReplayContract, ReplayDataset } from '../../../supabase/functions/_shared/replay/types';

function ReplayChart({ dataset, contract, timestamp, timeframe, userId, advanced }: { dataset: ReplayDataset; contract: ReplayContract; timestamp: number; timeframe: number; userId: string; advanced: boolean }) {
  const container = useRef<HTMLDivElement>(null);
  const [api, setApi] = useState<IChartApi | null>(null);
  const [series, setSeries] = useState<ISeriesApi<'Candlestick'> | null>(null);
  const volume = useRef<ISeriesApi<'Histogram'> | null>(null);
  const disposed = useRef(false);
  const indicatorSeries = useRef<Map<string, ISeriesApi<never>[]>>(new Map());
  const drawings = useChartDrawings(`replay:${userId}:${dataset.id}:${contract.id}`);
  const indicators = useChartIndicators();
  const [indicatorsOpen, setIndicatorsOpen] = useState(false);
  const bars = useMemo(() => visibleReplayBars(contract, timestamp, timeframe, dataset.intervalSeconds), [contract, timestamp, timeframe, dataset.intervalSeconds]);
  const last = useRef<{ contract: string; timeframe: number; length: number }>({ contract: '', timeframe: 0, length: 0 });
  useEffect(() => {
    if (!container.current) return;
    disposed.current = false;
    const color = (token: string) => `hsl(${getComputedStyle(document.documentElement).getPropertyValue(token).trim()})`;
    const chart = createChart(container.current, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: color('--chart-bg') }, textColor: color('--muted-foreground'), fontFamily: 'Poppins, sans-serif', fontSize: 11, attributionLogo: false },
      grid: { vertLines: { color: color('--border') }, horzLines: { color: color('--border') } },
      timeScale: { timeVisible: true, secondsVisible: false, borderColor: color('--border'), rightOffset: 3 },
      rightPriceScale: { borderColor: color('--border') },
      localization: { priceFormatter: price => `₹${price.toFixed(2)}`, timeFormatter: time => new Date(Number(time) * 1000).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' }) },
      crosshair: { mode: 0 },
    });
    const candles = chart.addSeries(CandlestickSeries, { upColor: color('--gain'), downColor: color('--loss'), borderVisible: false, wickUpColor: color('--gain'), wickDownColor: color('--loss') });
    volume.current = chart.addSeries(HistogramSeries, { priceFormat: { type: 'volume' }, priceScaleId: '', color: color('--muted-foreground'), lastValueVisible: false, priceLineVisible: false });
    volume.current.priceScale().applyOptions({ scaleMargins: { top: 0.86, bottom: 0 } });
    setApi(chart); setSeries(candles);
    const observer = new MutationObserver(() => { chart.applyOptions({ layout: { background: { type: ColorType.Solid, color: color('--chart-bg') }, textColor: color('--muted-foreground') }, grid: { vertLines: { color: color('--border') }, horzLines: { color: color('--border') } } }); });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => {
      disposed.current = true;
      observer.disconnect(); indicatorSeries.current.clear(); volume.current = null;
      // Overlay effects unsubscribe after the parent cleanup; dispose only after
      // those subscriptions are gone so they cannot schedule draws on a dead chart.
      requestAnimationFrame(() => chart.remove());
    };
  }, []);
  useEffect(() => {
    if (!api || !series || disposed.current) return;
    const priceBars = bars.map(bar => ({ ...bar, time: bar.time as Time }));
    const changed = last.current.contract !== contract.id || last.current.timeframe !== timeframe;
    if (changed || bars.length < last.current.length || bars.length > last.current.length + 1) {
      series.setData(priceBars);
      volume.current?.setData(bars.map(bar => ({ time: bar.time as Time, value: bar.volume ?? 0 })));
      if (changed) { api.timeScale().applyOptions({ barSpacing: 8 }); api.timeScale().scrollToRealTime(); }
    } else {
      const tail = priceBars[priceBars.length - 1];
      if (tail) { series.update(tail); volume.current?.update({ time: tail.time, value: tail.volume ?? 0 }); }
    }
    last.current = { contract: contract.id, timeframe, length: bars.length };
    syncIndicators(api, indicators.indicators, bars.map(bar => ({ ...bar, volume: bar.volume ?? 0 })), indicatorSeries.current);
  }, [api, series, bars, timeframe, contract.id, indicators.indicators]);
  return <div className="flex h-full min-h-0 flex-col">
    <div className="replay-glass order-last flex shrink-0 items-center gap-1 overflow-x-auto border-t border-border px-2 py-1 md:order-first md:border-b md:border-t-0">
      <Button variant="ghost" size="sm" className="min-h-11" onClick={() => setIndicatorsOpen(true)}><BarChart3 />Indicators</Button>
      {advanced ? <ChartDrawingTools activeMode={drawings.drawingMode} onModeChange={drawings.setDrawingMode} drawings={drawings.drawings} onClearAll={drawings.clearAllDrawings} onUndo={drawings.undo} onRedo={drawings.redo} canUndo={drawings.canUndo} canRedo={drawings.canRedo} /> : <>
        <Button variant="ghost" size="icon" className="min-h-11 min-w-11" title="Crosshair" aria-label="Crosshair" onClick={() => drawings.setDrawingMode('none')}><Crosshair /></Button>
        <Button variant="ghost" size="icon" className="min-h-11 min-w-11" title="Horizontal level" aria-label="Horizontal level" onClick={() => drawings.setDrawingMode('hline')}><Minus /></Button>
        <Button variant="ghost" size="icon" className="min-h-11 min-w-11" title="Trendline" aria-label="Trendline" onClick={() => drawings.setDrawingMode('trendline')}><TrendingUp /></Button>
        <Button variant="ghost" size="icon" className="min-h-11 min-w-11" title="Undo drawing" aria-label="Undo drawing" disabled={!drawings.canUndo} onClick={drawings.undo}><Undo2 /></Button>
        <Button variant="ghost" size="icon" className="min-h-11 min-w-11" title="Redo drawing" aria-label="Redo drawing" disabled={!drawings.canRedo} onClick={drawings.redo}><Redo2 /></Button>
      </>}
    </div>
    <div className="relative min-h-0 flex-1 overscroll-contain touch-none" data-replay-chart>
      <div ref={container} className="absolute inset-0" />
      <div className="absolute inset-0" style={{ pointerEvents: drawings.drawingMode === 'none' ? 'none' : 'auto' }}>
        <ChartOverlay chart={api} series={series} drawingMode={drawings.drawingMode} drawingModeRef={drawings.drawingModeRef} drawings={drawings.drawings} onAddDrawing={drawings.addDrawing} onFinishDrawing={drawings.finishDrawing} onRemoveDrawing={drawings.removeDrawing} onUpdateDrawing={drawings.updateDrawing} onCommitDragUndo={drawings.commitDragUndo} candleData={bars} />
      </div>
    </div>
    <IndicatorManagerModal open={indicatorsOpen} onClose={() => setIndicatorsOpen(false)} indicators={indicators.indicators} favorites={indicators.favorites} recent={indicators.recent} onAdd={indicators.addIndicator} onToggle={indicators.toggleIndicator} onRemove={indicators.removeIndicator} onUpdateParams={indicators.updateIndicatorParams} onToggleFavorite={indicators.toggleFavorite} />
  </div>;
}
export default memo(ReplayChart);