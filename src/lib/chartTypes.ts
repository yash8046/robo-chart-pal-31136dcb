// Chart visualization types (Candles, Heikin Ashi, Hollow, Bars, Line, Area, Baseline, Renko).
// Pure helpers — no React deps. Used by TradingChart + CryptoChart.

import {
  CandlestickSeries, BarSeries, LineSeries, AreaSeries, BaselineSeries,
  type IChartApi, type ISeriesApi,
} from 'lightweight-charts';

export type ChartType =
  | 'candles' | 'hollow' | 'heikin' | 'bars'
  | 'line' | 'area' | 'baseline' | 'renko';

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
  t === 'line' || t === 'area' || t === 'baseline';

type Bar = { time: any; open: number; high: number; low: number; close: number };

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

export function transformCandles(candles: Bar[], type: ChartType): Bar[] {
  switch (type) {
    case 'heikin': return toHeikinAshi(candles);
    case 'renko':  return toRenko(candles);
    default:       return candles;
  }
}

export function toScalarSeries(candles: Bar[]): { time: any; value: number }[] {
  return candles.map(c => ({ time: c.time, value: c.close }));
}

// ---------- Series factory ----------
export function addPriceSeries(chart: IChartApi, type: ChartType): ISeriesApi<any> {
  switch (type) {
    case 'bars':
      return chart.addSeries(BarSeries, {
        upColor: '#00E6A8', downColor: '#FF6B7A', thinBars: false,
      } as any);
    case 'line':
      return chart.addSeries(LineSeries, { color: '#00E6A8', lineWidth: 2 } as any);
    case 'area':
      return chart.addSeries(AreaSeries, {
        lineColor: '#00E6A8',
        topColor: 'rgba(0, 230, 168, 0.35)',
        bottomColor: 'rgba(0, 230, 168, 0.02)',
        lineWidth: 2,
      } as any);
    case 'baseline':
      return chart.addSeries(BaselineSeries, {
        baseValue: { type: 'price', price: 0 },
        topLineColor: '#00E6A8',
        topFillColor1: 'rgba(0,230,168,0.28)',
        topFillColor2: 'rgba(0,230,168,0.04)',
        bottomLineColor: '#FF6B7A',
        bottomFillColor1: 'rgba(255,107,122,0.04)',
        bottomFillColor2: 'rgba(255,107,122,0.28)',
      } as any);
    case 'hollow':
      return chart.addSeries(CandlestickSeries, {
        upColor: 'rgba(0,0,0,0)',          // hollow up body
        downColor: '#FF6B7A',
        borderUpColor: '#00E6A8',
        borderDownColor: '#FF6B7A',
        wickUpColor: '#00E6A8',
        wickDownColor: '#FF6B7A',
      } as any);
    case 'heikin':
    case 'renko':
    case 'candles':
    default:
      return chart.addSeries(CandlestickSeries, {
        upColor: '#00E6A8', downColor: '#FF6B7A',
        borderUpColor: '#00E6A8', borderDownColor: '#FF6B7A',
        wickUpColor: 'rgba(0, 230, 168, 0.85)', wickDownColor: 'rgba(255, 107, 122, 0.85)',
      } as any);
  }
}

// Apply data to a series created via addPriceSeries.
export function applyPriceData(
  series: ISeriesApi<any>,
  candles: Bar[],
  type: ChartType,
) {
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
