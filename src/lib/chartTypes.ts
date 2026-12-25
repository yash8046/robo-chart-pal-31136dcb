// Shared price visualizations. Source OHLC/time remains untouched for overlays.
// Pure helpers — no React deps. Used by TradingChart + CryptoChart.

import {
  CandlestickSeries, BarSeries, LineSeries, AreaSeries, BaselineSeries, HistogramSeries,
  type IChartApi, type ISeriesApi,
} from 'lightweight-charts';
import { KagiPrimitive, type KagiSegment } from './chartPrimitives/kagiPrimitive';
import { chartColors, chartSettings, withAlpha } from './chartSettings';

export type ChartType =
  | 'candles' | 'hollow' | 'heikin' | 'bars'
  | 'line' | 'area' | 'baseline' | 'renko' | 'columns' | 'kagi' | 'range';

export interface ChartTypeDef { value: ChartType; label: string; short: string; icon: string; }

export const CHART_TYPES: ChartTypeDef[] = [
  { value: 'candles',  label: 'Candles',         short: 'Candle',   icon: '▮' },
  { value: 'hollow',   label: 'Hollow Candles',  short: 'Hollow',   icon: '▯' },
  { value: 'heikin',   label: 'Heikin Ashi',     short: 'HA',       icon: 'HA' },
  { value: 'bars',     label: 'Bars (OHLC)',     short: 'Bars',     icon: '⊢' },
  { value: 'line',     label: 'Line',            short: 'Line',     icon: '∿' },
  { value: 'area',     label: 'Area',            short: 'Area',     icon: '◢' },
  { value: 'baseline', label: 'Baseline',        short: 'Base',     icon: '⎯' },
  { value: 'renko',    label: 'Renko',           short: 'Renko',    icon: '◰' },
  { value: 'columns',  label: 'Columns',         short: 'Cols',     icon: '▥' },
  { value: 'kagi',     label: 'Kagi',            short: 'Kagi',     icon: '┓' },
  { value: 'range',    label: 'Range bars',      short: 'Range',    icon: '▭' },
];

const STORAGE_KEY = 'algoinsight:chartType';
export const loadChartType = (): ChartType => {
  if (typeof localStorage === 'undefined') return 'candles';
  try {
    const v = localStorage.getItem(STORAGE_KEY) as ChartType | null;
    return v && CHART_TYPES.some(t => t.value === v) ? v : 'candles';
  } catch { return 'candles'; }
};
export const saveChartType = (t: ChartType) => {
  try { localStorage.setItem(STORAGE_KEY, t); } catch {}
};

export const isScalarChartType = (t: ChartType) =>
  t === 'line' || t === 'area' || t === 'baseline' || t === 'columns' || t === 'kagi';

type Bar = { time: any; open: number; high: number; low: number; close: number };

export interface KagiSettings { mode: 'amount' | 'percent' | 'atr'; reversal: number; atrPeriod: number; }
const KAGI_KEY = 'algoinsight:kagi';
export const DEFAULT_KAGI: KagiSettings = { mode: 'percent', reversal: 1, atrPeriod: 14 };
export function loadKagiSettings(): KagiSettings {
  try {
    const value = JSON.parse(localStorage.getItem(KAGI_KEY) ?? 'null');
    if (value && ['amount', 'percent', 'atr'].includes(value.mode) && Number.isFinite(value.reversal) && value.reversal > 0 && Number.isInteger(value.atrPeriod) && value.atrPeriod > 0) return value;
  } catch {}
  return { ...DEFAULT_KAGI };
}
export function saveKagiSettings(settings: KagiSettings) {
  try { localStorage.setItem(KAGI_KEY, JSON.stringify(settings)); } catch {}
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('chart:kagi-settings'));
}

function priceColors() {
  const { up, down } = chartColors();
  return { gain: up, loss: down };
}
export function toColumns(candles: Bar[], colors = priceColors()) {
  return candles.map(c => ({ time: c.time, value: c.close, color: c.close >= c.open ? colors.gain : colors.loss }));
}

/** Close-based Kagi. Reversals form shoulders/waists; only a break of the
 * previous shoulder/waist changes thickness, not every direction change.
 * ATR uses Wilder smoothing and only bars available at that point in time. */
