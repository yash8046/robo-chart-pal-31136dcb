// Central catalog of every chart indicator available in the Indicators modal.
// UI reads from this; TradingChart renderer keys off `type`.

export type IndicatorCategory = 'Trend' | 'Momentum' | 'Volume' | 'Volatility' | 'Advanced';

export interface IndicatorParam {
  key: string;
  label: string;
  default: number;
  min?: number;
  max?: number;
  step?: number;
}

export interface IndicatorDef {
  type: string;            // unique key, used by renderer + storage
  label: string;           // full display name
  short: string;           // compact label (toolbar / active list)
  category: IndicatorCategory;
  pane: 'price' | 'separate'; // overlay on price scale, or its own bottom pane
  color: string;
  params: IndicatorParam[];
  desc?: string;
}

export const INDICATOR_LIBRARY: IndicatorDef[] = [
  // ── Trend ─────────────────────────────────────────────
  { type: 'sma', short: 'SMA', label: 'Simple Moving Average', category: 'Trend', pane: 'price', color: '#26c6da',
    params: [{ key: 'period', label: 'Length', default: 20, min: 2, max: 500, step: 1 }] },
  { type: 'ema', short: 'EMA', label: 'Exponential Moving Average', category: 'Trend', pane: 'price', color: '#f59e0b',
    params: [{ key: 'period', label: 'Length', default: 12, min: 2, max: 500, step: 1 }] },
  { type: 'wma', short: 'WMA', label: 'Weighted Moving Average', category: 'Trend', pane: 'price', color: '#a78bfa',
    params: [{ key: 'period', label: 'Length', default: 20, min: 2, max: 500, step: 1 }] },
  { type: 'hma', short: 'HMA', label: 'Hull Moving Average', category: 'Trend', pane: 'price', color: '#34d399',
    params: [{ key: 'period', label: 'Length', default: 20, min: 4, max: 500, step: 1 }] },
  { type: 'vwma', short: 'VWMA', label: 'Volume Weighted MA', category: 'Trend', pane: 'price', color: '#fb7185',
    params: [{ key: 'period', label: 'Length', default: 20, min: 2, max: 500, step: 1 }] },
  { type: 'supertrend', short: 'Supertrend', label: 'Supertrend', category: 'Trend', pane: 'price', color: '#22c55e',
    params: [
      { key: 'period', label: 'ATR Length', default: 10, min: 2, max: 100, step: 1 },
      { key: 'mult', label: 'Multiplier', default: 3, min: 0.5, max: 10, step: 0.5 },
    ] },
  { type: 'ichimoku', short: 'Ichimoku', label: 'Ichimoku Cloud', category: 'Trend', pane: 'price', color: '#06b6d4',
    params: [
      { key: 'tenkan', label: 'Tenkan', default: 9, min: 2, max: 60, step: 1 },
      { key: 'kijun', label: 'Kijun', default: 26, min: 2, max: 120, step: 1 },
      { key: 'senkouB', label: 'Senkou B', default: 52, min: 2, max: 240, step: 1 },
    ] },
  { type: 'psar', short: 'PSAR', label: 'Parabolic SAR', category: 'Trend', pane: 'price', color: '#fde047',
    params: [
      { key: 'step', label: 'Step', default: 0.02, min: 0.001, max: 0.5, step: 0.01 },
      { key: 'max', label: 'Max', default: 0.2, min: 0.05, max: 1, step: 0.05 },
    ] },

  // ── Momentum ──────────────────────────────────────────
  { type: 'rsi', short: 'RSI', label: 'Relative Strength Index', category: 'Momentum', pane: 'separate', color: '#8b5cf6',
    params: [{ key: 'period', label: 'Length', default: 14, min: 2, max: 100, step: 1 }] },
  { type: 'stochrsi', short: 'StochRSI', label: 'Stochastic RSI', category: 'Momentum', pane: 'separate', color: '#ec4899',
    params: [
      { key: 'rsi', label: 'RSI Length', default: 14, min: 2, max: 100, step: 1 },
      { key: 'stoch', label: 'Stoch Length', default: 14, min: 2, max: 100, step: 1 },
      { key: 'k', label: '%K Smooth', default: 3, min: 1, max: 50, step: 1 },
      { key: 'd', label: '%D Smooth', default: 3, min: 1, max: 50, step: 1 },
    ] },
  { type: 'macd', short: 'MACD', label: 'MACD', category: 'Momentum', pane: 'separate', color: '#22c55e',
    params: [
      { key: 'fast', label: 'Fast', default: 12, min: 2, max: 100, step: 1 },
      { key: 'slow', label: 'Slow', default: 26, min: 2, max: 200, step: 1 },
      { key: 'signal', label: 'Signal', default: 9, min: 1, max: 50, step: 1 },
    ] },
  { type: 'stoch', short: 'Stoch', label: 'Stochastic Oscillator', category: 'Momentum', pane: 'separate', color: '#f97316',
    params: [
      { key: 'period', label: 'Length', default: 14, min: 2, max: 100, step: 1 },
      { key: 'k', label: '%K Smooth', default: 3, min: 1, max: 50, step: 1 },
      { key: 'd', label: '%D Smooth', default: 3, min: 1, max: 50, step: 1 },
    ] },
  { type: 'cci', short: 'CCI', label: 'Commodity Channel Index', category: 'Momentum', pane: 'separate', color: '#14b8a6',
    params: [{ key: 'period', label: 'Length', default: 20, min: 2, max: 100, step: 1 }] },
  { type: 'momentum', short: 'MOM', label: 'Momentum', category: 'Momentum', pane: 'separate', color: '#60a5fa',
    params: [{ key: 'period', label: 'Length', default: 10, min: 1, max: 100, step: 1 }] },
  { type: 'roc', short: 'ROC', label: 'Rate of Change', category: 'Momentum', pane: 'separate', color: '#facc15',
    params: [{ key: 'period', label: 'Length', default: 12, min: 1, max: 100, step: 1 }] },
  { type: 'willr', short: '%R', label: 'Williams %R', category: 'Momentum', pane: 'separate', color: '#f43f5e',
    params: [{ key: 'period', label: 'Length', default: 14, min: 2, max: 100, step: 1 }] },

  // ── Volume ────────────────────────────────────────────
  { type: 'obv', short: 'OBV', label: 'On Balance Volume', category: 'Volume', pane: 'separate', color: '#a855f7',
    params: [] },
  { type: 'vwap', short: 'VWAP', label: 'Volume Weighted Avg Price', category: 'Volume', pane: 'price', color: '#ef4444',
    params: [] },
  { type: 'ad', short: 'A/D', label: 'Accumulation / Distribution', category: 'Volume', pane: 'separate', color: '#0ea5e9',
    params: [] },
  { type: 'mfi', short: 'MFI', label: 'Money Flow Index', category: 'Volume', pane: 'separate', color: '#10b981',
    params: [{ key: 'period', label: 'Length', default: 14, min: 2, max: 100, step: 1 }] },
  { type: 'cmf', short: 'CMF', label: 'Chaikin Money Flow', category: 'Volume', pane: 'separate', color: '#84cc16',
    params: [{ key: 'period', label: 'Length', default: 20, min: 2, max: 100, step: 1 }] },

  // ── Volatility ────────────────────────────────────────
  { type: 'bollinger', short: 'BB', label: 'Bollinger Bands', category: 'Volatility', pane: 'price', color: '#3b82f6',
    params: [
      { key: 'period', label: 'Length', default: 20, min: 2, max: 200, step: 1 },
      { key: 'mult', label: 'StdDev', default: 2, min: 0.5, max: 5, step: 0.1 },
    ] },
  { type: 'keltner', short: 'KC', label: 'Keltner Channels', category: 'Volatility', pane: 'price', color: '#0891b2',
    params: [
      { key: 'period', label: 'Length', default: 20, min: 2, max: 200, step: 1 },
      { key: 'mult', label: 'ATR Mult', default: 2, min: 0.5, max: 5, step: 0.1 },
    ] },
  { type: 'donchian', short: 'DC', label: 'Donchian Channels', category: 'Volatility', pane: 'price', color: '#d946ef',
    params: [{ key: 'period', label: 'Length', default: 20, min: 2, max: 200, step: 1 }] },
  { type: 'atr', short: 'ATR', label: 'Average True Range', category: 'Volatility', pane: 'separate', color: '#fbbf24',
    params: [{ key: 'period', label: 'Length', default: 14, min: 2, max: 100, step: 1 }] },

  // ── Advanced ──────────────────────────────────────────
  { type: 'adx', short: 'ADX', label: 'ADX / DMI', category: 'Advanced', pane: 'separate', color: '#fb923c',
    params: [{ key: 'period', label: 'Length', default: 14, min: 2, max: 100, step: 1 }] },
  { type: 'aroon', short: 'Aroon', label: 'Aroon', category: 'Advanced', pane: 'separate', color: '#22d3ee',
    params: [{ key: 'period', label: 'Length', default: 14, min: 2, max: 100, step: 1 }] },
  { type: 'pivots', short: 'Pivots', label: 'Pivot Points (Daily)', category: 'Advanced', pane: 'price', color: '#94a3b8',
    params: [] },
  { type: 'linreg', short: 'LinReg', label: 'Linear Regression', category: 'Advanced', pane: 'price', color: '#c084fc',
    params: [{ key: 'period', label: 'Length', default: 20, min: 2, max: 200, step: 1 }] },
  { type: 'stddev', short: 'StdDev', label: 'Standard Deviation', category: 'Advanced', pane: 'separate', color: '#94a3b8',
    params: [{ key: 'period', label: 'Length', default: 20, min: 2, max: 200, step: 1 }] },
  { type: 'elderray', short: 'Elder', label: 'Elder Ray Index', category: 'Advanced', pane: 'separate', color: '#fde68a',
    params: [{ key: 'period', label: 'EMA Length', default: 13, min: 2, max: 100, step: 1 }] },
];

export const INDICATOR_INDEX: Record<string, IndicatorDef> = Object.fromEntries(
  INDICATOR_LIBRARY.map(i => [i.type, i])
);

export const CATEGORIES: IndicatorCategory[] = ['Trend', 'Momentum', 'Volume', 'Volatility', 'Advanced'];

export function defaultParamsFor(type: string): Record<string, number> {
  const def = INDICATOR_INDEX[type];
  if (!def) return {};
  return Object.fromEntries(def.params.map(p => [p.key, p.default]));
}
