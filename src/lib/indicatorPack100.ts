// 100 additional indicators packaged as a self-contained registry.
// Wired into:
//   - src/lib/indicatorLibrary.ts  (spreads PACK_100_DEFS into INDICATOR_LIBRARY)
//   - src/lib/chartIndicatorRenderer.ts (generic render via PACK_100_RENDER)
//
// Each entry provides:
//   - def:    metadata for the picker / settings modal
//   - render: pure compute returning lines to draw
//
// All compute reuses primitives from technicalIndicators / extendedIndicators.

import type { IndicatorDef } from './indicatorLibrary';
import type { OHLCV } from './technicalIndicators';
import {
  calcSMA, calcEMA, calcRSI, calcBollingerBands, calcATR,
} from './technicalIndicators';

// Local MACD helper supporting custom fast/slow/signal lengths.
function localMACD(closes: number[], fast: number, slow: number, signal: number) {
  const f = calcEMA(closes, fast);
  const s = calcEMA(closes, slow);
  const macd = f.map((v, i) => v - s[i]);
  const sig = calcEMA(macd.map(v => isNaN(v) ? 0 : v), signal);
  return { macd, signal: sig };
}
// Helpers to map array-of-object indicator results to flat number[] lanes.
const lane = <T, K extends keyof T>(arr: T[], k: K): number[] => arr.map(x => x[k] as unknown as number);
import {
  calcWMA, calcHMA, calcVWMA, calcStochastic, calcCCI, calcMomentum, calcROC, calcWilliamsR,
  calcMFI, calcCMF, calcKeltner, calcDonchian, calcStdDev, calcZScore, calcAroon, calcDMI,
} from './extendedIndicators';

type Line = { title: string; color: string; values: number[]; pane?: 'price' | 'osc'; dash?: boolean };
type Renderer = (candles: OHLCV[], p: Record<string, number>, color: string) => Line[];

// ── helpers ──────────────────────────────────────────────────────
const closesOf = (c: OHLCV[]) => c.map(x => x.close);
const highsOf  = (c: OHLCV[]) => c.map(x => x.high);
const lowsOf   = (c: OHLCV[]) => c.map(x => x.low);
const opensOf  = (c: OHLCV[]) => c.map(x => x.open);
const volsOf   = (c: OHLCV[]) => c.map(x => (x as any).volume ?? 0);

function rollingMax(arr: number[], n: number): number[] {
  const out = new Array(arr.length).fill(NaN);
  for (let i = n - 1; i < arr.length; i++) {
    let m = -Infinity;
    for (let j = 0; j < n; j++) m = Math.max(m, arr[i - j]);
    out[i] = m;
  }
  return out;
}
function rollingMin(arr: number[], n: number): number[] {
  const out = new Array(arr.length).fill(NaN);
  for (let i = n - 1; i < arr.length; i++) {
    let m = Infinity;
    for (let j = 0; j < n; j++) m = Math.min(m, arr[i - j]);
    out[i] = m;
  }
  return out;
}
function rollingSum(arr: number[], n: number): number[] {
  const out = new Array(arr.length).fill(NaN);
  let s = 0;
  for (let i = 0; i < arr.length; i++) {
    s += arr[i] || 0;
    if (i >= n) s -= arr[i - n] || 0;
    if (i >= n - 1) out[i] = s;
  }
  return out;
}
const sub = (a: number[], b: number[]) => a.map((v, i) => v - b[i]);
const div = (a: number[], b: number[]) => a.map((v, i) => (b[i] ? v / b[i] : NaN));
const mul = (a: number[], k: number) => a.map(v => v * k);
const addK = (a: number[], k: number) => a.map(v => v + k);
const pct = (a: number[], b: number[]) => a.map((v, i) => (b[i] ? ((v - b[i]) / b[i]) * 100 : NaN));

// ── builders for compact preset families ─────────────────────────
const mkLengthPreset = (
  type: string, short: string, label: string, period: number, color: string,
  fn: (c: OHLCV[], p: number) => number[],
  pane: 'price' | 'separate' = 'price',
  category: IndicatorDef['category'] = 'Trend',
): { def: IndicatorDef; render: Renderer } => ({
  def: { type, short, label, category, pane, color, params: [] },
  render: (c) => [{ title: `${short}`, color, values: fn(c, period), pane: pane === 'price' ? 'price' : 'osc' }],
});