export function toKagi(candles: Bar[], settings: KagiSettings = DEFAULT_KAGI): KagiSegment[] {
  const first = candles[0];
  if (!first || !Number.isFinite(settings.reversal) || settings.reversal <= 0) return [];
  const segments: KagiSegment[] = [];
  let direction = 0;
  let extreme = first.close;
  let columnTime = first.time;
  let yang = false;
  let shoulder = Infinity;
  let waist = -Infinity;
  let atr = 0;
  const period = Math.max(1, Math.floor(settings.atrPeriod));
  const vertical = (from: number, to: number, time: any) => {
    const threshold = to > from ? shoulder : waist;
    const changes = to > from ? !yang && to > shoulder : yang && to < waist;
    if (changes) {
      if (threshold > Math.min(from, to) && threshold < Math.max(from, to)) {
        segments.push({ from: { time, price: from }, to: { time, price: threshold }, yang });
        from = threshold;
      }
      yang = to > from;
    }
    segments.push({ from: { time, price: from }, to: { time, price: to }, yang });
  };
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    const prevClose = candles[Math.max(0, i - 1)].close;
    const tr = Math.max(c.high - c.low, Math.abs(c.high - prevClose), Math.abs(c.low - prevClose));
    atr = i < period ? (atr * i + tr) / (i + 1) : (atr * (period - 1) + tr) / period;
    if (i === 0 || !Number.isFinite(c.close)) continue;
    const reversal = settings.mode === 'amount' ? settings.reversal
      : settings.mode === 'percent' ? Math.abs(extreme) * settings.reversal / 100
      : atr * settings.reversal;
    if (!(reversal > 0)) continue;
    if (!direction) {
      if (Math.abs(c.close - extreme) < reversal) continue;
      direction = c.close > extreme ? 1 : -1;
      yang = direction > 0;
      vertical(extreme, c.close, columnTime);
      extreme = c.close;
    } else if ((direction > 0 && c.close > extreme) || (direction < 0 && c.close < extreme)) {
      vertical(extreme, c.close, columnTime);
      extreme = c.close;
    } else if ((direction > 0 && extreme - c.close >= reversal) || (direction < 0 && c.close - extreme >= reversal)) {
      if (direction > 0) shoulder = extreme; else waist = extreme;
      segments.push({ from: { time: columnTime, price: extreme }, to: { time: c.time, price: extreme }, yang });
      columnTime = c.time;
      direction = -direction;
      vertical(extreme, c.close, columnTime);
      extreme = c.close;
    }
  }
  return segments;
}

const kagiSeries = new WeakMap<ISeriesApi<any>, { thin: ISeriesApi<any>; primitive: KagiPrimitive; chart: IChartApi; unlisten: () => void }>();
const chartKagiSeries = new WeakMap<IChartApi, Set<ISeriesApi<any>>>();
export function disposePriceSeries(chart: IChartApi) {
  for (const series of chartKagiSeries.get(chart) ?? []) {
    kagiSeries.get(series)?.unlisten();
    kagiSeries.delete(series);
    kagiInputs.delete(series);
  }
  chartKagiSeries.delete(chart);
}
export function removePriceSeries(chart: IChartApi, series: ISeriesApi<any>) {
  const companion = kagiSeries.get(series);
  if (companion) {
    companion.unlisten();
    series.detachPrimitive(companion.primitive);
    chart.removeSeries(companion.thin);
    kagiSeries.delete(series);
    kagiInputs.delete(series);
    chartKagiSeries.get(chart)?.delete(series);
  }
  chart.removeSeries(series);
}

// ---------- Heikin Ashi ----------
export function toHeikinAshi<T extends Bar>(candles: T[]): T[] {
  if (!candles.length) return [];
  const out: T[] = [];
  let prevOpen = candles[0].open;
  let prevClose = candles[0].close;
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    const haClose = (c.open + c.high + c.low + c.close) / 4;
    const haOpen = i === 0 ? (c.open + c.close) / 2 : (prevOpen + prevClose) / 2;
    const haHigh = Math.max(c.high, haOpen, haClose);
    const haLow  = Math.min(c.low,  haOpen, haClose);
    out.push({ ...c, open: haOpen, high: haHigh, low: haLow, close: haClose });
    prevOpen = haOpen; prevClose = haClose;
  }
  return out;
}

