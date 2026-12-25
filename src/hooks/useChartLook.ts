import { useEffect, useMemo, type RefObject } from 'react';
import { ColorType, CrosshairMode, PriceScaleMode, type IChartApi, type ISeriesApi, type SeriesType } from 'lightweight-charts';
import { useDarkClass } from '@/hooks/useDarkClass';
import { chartColors, chartTheme, useChartSettings, type ChartSettings } from '@/lib/chartSettings';
import { restylePriceSeries, type ChartType } from '@/lib/chartTypes';
import { formatIstFull, formatIstTick } from '@/lib/chartTime';
import { AnnotationsPrimitive, type AnnotationBar } from '@/lib/chartPrimitives/annotationsPrimitive';
import { secondsToBarClose } from '@/lib/fno/terminalFormat';

const FONT_SIZE: Record<ChartSettings['textSize'], number> = { small: 10, normal: 11, large: 13 };
const SCALE: Record<ChartSettings['scale'], PriceScaleMode> = { linear: PriceScaleMode.Normal, log: PriceScaleMode.Logarithmic, percent: PriceScaleMode.Percentage };

/** Options that follow the settings. Also used when a chart is created, so it never appears in other colours first. */
export function chartLookOptions(element: Element, s: ChartSettings) {
  const t = chartTheme(element);
  return {
    layout: { background: { type: ColorType.Solid as const, color: t.background }, textColor: t.text, fontSize: FONT_SIZE[s.textSize], attributionLogo: false },
    grid: { vertLines: { color: t.grid, visible: s.gridV }, horzLines: { color: t.grid, visible: s.gridH } },
    crosshair: {
      mode: s.crosshair === 'snap' ? CrosshairMode.MagnetOHLC : CrosshairMode.Normal,
      vertLine: { labelBackgroundColor: t.label }, horzLine: { labelBackgroundColor: t.label },
    },
    rightPriceScale: { borderColor: t.border, mode: SCALE[s.scale] },
    // New functions each time: the chart keeps the finished labels of a formatter it already knows.
    timeScale: { borderColor: t.border, tickMarkFormatter: (time: unknown, type: number) => formatIstTick(time, type) },
    localization: { timeFormatter: (time: unknown) => formatIstFull(time) },
  };
}

/** Keeps a chart in line with the chart settings and the app theme. */
export function useChartLook({ chart, series, volume, element, type = 'candles' }: {
  chart: IChartApi | null; series: ISeriesApi<SeriesType> | null; volume?: ISeriesApi<SeriesType> | null; element: RefObject<Element>; type?: ChartType;
}) {
  const settings = useChartSettings();
  const appDark = useDarkClass();
  useEffect(() => {
    if (!chart || !element.current) return;
    try { chart.applyOptions(chartLookOptions(element.current, settings) as never); } catch { /* chart is going away */ }
  }, [chart, settings, appDark, element]);
  useEffect(() => {
    if (!series) return;
    try { restylePriceSeries(series, type); } catch { /* series is going away */ }
  }, [series, type, settings]);
  useEffect(() => {
    try { volume?.applyOptions({ visible: settings.volume }); } catch { /* series is going away */ }
  }, [volume, settings.volume]);
  const { up, down } = chartColors(settings);
  /** For data that carries its own colours (volume, columns): set it again when this changes. */
  return { settings, appDark, colors: `${up}|${down}` };
}

const clock = (left: number) => {
  const mmss = `${String(Math.floor((left % 3600) / 60)).padStart(2, '0')}:${String(left % 60).padStart(2, '0')}`;
  return left >= 3600 ? `${Math.floor(left / 3600)}:${mmss}` : mmss;
};

/** High and low on screen, day separators and the time left in the candle. */
export function useChartAnnotations({ series, element, bars, version, barSeconds, live, format, settings }: {
  series: ISeriesApi<SeriesType> | null; element: RefObject<Element>;
  bars: readonly AnnotationBar[]; /** For a list that is changed in place. */ version?: number;
  /** Length of a candle, null for a day or longer. */ barSeconds: number | null;
  /** The market is trading, so the last candle is still growing. */ live: boolean;
  format: (price: number) => string; settings: ChartSettings;
}) {
  const appDark = useDarkClass();
  const primitive = useMemo(() => (series ? new AnnotationsPrimitive() : null), [series]);
  useEffect(() => {
    if (!series || !primitive) return;
    series.attachPrimitive(primitive);
    return () => { try { series.detachPrimitive(primitive); } catch { /* chart already removed */ } };
  }, [series, primitive]);

  const counting = settings.countdown && live && !!barSeconds && bars.length > 0;
  useEffect(() => {
    if (!primitive || !element.current) return;
    const theme = chartTheme(element.current);
    const { up, down } = chartColors(settings);
    const last = bars[bars.length - 1];
    const draw = () => primitive.set(bars, {
      highLow: settings.highLow, dayBreaks: settings.dayBreaks && !!barSeconds,
      countdown: counting && last ? clock(secondsToBarClose(last.time, barSeconds!, Date.now() / 1000)) : null,
      color: theme.strong, lineColor: theme.border, countdownColor: last && last.close < last.open ? down : up, format,
    });
    draw();
    if (!counting) return;
    const timer = window.setInterval(() => { if (!document.hidden) draw(); }, 1000);
    return () => window.clearInterval(timer);
  }, [primitive, element, bars, version, barSeconds, counting, format, settings, appDark]);
}
