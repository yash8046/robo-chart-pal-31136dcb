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

  // ── v2 Expansion: More MAs ────────────────────────────
  { type: 'dema', short: 'DEMA', label: 'Double EMA', category: 'Trend', pane: 'price', color: '#f97316',
    params: [{ key: 'period', label: 'Length', default: 20, min: 2, max: 500, step: 1 }] },
  { type: 'tema', short: 'TEMA', label: 'Triple EMA', category: 'Trend', pane: 'price', color: '#fb923c',
    params: [{ key: 'period', label: 'Length', default: 20, min: 2, max: 500, step: 1 }] },
  { type: 'alma', short: 'ALMA', label: 'Arnaud Legoux MA', category: 'Trend', pane: 'price', color: '#c084fc',
    params: [
      { key: 'period', label: 'Length', default: 21, min: 2, max: 500, step: 1 },
      { key: 'offset', label: 'Offset', default: 0.85, min: 0, max: 1, step: 0.05 },
      { key: 'sigma', label: 'Sigma', default: 6, min: 1, max: 20, step: 1 },
    ] },
  { type: 'kama', short: 'KAMA', label: 'Kaufman Adaptive MA', category: 'Trend', pane: 'price', color: '#10b981',
    params: [
      { key: 'period', label: 'Length', default: 10, min: 2, max: 100, step: 1 },
      { key: 'fast', label: 'Fast', default: 2, min: 1, max: 30, step: 1 },
      { key: 'slow', label: 'Slow', default: 30, min: 2, max: 100, step: 1 },
    ] },
  { type: 'zlema', short: 'ZLEMA', label: 'Zero-Lag EMA', category: 'Trend', pane: 'price', color: '#06b6d4',
    params: [{ key: 'period', label: 'Length', default: 20, min: 2, max: 500, step: 1 }] },
  { type: 't3', short: 'T3', label: 'Tillson T3', category: 'Trend', pane: 'price', color: '#a855f7',
    params: [
      { key: 'period', label: 'Length', default: 5, min: 2, max: 100, step: 1 },
      { key: 'factor', label: 'Factor', default: 0.7, min: 0, max: 1, step: 0.05 },
    ] },
  { type: 'smma', short: 'SMMA', label: 'Smoothed MA (RMA)', category: 'Trend', pane: 'price', color: '#eab308',
    params: [{ key: 'period', label: 'Length', default: 14, min: 2, max: 500, step: 1 }] },
  { type: 'lsma', short: 'LSMA', label: 'Least Squares MA', category: 'Trend', pane: 'price', color: '#84cc16',
    params: [
      { key: 'period', label: 'Length', default: 25, min: 2, max: 500, step: 1 },
      { key: 'offset', label: 'Offset', default: 0, min: -50, max: 50, step: 1 },
    ] },
  { type: 'mcginley', short: 'McGinley', label: 'McGinley Dynamic', category: 'Trend', pane: 'price', color: '#0ea5e9',
    params: [{ key: 'period', label: 'Length', default: 14, min: 2, max: 200, step: 1 }] },
  { type: 'gmma', short: 'GMMA', label: 'Guppy Multiple MA', category: 'Trend', pane: 'price', color: '#22c55e',
    params: [] },
  { type: 'halftrend', short: 'HalfTrend', label: 'HalfTrend', category: 'Trend', pane: 'price', color: '#14b8a6',
    params: [{ key: 'amp', label: 'Amplitude', default: 2, min: 1, max: 20, step: 1 }] },
  { type: 'ssl', short: 'SSL', label: 'SSL Channel', category: 'Trend', pane: 'price', color: '#f59e0b',
    params: [{ key: 'period', label: 'Length', default: 10, min: 2, max: 200, step: 1 }] },

  // ── v2 Expansion: Volatility / Bands ──────────────────
  { type: 'bb_pctb', short: 'BB %B', label: 'Bollinger %B', category: 'Volatility', pane: 'separate', color: '#3b82f6',
    params: [
      { key: 'period', label: 'Length', default: 20, min: 2, max: 200, step: 1 },
      { key: 'mult', label: 'StdDev', default: 2, min: 0.5, max: 5, step: 0.1 },
    ] },
  { type: 'bb_width', short: 'BBW', label: 'Bollinger Bandwidth', category: 'Volatility', pane: 'separate', color: '#60a5fa',
    params: [
      { key: 'period', label: 'Length', default: 20, min: 2, max: 200, step: 1 },
      { key: 'mult', label: 'StdDev', default: 2, min: 0.5, max: 5, step: 0.1 },
    ] },
  { type: 'chandelier', short: 'CE', label: 'Chandelier Exit', category: 'Volatility', pane: 'price', color: '#facc15',
    params: [
      { key: 'period', label: 'Length', default: 22, min: 2, max: 100, step: 1 },
      { key: 'mult', label: 'ATR Mult', default: 3, min: 0.5, max: 10, step: 0.5 },
    ] },
  { type: 'starc', short: 'STARC', label: 'STARC Bands', category: 'Volatility', pane: 'price', color: '#0891b2',
    params: [
      { key: 'period', label: 'Length', default: 15, min: 2, max: 200, step: 1 },
      { key: 'mult', label: 'ATR Mult', default: 2, min: 0.5, max: 5, step: 0.1 },
    ] },
  { type: 'hv', short: 'HV', label: 'Historical Volatility', category: 'Volatility', pane: 'separate', color: '#fbbf24',
    params: [{ key: 'period', label: 'Length', default: 20, min: 2, max: 200, step: 1 }] },
  { type: 'choppiness', short: 'CHOP', label: 'Choppiness Index', category: 'Volatility', pane: 'separate', color: '#fb923c',
    params: [{ key: 'period', label: 'Length', default: 14, min: 2, max: 100, step: 1 }] },
  { type: 'ulcer', short: 'UI', label: 'Ulcer Index', category: 'Volatility', pane: 'separate', color: '#f43f5e',
    params: [{ key: 'period', label: 'Length', default: 14, min: 2, max: 100, step: 1 }] },
  { type: 'rvi', short: 'RVI', label: 'Relative Volatility Index', category: 'Volatility', pane: 'separate', color: '#ec4899',
    params: [{ key: 'period', label: 'Length', default: 10, min: 2, max: 100, step: 1 }] },

  // ── v2 Expansion: Pivots ──────────────────────────────
  { type: 'camarilla', short: 'Camarilla', label: 'Pivots — Camarilla', category: 'Advanced', pane: 'price', color: '#94a3b8',
    params: [] },
  { type: 'woodie', short: 'Woodie', label: 'Pivots — Woodie', category: 'Advanced', pane: 'price', color: '#cbd5e1',
    params: [] },

  // ── v2 Expansion: Momentum ────────────────────────────
  { type: 'tsi', short: 'TSI', label: 'True Strength Index', category: 'Momentum', pane: 'separate', color: '#8b5cf6',
    params: [
      { key: 'long', label: 'Long', default: 25, min: 2, max: 100, step: 1 },
      { key: 'short', label: 'Short', default: 13, min: 2, max: 100, step: 1 },
    ] },
  { type: 'fisher', short: 'Fisher', label: 'Fisher Transform', category: 'Momentum', pane: 'separate', color: '#06b6d4',
    params: [{ key: 'period', label: 'Length', default: 9, min: 2, max: 100, step: 1 }] },
  { type: 'ao', short: 'AO', label: 'Awesome Oscillator', category: 'Momentum', pane: 'separate', color: '#22c55e',
    params: [] },
  { type: 'ac', short: 'AC', label: 'Accelerator Oscillator', category: 'Momentum', pane: 'separate', color: '#16a34a',
    params: [] },
  { type: 'coppock', short: 'Coppock', label: 'Coppock Curve', category: 'Momentum', pane: 'separate', color: '#a855f7',
    params: [
      { key: 'roc1', label: 'ROC 1', default: 14, min: 2, max: 100, step: 1 },
      { key: 'roc2', label: 'ROC 2', default: 11, min: 2, max: 100, step: 1 },
      { key: 'wma', label: 'WMA', default: 10, min: 2, max: 100, step: 1 },
    ] },
  { type: 'dpo', short: 'DPO', label: 'Detrended Price Osc', category: 'Momentum', pane: 'separate', color: '#fb7185',
    params: [{ key: 'period', label: 'Length', default: 20, min: 2, max: 200, step: 1 }] },
  { type: 'trix', short: 'TRIX', label: 'TRIX', category: 'Momentum', pane: 'separate', color: '#facc15',
    params: [{ key: 'period', label: 'Length', default: 15, min: 2, max: 100, step: 1 }] },
  { type: 'ppo', short: 'PPO', label: 'Percentage Price Osc', category: 'Momentum', pane: 'separate', color: '#34d399',
    params: [
      { key: 'fast', label: 'Fast', default: 12, min: 2, max: 100, step: 1 },
      { key: 'slow', label: 'Slow', default: 26, min: 2, max: 200, step: 1 },
      { key: 'signal', label: 'Signal', default: 9, min: 1, max: 50, step: 1 },
    ] },
  { type: 'ultosc', short: 'UO', label: 'Ultimate Oscillator', category: 'Momentum', pane: 'separate', color: '#f59e0b',
    params: [
      { key: 'p1', label: 'Fast', default: 7, min: 2, max: 50, step: 1 },
      { key: 'p2', label: 'Mid', default: 14, min: 2, max: 100, step: 1 },
      { key: 'p3', label: 'Slow', default: 28, min: 2, max: 200, step: 1 },
    ] },
  { type: 'cmo', short: 'CMO', label: 'Chande Momentum Osc', category: 'Momentum', pane: 'separate', color: '#ef4444',
    params: [{ key: 'period', label: 'Length', default: 14, min: 2, max: 100, step: 1 }] },

  // ── v2 Expansion: Volume ──────────────────────────────
  { type: 'force', short: 'Force', label: 'Elder Force Index', category: 'Volume', pane: 'separate', color: '#22c55e',
    params: [{ key: 'period', label: 'Length', default: 13, min: 2, max: 100, step: 1 }] },
  { type: 'emv', short: 'EMV', label: 'Ease of Movement', category: 'Volume', pane: 'separate', color: '#0ea5e9',
    params: [{ key: 'period', label: 'Length', default: 14, min: 2, max: 100, step: 1 }] },
  { type: 'klinger', short: 'KVO', label: 'Klinger Volume Osc', category: 'Volume', pane: 'separate', color: '#d946ef',
    params: [
      { key: 'fast', label: 'Fast', default: 34, min: 2, max: 100, step: 1 },
      { key: 'slow', label: 'Slow', default: 55, min: 2, max: 200, step: 1 },
      { key: 'signal', label: 'Signal', default: 13, min: 1, max: 50, step: 1 },
    ] },
  { type: 'pvt', short: 'PVT', label: 'Price Volume Trend', category: 'Volume', pane: 'separate', color: '#84cc16',
    params: [] },
  { type: 'vosc', short: 'VolOsc', label: 'Volume Oscillator', category: 'Volume', pane: 'separate', color: '#14b8a6',
    params: [
      { key: 'fast', label: 'Fast', default: 5, min: 2, max: 100, step: 1 },
      { key: 'slow', label: 'Slow', default: 10, min: 2, max: 200, step: 1 },
    ] },

  // ── v2 Expansion: Statistical ─────────────────────────
  { type: 'zscore', short: 'Z', label: 'Z-Score', category: 'Advanced', pane: 'separate', color: '#a78bfa',
    params: [{ key: 'period', label: 'Length', default: 20, min: 2, max: 200, step: 1 }] },

  // ── v3 Expansion: Trend ──────────────────────────────
  { type: 'vortex', short: 'VI', label: 'Vortex Indicator', category: 'Trend', pane: 'separate', color: '#22c55e',
    params: [{ key: 'period', label: 'Length', default: 14, min: 2, max: 100, step: 1 }] },
  { type: 'kst', short: 'KST', label: 'Know Sure Thing', category: 'Momentum', pane: 'separate', color: '#a855f7',
    params: [] },
  { type: 'stc', short: 'STC', label: 'Schaff Trend Cycle', category: 'Momentum', pane: 'separate', color: '#06b6d4',
    params: [
      { key: 'fast', label: 'Fast', default: 23, min: 2, max: 100, step: 1 },
      { key: 'slow', label: 'Slow', default: 50, min: 2, max: 200, step: 1 },
      { key: 'cycle', label: 'Cycle', default: 10, min: 2, max: 50, step: 1 },
    ] },
  { type: 'tii', short: 'TII', label: 'Trend Intensity Index', category: 'Trend', pane: 'separate', color: '#f59e0b',
    params: [{ key: 'period', label: 'Length', default: 30, min: 2, max: 200, step: 1 }] },
  { type: 'alligator', short: 'Gator', label: 'Williams Alligator', category: 'Trend', pane: 'price', color: '#22c55e',
    params: [] },
  { type: 'rainbow', short: 'Rainbow', label: 'Rainbow MA (10)', category: 'Trend', pane: 'price', color: '#a855f7',
    params: [] },

  // ── v3 Expansion: Volatility ─────────────────────────
  { type: 'mass', short: 'MI', label: 'Mass Index', category: 'Volatility', pane: 'separate', color: '#fb923c',
    params: [{ key: 'period', label: 'Length', default: 25, min: 2, max: 100, step: 1 }] },
  { type: 'natr', short: 'NATR', label: 'Normalized ATR', category: 'Volatility', pane: 'separate', color: '#fbbf24',
    params: [{ key: 'period', label: 'Length', default: 14, min: 2, max: 100, step: 1 }] },
  { type: 'tr', short: 'TR', label: 'True Range', category: 'Volatility', pane: 'separate', color: '#facc15',
    params: [] },

  // ── v3 Expansion: Momentum ───────────────────────────
  { type: 'bop', short: 'BOP', label: 'Balance of Power', category: 'Momentum', pane: 'separate', color: '#34d399',
    params: [] },
  { type: 'crsi', short: 'CRSI', label: 'Connors RSI', category: 'Momentum', pane: 'separate', color: '#8b5cf6',
    params: [] },
  { type: 'smi', short: 'SMI', label: 'Stochastic Momentum Idx', category: 'Momentum', pane: 'separate', color: '#ec4899',
    params: [
      { key: 'period', label: 'Length', default: 10, min: 2, max: 100, step: 1 },
      { key: 'smooth1', label: 'Smooth 1', default: 3, min: 1, max: 50, step: 1 },
      { key: 'smooth2', label: 'Smooth 2', default: 3, min: 1, max: 50, step: 1 },
    ] },
  { type: 'disparity', short: 'DI', label: 'Disparity Index', category: 'Momentum', pane: 'separate', color: '#60a5fa',
    params: [{ key: 'period', label: 'Length', default: 14, min: 2, max: 200, step: 1 }] },
  { type: 'kdj', short: 'KDJ', label: 'KDJ', category: 'Momentum', pane: 'separate', color: '#f97316',
    params: [
      { key: 'period', label: 'Length', default: 9, min: 2, max: 100, step: 1 },
      { key: 'k', label: '%K Smooth', default: 3, min: 1, max: 50, step: 1 },
      { key: 'd', label: '%D Smooth', default: 3, min: 1, max: 50, step: 1 },
    ] },

  // ── v3 Expansion: Volume ─────────────────────────────
  { type: 'nvi', short: 'NVI', label: 'Negative Volume Index', category: 'Volume', pane: 'separate', color: '#ef4444',
    params: [] },
  { type: 'pvi', short: 'PVI', label: 'Positive Volume Index', category: 'Volume', pane: 'separate', color: '#22c55e',
    params: [] },
  { type: 'twiggs', short: 'TMF', label: 'Twiggs Money Flow', category: 'Volume', pane: 'separate', color: '#10b981',
    params: [{ key: 'period', label: 'Length', default: 21, min: 2, max: 200, step: 1 }] },
  { type: 'vroc', short: 'VROC', label: 'Volume Rate of Change', category: 'Volume', pane: 'separate', color: '#0ea5e9',
    params: [{ key: 'period', label: 'Length', default: 14, min: 2, max: 200, step: 1 }] },

  // ── v3 Expansion: Price Transforms ───────────────────
  { type: 'median', short: 'Median', label: 'Median Price (HL/2)', category: 'Advanced', pane: 'price', color: '#94a3b8',
    params: [] },
  { type: 'typical', short: 'Typical', label: 'Typical Price (HLC/3)', category: 'Advanced', pane: 'price', color: '#cbd5e1',
    params: [] },
  { type: 'wclose', short: 'WClose', label: 'Weighted Close', category: 'Advanced', pane: 'price', color: '#a78bfa',
    params: [] },

  // ── v3 Expansion: Pivots ─────────────────────────────
  { type: 'fibpivot', short: 'FibPiv', label: 'Pivots — Fibonacci', category: 'Advanced', pane: 'price', color: '#c084fc',
    params: [] },
  { type: 'demarkpivot', short: 'DM Piv', label: 'Pivots — DeMark', category: 'Advanced', pane: 'price', color: '#fde68a',
    params: [] },
];

// Append registry-driven expansion packs.
import { PACK_100_DEFS } from './indicatorPack100';
import { PACK_200_DEFS } from './indicatorPack200';
import { PACK_300_DEFS } from './indicatorPack300';
import { PACK_400_DEFS } from './indicatorPack400';
import { PACK_500_DEFS } from './indicatorPack500';
INDICATOR_LIBRARY.push(...PACK_100_DEFS, ...PACK_200_DEFS, ...PACK_300_DEFS, ...PACK_400_DEFS, ...PACK_500_DEFS);

export const INDICATOR_INDEX: Record<string, IndicatorDef> = Object.fromEntries(
  INDICATOR_LIBRARY.map(i => [i.type, i])
);

export const CATEGORIES: IndicatorCategory[] = ['Trend', 'Momentum', 'Volume', 'Volatility', 'Advanced'];

export function defaultParamsFor(type: string): Record<string, number> {
  const def = INDICATOR_INDEX[type];
  if (!def) return {};
  return Object.fromEntries(def.params.map(p => [p.key, p.default]));
}