// ---------- Renko (traditional, fixed brick size auto = 0.5% of mean) ----------
export function toRenko(candles: Bar[], brickSize?: number): Bar[] {
  if (!candles.length) return [];
  const mean = candles.reduce((s, c) => s + c.close, 0) / candles.length;
  const size = brickSize && brickSize > 0 ? brickSize : Math.max(mean * 0.005, 0.0001);
  const bricks: Bar[] = [];
  let lastClose = candles[0].close;
  for (const c of candles) {
    while (c.high >= lastClose + size) {
      const o = lastClose, cl = lastClose + size;
      bricks.push({ time: c.time, open: o, high: cl, low: o, close: cl });
      lastClose = cl;
    }
    while (c.low <= lastClose - size) {
      const o = lastClose, cl = lastClose - size;
      bricks.push({ time: c.time, open: o, high: o, low: cl, close: cl });
      lastClose = cl;
    }
  }
  // Bricks may share timestamps — lightweight-charts requires strictly ascending. Offset by 1s.
  for (let i = 1; i < bricks.length; i++) {
    const prev = bricks[i - 1].time, cur = bricks[i].time;
    if (typeof prev === 'number' && typeof cur === 'number' && cur <= prev) {
      bricks[i].time = prev + 1;
    }
  }
  return bricks;
}

// ---------- Range bars (each bar closes after a fixed price move R; auto = 0.5% of mean) ----------
export function toRangeBars(candles: Bar[], rangeSize?: number): Bar[] {
  if (!candles.length) return [];
  const mean = candles.reduce((s, c) => s + c.close, 0) / candles.length;
  const R = rangeSize && rangeSize > 0 ? rangeSize : Math.max(mean * 0.005, 0.0001);
  const out: Bar[] = [];
  let open = candles[0].close;
  for (const c of candles) {
    // Bridge the move from the running open to this candle's close in fixed R steps.
    while (Math.abs(c.close - open) >= R) {
      const up = c.close > open;
      const close = up ? open + R : open - R;
      out.push({ time: c.time, open, high: up ? close : open, low: up ? open : close, close });
      open = close;
    }
  }
  // Bars may share a candle's timestamp — lightweight-charts needs strictly ascending times.
  for (let i = 1; i < out.length; i++) {
    const prev = out[i - 1].time, cur = out[i].time;
    if (typeof prev === 'number' && typeof cur === 'number' && cur <= prev) {
      out[i].time = prev + 1;
    }
  }
  return out;
}

export function transformCandles(candles: Bar[], type: ChartType): Bar[] {
  switch (type) {
    case 'heikin': return toHeikinAshi(candles);
    case 'renko':  return toRenko(candles);
    case 'range':  return toRangeBars(candles);
    default:       return candles;
  }
}

export function toScalarSeries(candles: Bar[]): { time: any; value: number }[] {
  return candles.map(c => ({ time: c.time, value: c.close }));
}

// ---------- Series factory ----------
/** Look of the price series, from the chart settings. */
export function priceSeriesOptions(type: ChartType): Record<string, unknown> {
  const s = chartSettings();
  const { up, down } = chartColors(s);
  const common = { priceLineVisible: s.priceLine, lastValueVisible: s.priceLabel };
  switch (type) {
    case 'columns':
    case 'kagi':
      return { ...common, color: up };
    case 'bars':
      return { ...common, upColor: up, downColor: down, thinBars: false };
    case 'line':
      return { ...common, color: up, lineWidth: 2 };
    case 'area':
      return { ...common, lineColor: up, topColor: withAlpha(up, 0.35), bottomColor: withAlpha(up, 0.02), lineWidth: 2 };
    case 'baseline':
      return {
        ...common,
        topLineColor: up, topFillColor1: withAlpha(up, 0.28), topFillColor2: withAlpha(up, 0.04),
        bottomLineColor: down, bottomFillColor1: withAlpha(down, 0.04), bottomFillColor2: withAlpha(down, 0.28),
      };
    default: {
      const hollow = type === 'hollow';
      return {
        ...common,
        upColor: hollow ? 'rgba(0,0,0,0)' : up, downColor: down,
        // A hollow candle is only its outline.
        borderVisible: hollow || s.borders, borderUpColor: up, borderDownColor: down,
        wickVisible: s.wicks, wickUpColor: up, wickDownColor: down,
      };
    }
  }
}