// ── 100 indicators ───────────────────────────────────────────────
export const PACK_100: Record<string, { def: IndicatorDef; render: Renderer }> = {
  // 1-10 SMA / EMA preset lengths
  sma5:   mkLengthPreset('sma5',   'SMA 5',   'SMA (5)',   5,   '#fbbf24', (c, p) => calcSMA(closesOf(c), p)),
  sma9:   mkLengthPreset('sma9',   'SMA 9',   'SMA (9)',   9,   '#f59e0b', (c, p) => calcSMA(closesOf(c), p)),
  sma21:  mkLengthPreset('sma21',  'SMA 21',  'SMA (21)',  21,  '#fb7185', (c, p) => calcSMA(closesOf(c), p)),
  sma50:  mkLengthPreset('sma50',  'SMA 50',  'SMA (50)',  50,  '#22c55e', (c, p) => calcSMA(closesOf(c), p)),
  sma100: mkLengthPreset('sma100', 'SMA 100', 'SMA (100)', 100, '#06b6d4', (c, p) => calcSMA(closesOf(c), p)),
  sma200: mkLengthPreset('sma200', 'SMA 200', 'SMA (200)', 200, '#ef4444', (c, p) => calcSMA(closesOf(c), p)),
  ema5:   mkLengthPreset('ema5',   'EMA 5',   'EMA (5)',   5,   '#fde047', (c, p) => calcEMA(closesOf(c), p)),
  ema9:   mkLengthPreset('ema9',   'EMA 9',   'EMA (9)',   9,   '#f97316', (c, p) => calcEMA(closesOf(c), p)),
  ema50:  mkLengthPreset('ema50',  'EMA 50',  'EMA (50)',  50,  '#22d3ee', (c, p) => calcEMA(closesOf(c), p)),
  ema200: mkLengthPreset('ema200', 'EMA 200', 'EMA (200)', 200, '#a855f7', (c, p) => calcEMA(closesOf(c), p)),

  // 11-15 Ribbons / crosses
  ema_ribbon: {
    def: { type: 'ema_ribbon', short: 'EMA Rib', label: 'EMA Ribbon (8/13/21/34/55)', category: 'Trend', pane: 'price', color: '#a78bfa', params: [] },
    render: (c) => [8, 13, 21, 34, 55].map((n, i) => ({
      title: `EMA${n}`, color: ['#22c55e', '#84cc16', '#fbbf24', '#f97316', '#ef4444'][i],
      values: calcEMA(closesOf(c), n), pane: 'price',
    })),
  },
  sma_ribbon: {
    def: { type: 'sma_ribbon', short: 'SMA Rib', label: 'SMA Ribbon (10/20/50/100/200)', category: 'Trend', pane: 'price', color: '#06b6d4', params: [] },
    render: (c) => [10, 20, 50, 100, 200].map((n, i) => ({
      title: `SMA${n}`, color: ['#22d3ee', '#06b6d4', '#0891b2', '#0369a1', '#1e3a8a'][i],
      values: calcSMA(closesOf(c), n), pane: 'price',
    })),
  },
  ema_cross_9_21: {
    def: { type: 'ema_cross_9_21', short: 'X 9/21', label: 'EMA Cross 9/21', category: 'Trend', pane: 'price', color: '#22c55e', params: [] },
    render: (c) => [
      { title: 'EMA9', color: '#22c55e', values: calcEMA(closesOf(c), 9), pane: 'price' },
      { title: 'EMA21', color: '#ef4444', values: calcEMA(closesOf(c), 21), pane: 'price' },
    ],
  },
  ema_cross_12_26: {
    def: { type: 'ema_cross_12_26', short: 'X 12/26', label: 'EMA Cross 12/26', category: 'Trend', pane: 'price', color: '#f59e0b', params: [] },
    render: (c) => [
      { title: 'EMA12', color: '#f59e0b', values: calcEMA(closesOf(c), 12), pane: 'price' },
      { title: 'EMA26', color: '#3b82f6', values: calcEMA(closesOf(c), 26), pane: 'price' },
    ],
  },
  ema_cross_50_200: {
    def: { type: 'ema_cross_50_200', short: 'Golden X', label: 'Golden/Death Cross 50/200', category: 'Trend', pane: 'price', color: '#fbbf24', params: [] },
    render: (c) => [
      { title: 'EMA50', color: '#fbbf24', values: calcEMA(closesOf(c), 50), pane: 'price' },
      { title: 'EMA200', color: '#ef4444', values: calcEMA(closesOf(c), 200), pane: 'price' },
    ],
  },

  // 16-20 Envelopes / channels variants
  ma_env: {
    def: { type: 'ma_env', short: 'Env', label: 'MA Envelope (SMA ±%)', category: 'Volatility', pane: 'price', color: '#94a3b8',
      params: [{ key: 'period', label: 'Length', default: 20, min: 2, max: 200, step: 1 }, { key: 'pct', label: 'Percent', default: 2, min: 0.1, max: 20, step: 0.1 }] },
    render: (c, p, col) => {
      const m = calcSMA(closesOf(c), p.period || 20);
      const k = (p.pct || 2) / 100;
      return [
        { title: 'Mid', color: col, values: m, pane: 'price' },
        { title: 'Upper', color: '#22c55e', values: m.map(v => v * (1 + k)), pane: 'price' },
        { title: 'Lower', color: '#ef4444', values: m.map(v => v * (1 - k)), pane: 'price' },
      ];
    },
  },
  ema_env: {
    def: { type: 'ema_env', short: 'EEnv', label: 'EMA Envelope (±%)', category: 'Volatility', pane: 'price', color: '#94a3b8',
      params: [{ key: 'period', label: 'Length', default: 20, min: 2, max: 200, step: 1 }, { key: 'pct', label: 'Percent', default: 2, min: 0.1, max: 20, step: 0.1 }] },
    render: (c, p, col) => {
      const m = calcEMA(closesOf(c), p.period || 20);
      const k = (p.pct || 2) / 100;
      return [
        { title: 'Mid', color: col, values: m, pane: 'price' },
        { title: 'Upper', color: '#22c55e', values: m.map(v => v * (1 + k)), pane: 'price' },
        { title: 'Lower', color: '#ef4444', values: m.map(v => v * (1 - k)), pane: 'price' },
      ];
    },
  },
  atr_bands: {
    def: { type: 'atr_bands', short: 'ATRB', label: 'ATR Bands', category: 'Volatility', pane: 'price', color: '#fbbf24',
      params: [{ key: 'period', label: 'Length', default: 14, min: 2, max: 100, step: 1 }, { key: 'mult', label: 'Mult', default: 2, min: 0.5, max: 10, step: 0.5 }] },
    render: (c, p) => {
      const m = calcSMA(closesOf(c), p.period || 14);
      const a = calcATR(c, p.period || 14);
      const k = p.mult || 2;
      return [
        { title: 'ATR Upper', color: '#22c55e', values: m.map((v, i) => v + k * a[i]), pane: 'price' },
        { title: 'ATR Lower', color: '#ef4444', values: m.map((v, i) => v - k * a[i]), pane: 'price' },
      ];
    },
  },
  donchian_mid: {
    def: { type: 'donchian_mid', short: 'DC Mid', label: 'Donchian Midline', category: 'Trend', pane: 'price', color: '#d946ef',
      params: [{ key: 'period', label: 'Length', default: 20, min: 2, max: 200, step: 1 }] },
    render: (c, p, col) => {
      const d = calcDonchian(c, p.period || 20);
      return [{ title: 'Mid', color: col, values: lane(d, 'middle'), pane: 'price' }];
    },
  },
  hl_mid: {
    def: { type: 'hl_mid', short: 'HL Mid', label: 'HL Midprice', category: 'Advanced', pane: 'price', color: '#94a3b8',
      params: [{ key: 'period', label: 'Length', default: 14, min: 2, max: 200, step: 1 }] },
    render: (c, p, col) => {
      const hh = rollingMax(highsOf(c), p.period || 14);
      const ll = rollingMin(lowsOf(c), p.period || 14);
      return [{ title: 'HLMid', color: col, values: hh.map((v, i) => (v + ll[i]) / 2), pane: 'price' }];
    },
  },

  // 21-30 Range / volatility flavors
  highest_high: {
    def: { type: 'highest_high', short: 'HH', label: 'Highest High', category: 'Advanced', pane: 'price', color: '#22c55e',
      params: [{ key: 'period', label: 'Length', default: 20, min: 2, max: 500, step: 1 }] },
    render: (c, p, col) => [{ title: 'HH', color: col, values: rollingMax(highsOf(c), p.period || 20), pane: 'price' }],
  },
  lowest_low: {
    def: { type: 'lowest_low', short: 'LL', label: 'Lowest Low', category: 'Advanced', pane: 'price', color: '#ef4444',
      params: [{ key: 'period', label: 'Length', default: 20, min: 2, max: 500, step: 1 }] },
    render: (c, p, col) => [{ title: 'LL', color: col, values: rollingMin(lowsOf(c), p.period || 20), pane: 'price' }],
  },
  range_n: {
    def: { type: 'range_n', short: 'Range', label: 'High-Low Range', category: 'Volatility', pane: 'separate', color: '#fbbf24',
      params: [{ key: 'period', label: 'Length', default: 14, min: 1, max: 200, step: 1 }] },
    render: (c, p, col) => {
      const hh = rollingMax(highsOf(c), p.period || 14);
      const ll = rollingMin(lowsOf(c), p.period || 14);
      return [{ title: 'Range', color: col, values: hh.map((v, i) => v - ll[i]), pane: 'osc' }];
    },
  },
  atr_pct: {
    def: { type: 'atr_pct', short: 'ATR%', label: 'ATR Percent of Price', category: 'Volatility', pane: 'separate', color: '#facc15',
      params: [{ key: 'period', label: 'Length', default: 14, min: 2, max: 100, step: 1 }] },
    render: (c, p, col) => {
      const a = calcATR(c, p.period || 14);
      return [{ title: 'ATR%', color: col, values: a.map((v, i) => (c[i].close ? (v / c[i].close) * 100 : NaN)), pane: 'osc' }];
    },
  },
  range_pct: {
    def: { type: 'range_pct', short: 'Rng%', label: 'Bar Range %', category: 'Volatility', pane: 'separate', color: '#fb923c', params: [] },
    render: (c, _p, col) => [{ title: 'Rng%', color: col, values: c.map(x => x.close ? ((x.high - x.low) / x.close) * 100 : NaN), pane: 'osc' }],
  },
  body_pct: {
    def: { type: 'body_pct', short: 'Body%', label: 'Candle Body %', category: 'Advanced', pane: 'separate', color: '#a78bfa', params: [] },
    render: (c, _p, col) => [{ title: 'Body%', color: col, values: c.map(x => x.close ? (Math.abs(x.close - x.open) / x.close) * 100 : NaN), pane: 'osc' }],
  },
  upper_wick: {
    def: { type: 'upper_wick', short: 'UWick', label: 'Upper Wick %', category: 'Advanced', pane: 'separate', color: '#22c55e', params: [] },
    render: (c, _p, col) => [{ title: 'UWick', color: col, values: c.map(x => { const top = Math.max(x.open, x.close); return x.close ? ((x.high - top) / x.close) * 100 : NaN; }), pane: 'osc' }],
  },
  lower_wick: {
    def: { type: 'lower_wick', short: 'LWick', label: 'Lower Wick %', category: 'Advanced', pane: 'separate', color: '#ef4444', params: [] },
    render: (c, _p, col) => [{ title: 'LWick', color: col, values: c.map(x => { const bot = Math.min(x.open, x.close); return x.close ? ((bot - x.low) / x.close) * 100 : NaN; }), pane: 'osc' }],
  },
  gap_pct: {
    def: { type: 'gap_pct', short: 'Gap%', label: 'Open Gap %', category: 'Advanced', pane: 'separate', color: '#60a5fa', params: [] },
    render: (c, _p, col) => {
      const v = c.map((x, i) => i === 0 || !c[i - 1].close ? NaN : ((x.open - c[i - 1].close) / c[i - 1].close) * 100);
      return [{ title: 'Gap%', color: col, values: v, pane: 'osc' }];
    },
  },
  oc_pct: {
    def: { type: 'oc_pct', short: 'OC%', label: 'Open→Close %', category: 'Advanced', pane: 'separate', color: '#f97316', params: [] },
    render: (c, _p, col) => [{ title: 'OC%', color: col, values: c.map(x => x.open ? ((x.close - x.open) / x.open) * 100 : NaN), pane: 'osc' }],
  },

  // 31-40 Volume family
  volume_sma: {
    def: { type: 'volume_sma', short: 'VolSMA', label: 'Volume SMA', category: 'Volume', pane: 'separate', color: '#84cc16',
      params: [{ key: 'period', label: 'Length', default: 20, min: 2, max: 200, step: 1 }] },
    render: (c, p, col) => [{ title: 'VolSMA', color: col, values: calcSMA(volsOf(c), p.period || 20), pane: 'osc' }],
  },
  volume_ema: {
    def: { type: 'volume_ema', short: 'VolEMA', label: 'Volume EMA', category: 'Volume', pane: 'separate', color: '#22c55e',
      params: [{ key: 'period', label: 'Length', default: 20, min: 2, max: 200, step: 1 }] },
    render: (c, p, col) => [{ title: 'VolEMA', color: col, values: calcEMA(volsOf(c), p.period || 20), pane: 'osc' }],
  },
  volume_ratio: {
    def: { type: 'volume_ratio', short: 'VolR', label: 'Volume Ratio vs SMA', category: 'Volume', pane: 'separate', color: '#10b981',
      params: [{ key: 'period', label: 'Length', default: 20, min: 2, max: 200, step: 1 }] },
    render: (c, p, col) => {
      const sma = calcSMA(volsOf(c), p.period || 20);
      return [{ title: 'VolR', color: col, values: volsOf(c).map((v, i) => sma[i] ? v / sma[i] : NaN), pane: 'osc' }];
    },
  },
  dollar_volume: {
    def: { type: 'dollar_volume', short: '$Vol', label: 'Dollar Volume', category: 'Volume', pane: 'separate', color: '#0ea5e9', params: [] },
    render: (c, _p, col) => [{ title: '$Vol', color: col, values: c.map(x => x.close * ((x as any).volume ?? 0)), pane: 'osc' }],
  },
  vwma_50: mkLengthPreset('vwma_50', 'VWMA 50', 'VWMA (50)', 50, '#fb7185', (c, p) => calcVWMA(c, p), 'price'),
  vwma_200: mkLengthPreset('vwma_200', 'VWMA 200', 'VWMA (200)', 200, '#a855f7', (c, p) => calcVWMA(c, p), 'price'),
  hma_50: mkLengthPreset('hma_50', 'HMA 50', 'HMA (50)', 50, '#34d399', (c, p) => calcHMA(closesOf(c), p), 'price'),
  hma_100: mkLengthPreset('hma_100', 'HMA 100', 'HMA (100)', 100, '#22c55e', (c, p) => calcHMA(closesOf(c), p), 'price'),
  wma_50: mkLengthPreset('wma_50', 'WMA 50', 'WMA (50)', 50, '#a78bfa', (c, p) => calcWMA(closesOf(c), p), 'price'),
  wma_200: mkLengthPreset('wma_200', 'WMA 200', 'WMA (200)', 200, '#6366f1', (c, p) => calcWMA(closesOf(c), p), 'price'),

  // 41-50 Momentum length variants
  rsi_2: mkLengthPreset('rsi_2', 'RSI 2', 'RSI (2) — Connors', 2, '#8b5cf6', (c, p) => calcRSI(closesOf(c), p), 'separate', 'Momentum'),
  rsi_5: mkLengthPreset('rsi_5', 'RSI 5', 'RSI (5)', 5, '#a855f7', (c, p) => calcRSI(closesOf(c), p), 'separate', 'Momentum'),
  rsi_7: mkLengthPreset('rsi_7', 'RSI 7', 'RSI (7)', 7, '#c084fc', (c, p) => calcRSI(closesOf(c), p), 'separate', 'Momentum'),
  rsi_21: mkLengthPreset('rsi_21', 'RSI 21', 'RSI (21)', 21, '#6366f1', (c, p) => calcRSI(closesOf(c), p), 'separate', 'Momentum'),
  roc_5: mkLengthPreset('roc_5', 'ROC 5', 'ROC (5)', 5, '#facc15', (c, p) => calcROC(closesOf(c), p), 'separate', 'Momentum'),
  roc_20: mkLengthPreset('roc_20', 'ROC 20', 'ROC (20)', 20, '#f59e0b', (c, p) => calcROC(closesOf(c), p), 'separate', 'Momentum'),
  roc_50: mkLengthPreset('roc_50', 'ROC 50', 'ROC (50)', 50, '#fb923c', (c, p) => calcROC(closesOf(c), p), 'separate', 'Momentum'),
  mom_5: mkLengthPreset('mom_5', 'MOM 5', 'Momentum (5)', 5, '#60a5fa', (c, p) => calcMomentum(closesOf(c), p), 'separate', 'Momentum'),
  mom_20: mkLengthPreset('mom_20', 'MOM 20', 'Momentum (20)', 20, '#3b82f6', (c, p) => calcMomentum(closesOf(c), p), 'separate', 'Momentum'),
  mom_50: mkLengthPreset('mom_50', 'MOM 50', 'Momentum (50)', 50, '#2563eb', (c, p) => calcMomentum(closesOf(c), p), 'separate', 'Momentum'),

  // 51-60 More momentum / oscillators presets
  willr_5: mkLengthPreset('willr_5', '%R 5', 'Williams %R (5)', 5, '#f43f5e', (c, p) => calcWilliamsR(c, p), 'separate', 'Momentum'),
  willr_21: mkLengthPreset('willr_21', '%R 21', 'Williams %R (21)', 21, '#e11d48', (c, p) => calcWilliamsR(c, p), 'separate', 'Momentum'),
  cci_5: mkLengthPreset('cci_5', 'CCI 5', 'CCI (5)', 5, '#14b8a6', (c, p) => calcCCI(c, p), 'separate', 'Momentum'),
  cci_50: mkLengthPreset('cci_50', 'CCI 50', 'CCI (50)', 50, '#0d9488', (c, p) => calcCCI(c, p), 'separate', 'Momentum'),
  mfi_5: mkLengthPreset('mfi_5', 'MFI 5', 'MFI (5)', 5, '#10b981', (c, p) => calcMFI(c, p), 'separate', 'Volume'),
  mfi_21: mkLengthPreset('mfi_21', 'MFI 21', 'MFI (21)', 21, '#059669', (c, p) => calcMFI(c, p), 'separate', 'Volume'),
  cmf_50: mkLengthPreset('cmf_50', 'CMF 50', 'CMF (50)', 50, '#65a30d', (c, p) => calcCMF(c, p), 'separate', 'Volume'),
  atr_50: mkLengthPreset('atr_50', 'ATR 50', 'ATR (50)', 50, '#fbbf24', (c, p) => calcATR(c, p), 'separate', 'Volatility'),
  stoch_fast: {
    def: { type: 'stoch_fast', short: 'Stoch F', label: 'Stochastic Fast (5,3,3)', category: 'Momentum', pane: 'separate', color: '#f97316', params: [] },
    render: (c) => {
      const s = calcStochastic(c, 5, 3, 3);
      return [
        { title: '%K', color: '#f97316', values: s.k, pane: 'osc' },
        { title: '%D', color: '#fb7185', values: s.d, pane: 'osc' },
      ];
    },
  },
  stoch_slow: {
    def: { type: 'stoch_slow', short: 'Stoch S', label: 'Stochastic Slow (21,7,7)', category: 'Momentum', pane: 'separate', color: '#fb923c', params: [] },
    render: (c) => {
      const s = calcStochastic(c, 21, 7, 7);
      return [
        { title: '%K', color: '#fb923c', values: s.k, pane: 'osc' },
        { title: '%D', color: '#e11d48', values: s.d, pane: 'osc' },
      ];
    },
  },

  // 61-70 MACD / BB variants and squeezes
  macd_5_35_5: {
    def: { type: 'macd_5_35_5', short: 'MACD 5/35', label: 'MACD (5,35,5)', category: 'Momentum', pane: 'separate', color: '#22c55e', params: [] },
    render: (c) => {
      const m = localMACD(closesOf(c), 5, 35, 5);
      return [
        { title: 'MACD', color: '#22c55e', values: m.macd, pane: 'osc' },
        { title: 'Signal', color: '#ef4444', values: m.signal, pane: 'osc' },
      ];
    },
  },
  macd_8_17_9: {
    def: { type: 'macd_8_17_9', short: 'MACD 8/17', label: 'MACD (8,17,9)', category: 'Momentum', pane: 'separate', color: '#16a34a', params: [] },
    render: (c) => {
      const m = localMACD(closesOf(c), 8, 17, 9);
      return [
        { title: 'MACD', color: '#16a34a', values: m.macd, pane: 'osc' },
        { title: 'Signal', color: '#dc2626', values: m.signal, pane: 'osc' },
      ];
    },
  },
  macd_19_39_9: {
    def: { type: 'macd_19_39_9', short: 'MACD 19/39', label: 'MACD (19,39,9)', category: 'Momentum', pane: 'separate', color: '#15803d', params: [] },
    render: (c) => {
      const m = localMACD(closesOf(c), 19, 39, 9);
      return [
        { title: 'MACD', color: '#15803d', values: m.macd, pane: 'osc' },
        { title: 'Signal', color: '#b91c1c', values: m.signal, pane: 'osc' },
      ];
    },
  },
  bb_50_2: {
    def: { type: 'bb_50_2', short: 'BB 50', label: 'Bollinger Bands (50,2)', category: 'Volatility', pane: 'price', color: '#3b82f6', params: [] },
    render: (c, _p, col) => {
      const b = calcBollingerBands(closesOf(c), 50, 2);
      return [
        { title: 'Upper', color: col, values: b.upper, pane: 'price' },
        { title: 'Mid', color: '#94a3b8', values: b.middle, pane: 'price' },
        { title: 'Lower', color: col, values: b.lower, pane: 'price' },
      ];
    },
  },
  bb_10_1: {
    def: { type: 'bb_10_1', short: 'BB 10', label: 'Bollinger Bands (10,1)', category: 'Volatility', pane: 'price', color: '#60a5fa', params: [] },
    render: (c, _p, col) => {
      const b = calcBollingerBands(closesOf(c), 10, 1);
      return [
        { title: 'Upper', color: col, values: b.upper, pane: 'price' },
        { title: 'Mid', color: '#94a3b8', values: b.middle, pane: 'price' },
        { title: 'Lower', color: col, values: b.lower, pane: 'price' },
      ];
    },
  },
  bb_20_3: {
    def: { type: 'bb_20_3', short: 'BB ±3', label: 'Bollinger Bands (20,3)', category: 'Volatility', pane: 'price', color: '#1d4ed8', params: [] },
    render: (c, _p, col) => {
      const b = calcBollingerBands(closesOf(c), 20, 3);
      return [
        { title: 'Upper', color: col, values: b.upper, pane: 'price' },
        { title: 'Mid', color: '#94a3b8', values: b.middle, pane: 'price' },
        { title: 'Lower', color: col, values: b.lower, pane: 'price' },
      ];
    },
  },
  ttm_squeeze: {
    def: { type: 'ttm_squeeze', short: 'Squeeze', label: 'TTM Squeeze (BB vs KC)', category: 'Volatility', pane: 'separate', color: '#facc15',
      params: [{ key: 'period', label: 'Length', default: 20, min: 5, max: 100, step: 1 }] },
    render: (c, p, col) => {
      const n = p.period || 20;
      const b = calcBollingerBands(closesOf(c), n, 2);
      const k = calcKeltner(c, n, 1.5);
      // Positive when BB inside KC = squeeze (1), negative when expanded (0)
      const v = b.upper.map((u, i) => (u < k.upper[i] && b.lower[i] > k.lower[i] ? 1 : 0));
      return [{ title: 'Squeeze', color: col, values: v, pane: 'osc' }];
    },
  },
  bband_width_pct: {
    def: { type: 'bband_width_pct', short: 'BBW%', label: 'Bollinger Width %', category: 'Volatility', pane: 'separate', color: '#3b82f6',
      params: [{ key: 'period', label: 'Length', default: 20, min: 2, max: 200, step: 1 }] },
    render: (c, p, col) => {
      const b = calcBollingerBands(closesOf(c), p.period || 20, 2);
      return [{ title: 'BBW%', color: col, values: b.upper.map((u, i) => b.middle[i] ? ((u - b.lower[i]) / b.middle[i]) * 100 : NaN), pane: 'osc' }];
    },
  },
  kc_width: {
    def: { type: 'kc_width', short: 'KCW', label: 'Keltner Width', category: 'Volatility', pane: 'separate', color: '#0891b2',
      params: [{ key: 'period', label: 'Length', default: 20, min: 2, max: 200, step: 1 }] },
    render: (c, p, col) => {
      const k = calcKeltner(c, p.period || 20, 2);
      return [{ title: 'KCW', color: col, values: k.upper.map((u, i) => u - k.lower[i]), pane: 'osc' }];
    },
  },
  donchian_width: {
    def: { type: 'donchian_width', short: 'DCW', label: 'Donchian Width', category: 'Volatility', pane: 'separate', color: '#d946ef',
      params: [{ key: 'period', label: 'Length', default: 20, min: 2, max: 200, step: 1 }] },
    render: (c, p, col) => {
      const d = calcDonchian(c, p.period || 20);
      return [{ title: 'DCW', color: col, values: d.upper.map((u, i) => u - d.lower[i]), pane: 'osc' }];
    },
  },

  // 71-80 Distances / returns / oscillators
  ema_distance: {
    def: { type: 'ema_distance', short: 'EMA Δ%', label: 'Price vs EMA Distance %', category: 'Momentum', pane: 'separate', color: '#22c55e',
      params: [{ key: 'period', label: 'Length', default: 50, min: 2, max: 500, step: 1 }] },
    render: (c, p, col) => {
      const e = calcEMA(closesOf(c), p.period || 50);
      return [{ title: 'Δ%', color: col, values: c.map((x, i) => e[i] ? ((x.close - e[i]) / e[i]) * 100 : NaN), pane: 'osc' }];
    },
  },
  sma_distance: {
    def: { type: 'sma_distance', short: 'SMA Δ%', label: 'Price vs SMA Distance %', category: 'Momentum', pane: 'separate', color: '#06b6d4',
      params: [{ key: 'period', label: 'Length', default: 50, min: 2, max: 500, step: 1 }] },
    render: (c, p, col) => {
      const s = calcSMA(closesOf(c), p.period || 50);
      return [{ title: 'Δ%', color: col, values: c.map((x, i) => s[i] ? ((x.close - s[i]) / s[i]) * 100 : NaN), pane: 'osc' }];
    },
  },
  price_osc: {
    def: { type: 'price_osc', short: 'PO', label: 'Price Oscillator', category: 'Momentum', pane: 'separate', color: '#f97316',
      params: [{ key: 'fast', label: 'Fast', default: 10, min: 2, max: 100, step: 1 }, { key: 'slow', label: 'Slow', default: 30, min: 2, max: 200, step: 1 }] },
    render: (c, p, col) => {
      const f = calcEMA(closesOf(c), p.fast || 10);
      const s = calcEMA(closesOf(c), p.slow || 30);
      return [{ title: 'PO', color: col, values: f.map((v, i) => v - s[i]), pane: 'osc' }];
    },
  },
  detrend_price: {
    def: { type: 'detrend_price', short: 'DT', label: 'Detrended Price (Close - SMA)', category: 'Momentum', pane: 'separate', color: '#a855f7',
      params: [{ key: 'period', label: 'Length', default: 20, min: 2, max: 200, step: 1 }] },
    render: (c, p, col) => {
      const s = calcSMA(closesOf(c), p.period || 20);
      return [{ title: 'DT', color: col, values: c.map((x, i) => x.close - s[i]), pane: 'osc' }];
    },
  },
  log_return: {
    def: { type: 'log_return', short: 'LogR', label: 'Log Returns', category: 'Advanced', pane: 'separate', color: '#60a5fa', params: [] },
    render: (c, _p, col) => {
      const v = c.map((x, i) => i === 0 || !c[i - 1].close ? NaN : Math.log(x.close / c[i - 1].close));
      return [{ title: 'LogR', color: col, values: v, pane: 'osc' }];
    },
  },
  cum_return: {
    def: { type: 'cum_return', short: 'CumR', label: 'Cumulative Return %', category: 'Advanced', pane: 'separate', color: '#22c55e', params: [] },
    render: (c, _p, col) => {
      const base = c[0]?.close ?? 0;
      return [{ title: 'CumR%', color: col, values: c.map(x => base ? ((x.close - base) / base) * 100 : NaN), pane: 'osc' }];
    },
  },
  pct_change: {
    def: { type: 'pct_change', short: 'Δ%', label: 'Percent Change', category: 'Momentum', pane: 'separate', color: '#f59e0b', params: [] },
    render: (c, _p, col) => {
      const v = c.map((x, i) => i === 0 || !c[i - 1].close ? NaN : ((x.close - c[i - 1].close) / c[i - 1].close) * 100);
      return [{ title: 'Δ%', color: col, values: v, pane: 'osc' }];
    },
  },
  std_pct: {
    def: { type: 'std_pct', short: 'Std%', label: 'StdDev % of Price', category: 'Volatility', pane: 'separate', color: '#94a3b8',
      params: [{ key: 'period', label: 'Length', default: 20, min: 2, max: 200, step: 1 }] },
    render: (c, p, col) => {
      const s = calcStdDev(closesOf(c), p.period || 20);
      return [{ title: 'Std%', color: col, values: c.map((x, i) => x.close ? (s[i] / x.close) * 100 : NaN), pane: 'osc' }];
    },
  },
  zscore_50: mkLengthPreset('zscore_50', 'Z 50', 'Z-Score (50)', 50, '#a78bfa', (c, p) => calcZScore(closesOf(c), p), 'separate', 'Advanced'),
  zscore_100: mkLengthPreset('zscore_100', 'Z 100', 'Z-Score (100)', 100, '#8b5cf6', (c, p) => calcZScore(closesOf(c), p), 'separate', 'Advanced'),

  // 81-90 Aroon / DMI / fractal
  aroon_osc: {
    def: { type: 'aroon_osc', short: 'AroonO', label: 'Aroon Oscillator', category: 'Trend', pane: 'separate', color: '#22d3ee',
      params: [{ key: 'period', label: 'Length', default: 14, min: 2, max: 100, step: 1 }] },
    render: (c, p, col) => {
      const a = calcAroon(c, p.period || 14);
      return [{ title: 'AroonO', color: col, values: a.up.map((u, i) => u - a.down[i]), pane: 'osc' }];
    },
  },
  dmi_plus: {
    def: { type: 'dmi_plus', short: '+DI', label: 'Directional Index +DI', category: 'Trend', pane: 'separate', color: '#22c55e',
      params: [{ key: 'period', label: 'Length', default: 14, min: 2, max: 100, step: 1 }] },
    render: (c, p, col) => [{ title: '+DI', color: col, values: calcDMI(c, p.period || 14).plusDI, pane: 'osc' }],
  },
  dmi_minus: {
    def: { type: 'dmi_minus', short: '-DI', label: 'Directional Index -DI', category: 'Trend', pane: 'separate', color: '#ef4444',
      params: [{ key: 'period', label: 'Length', default: 14, min: 2, max: 100, step: 1 }] },
    render: (c, p, col) => [{ title: '-DI', color: col, values: calcDMI(c, p.period || 14).minusDI, pane: 'osc' }],
  },
  dmi_diff: {
    def: { type: 'dmi_diff', short: 'DI Δ', label: 'DI Difference (+DI − -DI)', category: 'Trend', pane: 'separate', color: '#fbbf24',
      params: [{ key: 'period', label: 'Length', default: 14, min: 2, max: 100, step: 1 }] },
    render: (c, p, col) => {
      const d = calcDMI(c, p.period || 14);
      return [{ title: 'DI Δ', color: col, values: d.plusDI.map((u, i) => u - d.minusDI[i]), pane: 'osc' }];
    },
  },
  fractal_high: {
    def: { type: 'fractal_high', short: 'FrH', label: 'Williams Fractal High', category: 'Advanced', pane: 'price', color: '#22c55e', params: [] },
    render: (c, _p, col) => {
      const h = highsOf(c);
      const v = h.map((x, i) =>
        i >= 2 && i <= h.length - 3 && x > h[i - 1] && x > h[i - 2] && x > h[i + 1] && x > h[i + 2] ? x : NaN);
      return [{ title: 'FrH', color: col, values: v, pane: 'price' }];
    },
  },
  fractal_low: {
    def: { type: 'fractal_low', short: 'FrL', label: 'Williams Fractal Low', category: 'Advanced', pane: 'price', color: '#ef4444', params: [] },
    render: (c, _p, col) => {
      const l = lowsOf(c);
      const v = l.map((x, i) =>
        i >= 2 && i <= l.length - 3 && x < l[i - 1] && x < l[i - 2] && x < l[i + 1] && x < l[i + 2] ? x : NaN);
      return [{ title: 'FrL', color: col, values: v, pane: 'price' }];
    },
  },
  swing_high: {
    def: { type: 'swing_high', short: 'SwH', label: 'Swing High (N)', category: 'Advanced', pane: 'price', color: '#86efac',
      params: [{ key: 'period', label: 'Lookback', default: 5, min: 2, max: 50, step: 1 }] },
    render: (c, p, col) => {
      const n = p.period || 5;
      const h = highsOf(c);
      const v = h.map((x, i) => {
        if (i < n || i > h.length - 1 - n) return NaN;
        for (let k = 1; k <= n; k++) if (h[i - k] >= x || h[i + k] >= x) return NaN;
        return x;
      });
      return [{ title: 'SwH', color: col, values: v, pane: 'price' }];
    },
  },
  swing_low: {
    def: { type: 'swing_low', short: 'SwL', label: 'Swing Low (N)', category: 'Advanced', pane: 'price', color: '#fca5a5',
      params: [{ key: 'period', label: 'Lookback', default: 5, min: 2, max: 50, step: 1 }] },
    render: (c, p, col) => {
      const n = p.period || 5;
      const l = lowsOf(c);
      const v = l.map((x, i) => {
        if (i < n || i > l.length - 1 - n) return NaN;
        for (let k = 1; k <= n; k++) if (l[i - k] <= x || l[i + k] <= x) return NaN;
        return x;
      });
      return [{ title: 'SwL', color: col, values: v, pane: 'price' }];
    },
  },
  inside_bar: {
    def: { type: 'inside_bar', short: 'IB', label: 'Inside Bar Marker', category: 'Advanced', pane: 'price', color: '#fbbf24', params: [] },
    render: (c, _p, col) => {
      const v = c.map((x, i) => i > 0 && x.high < c[i - 1].high && x.low > c[i - 1].low ? x.close : NaN);
      return [{ title: 'IB', color: col, values: v, pane: 'price' }];
    },
  },
  outside_bar: {
    def: { type: 'outside_bar', short: 'OB', label: 'Outside Bar Marker', category: 'Advanced', pane: 'price', color: '#f97316', params: [] },
    render: (c, _p, col) => {
      const v = c.map((x, i) => i > 0 && x.high > c[i - 1].high && x.low < c[i - 1].low ? x.close : NaN);
      return [{ title: 'OB', color: col, values: v, pane: 'price' }];
    },
  },

  // 91-100 More composites
  nr4: {
    def: { type: 'nr4', short: 'NR4', label: 'Narrow Range 4 Marker', category: 'Volatility', pane: 'price', color: '#3b82f6', params: [] },
    render: (c, _p, col) => {
      const r = c.map(x => x.high - x.low);
      const v = c.map((x, i) => {
        if (i < 3) return NaN;
        for (let k = 1; k <= 3; k++) if (r[i] >= r[i - k]) return NaN;
        return x.close;
      });
      return [{ title: 'NR4', color: col, values: v, pane: 'price' }];
    },
  },
  nr7: {
    def: { type: 'nr7', short: 'NR7', label: 'Narrow Range 7 Marker', category: 'Volatility', pane: 'price', color: '#6366f1', params: [] },
    render: (c, _p, col) => {
      const r = c.map(x => x.high - x.low);
      const v = c.map((x, i) => {
        if (i < 6) return NaN;
        for (let k = 1; k <= 6; k++) if (r[i] >= r[i - k]) return NaN;
        return x.close;
      });
      return [{ title: 'NR7', color: col, values: v, pane: 'price' }];
    },
  },
  ema_slope: {
    def: { type: 'ema_slope', short: 'Slope', label: 'EMA Slope', category: 'Trend', pane: 'separate', color: '#22c55e',
      params: [{ key: 'period', label: 'Length', default: 20, min: 2, max: 200, step: 1 }] },
    render: (c, p, col) => {
      const e = calcEMA(closesOf(c), p.period || 20);
      return [{ title: 'Slope', color: col, values: e.map((v, i) => i === 0 ? NaN : v - e[i - 1]), pane: 'osc' }];
    },
  },
  sma_slope: {
    def: { type: 'sma_slope', short: 'SMA Slope', label: 'SMA Slope', category: 'Trend', pane: 'separate', color: '#06b6d4',
      params: [{ key: 'period', label: 'Length', default: 20, min: 2, max: 200, step: 1 }] },
    render: (c, p, col) => {
      const e = calcSMA(closesOf(c), p.period || 20);
      return [{ title: 'Slope', color: col, values: e.map((v, i) => i === 0 ? NaN : v - e[i - 1]), pane: 'osc' }];
    },
  },
  range_index: {
    def: { type: 'range_index', short: 'RI', label: 'Range Index (close pos)', category: 'Momentum', pane: 'separate', color: '#a855f7',
      params: [{ key: 'period', label: 'Length', default: 14, min: 2, max: 200, step: 1 }] },
    render: (c, p, col) => {
      const n = p.period || 14;
      const hh = rollingMax(highsOf(c), n);
      const ll = rollingMin(lowsOf(c), n);
      return [{ title: 'RI', color: col, values: c.map((x, i) => hh[i] === ll[i] ? NaN : ((x.close - ll[i]) / (hh[i] - ll[i])) * 100), pane: 'osc' }];
    },
  },
  hl2: {
    def: { type: 'hl2', short: 'HL2', label: 'HL2 Price', category: 'Advanced', pane: 'price', color: '#94a3b8', params: [] },
    render: (c, _p, col) => [{ title: 'HL2', color: col, values: c.map(x => (x.high + x.low) / 2), pane: 'price' }],
  },
  ohlc4: {
    def: { type: 'ohlc4', short: 'OHLC4', label: 'OHLC4 Price', category: 'Advanced', pane: 'price', color: '#cbd5e1', params: [] },
    render: (c, _p, col) => [{ title: 'OHLC4', color: col, values: c.map(x => (x.open + x.high + x.low + x.close) / 4), pane: 'price' }],
  },
  heikin_close: {
    def: { type: 'heikin_close', short: 'HA C', label: 'Heikin Ashi Close', category: 'Advanced', pane: 'price', color: '#22c55e', params: [] },
    render: (c, _p, col) => [{ title: 'HA C', color: col, values: c.map(x => (x.open + x.high + x.low + x.close) / 4), pane: 'price' }],
  },
  heikin_open: {
    def: { type: 'heikin_open', short: 'HA O', label: 'Heikin Ashi Open', category: 'Advanced', pane: 'price', color: '#ef4444', params: [] },
    render: (c, _p, col) => {
      const haC = c.map(x => (x.open + x.high + x.low + x.close) / 4);
      const haO: number[] = [];
      for (let i = 0; i < c.length; i++) {
        haO.push(i === 0 ? (c[i].open + c[i].close) / 2 : (haO[i - 1] + haC[i - 1]) / 2);
      }
      return [{ title: 'HA O', color: col, values: haO, pane: 'price' }];
    },
  },
  qqe: {
    def: { type: 'qqe', short: 'QQE', label: 'QQE (smoothed RSI)', category: 'Momentum', pane: 'separate', color: '#8b5cf6',
      params: [{ key: 'period', label: 'RSI', default: 14, min: 2, max: 100, step: 1 }, { key: 'smooth', label: 'Smooth', default: 5, min: 1, max: 50, step: 1 }] },
    render: (c, p, col) => {
      const rsi = calcRSI(closesOf(c), p.period || 14);
      const sm = calcEMA(rsi, p.smooth || 5);
      return [{ title: 'QQE', color: col, values: sm, pane: 'osc' }];
    },
  },
};

export const PACK_100_DEFS: IndicatorDef[] = Object.values(PACK_100).map(x => x.def);