/** Gives an existing series the look of the current settings. Its data stays. */
export function restylePriceSeries(series: ISeriesApi<any>, type: ChartType) {
  const { color: _color, ...rest } = priceSeriesOptions(type);
  // Kagi draws itself; its colours come with the data.
  series.applyOptions(type === 'kagi' ? rest : { ...rest, ...(_color ? { color: _color } : {}) });
}

export function addPriceSeries(chart: IChartApi, type: ChartType): ISeriesApi<any> {
  const options = priceSeriesOptions(type) as any;
  switch (type) {
    case 'columns':
      return chart.addSeries(HistogramSeries, { ...options, priceFormat: { type: 'price' }, priceScaleId: 'right' });
    case 'kagi': {
      const colors = priceColors();
      // Two shared-scale line series provide source-time lookup and autoscale.
      // A primitive draws exact verticals/shoulders without invented timestamps.
      const thick = chart.addSeries(LineSeries, { ...options, lineWidth: 3, lineVisible: false, crosshairMarkerVisible: false });
      const thin = chart.addSeries(LineSeries, { color: colors.loss, lineWidth: 1, lineVisible: false, lastValueVisible: false, priceLineVisible: false, crosshairMarkerVisible: false });
      const primitive = new KagiPrimitive();
      thick.attachPrimitive(primitive);
      let bars: Bar[] = [];
      const refresh = () => applyPriceData(thick, bars, 'kagi');
      if (typeof window !== 'undefined') window.addEventListener('chart:kagi-settings', refresh);
      // Cache input for settings changes without touching the owning chart.
      kagiSeries.set(thick, { thin, primitive, chart, unlisten: () => {
        window.removeEventListener('chart:kagi-settings', refresh);
        bars = [];
      } });
      kagiInputs.set(thick, value => { bars = value; });
      const owned = chartKagiSeries.get(chart) ?? new Set<ISeriesApi<any>>();
      owned.add(thick); chartKagiSeries.set(chart, owned);
      return thick;
    }
    case 'bars':
      return chart.addSeries(BarSeries, options);
    case 'line':
      return chart.addSeries(LineSeries, options);
    case 'area':
      return chart.addSeries(AreaSeries, options);
    case 'baseline':
      return chart.addSeries(BaselineSeries, { ...options, baseValue: { type: 'price', price: 0 } });
    default:
      return chart.addSeries(CandlestickSeries, options);
  }
}

// Apply data to a series created via addPriceSeries.
const kagiInputs = new WeakMap<ISeriesApi<any>, (bars: Bar[]) => void>();
export function applyPriceData(
  series: ISeriesApi<any>,
  candles: Bar[],
  type: ChartType,
) {
  if (type === 'columns') { series.setData(toColumns(candles)); return; }
  if (type === 'kagi') {
    const companion = kagiSeries.get(series);
    if (!companion) return;
    kagiInputs.get(series)?.(candles);
    const colors = priceColors();
    series.setData(toScalarSeries(candles));
    companion.thin.setData(toScalarSeries(candles));
    series.applyOptions({ color: colors.gain });
    companion.thin.applyOptions({ color: colors.loss });
    companion.primitive.setData(toKagi(candles, loadKagiSettings()), colors.gain, colors.loss);
    return;
  }
  const data = transformCandles(candles, type);
  if (isScalarChartType(type)) {
    series.setData(toScalarSeries(data) as any);
    if (type === 'baseline' && data.length) {
      // Baseline pivots around first close so up/down regions render distinctly.
      try { (series as any).applyOptions({ baseValue: { type: 'price', price: data[0].close } }); } catch {}
    }
  } else {
    series.setData(data as any);
  }
}
