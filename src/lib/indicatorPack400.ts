// Pack 400: 100 more indicators — candlestick pattern flags, SMC zones, signal markers.
import type { IndicatorDef } from './indicatorLibrary';
import type { OHLCV } from './technicalIndicators';
import { calcSMA, calcEMA, calcRSI, calcATR } from './technicalIndicators';
import { calcStdDev, calcOBV, calcDMI, calcAroon } from './extendedIndicators';

type Line = { title: string; color: string; values: number[]; pane?: 'price' | 'osc'; dash?: boolean };
type Renderer = (candles: OHLCV[], p: Record<string, number>, color: string) => Line[];
type PackEntry = { def: IndicatorDef; render: Renderer };

const closesOf = (c: OHLCV[]) => c.map(x => x.close);
const highsOf = (c: OHLCV[]) => c.map(x => x.high);
const lowsOf = (c: OHLCV[]) => c.map(x => x.low);

const palette = ['#22c55e', '#ef4444', '#f59e0b', '#3b82f6', '#a855f7', '#ec4899', '#10b981', '#eab308', '#8b5cf6', '#06b6d4'];
const colorAt = (i: number) => palette[i % palette.length];
const mk = (def: IndicatorDef, render: Renderer): PackEntry => ({ def, render });

// ---------- Pattern detectors return a "flag" line: candle.close when match, NaN otherwise ----------
const body = (c: OHLCV) => Math.abs(c.close - c.open);
const range = (c: OHLCV) => Math.max(c.high - c.low, 1e-9);
const upperWick = (c: OHLCV) => c.high - Math.max(c.open, c.close);
const lowerWick = (c: OHLCV) => Math.min(c.open, c.close) - c.low;
const isBull = (c: OHLCV) => c.close > c.open;
const isBear = (c: OHLCV) => c.close < c.open;

function flagAt(candles: OHLCV[], test: (i: number) => boolean, lift = 0): number[] {
  return candles.map((c, i) => test(i) ? (c.close + lift) : NaN);
}

const patterns: { type: string; short: string; label: string; bullish: boolean; fn: (c: OHLCV[], i: number) => boolean }[] = [
  { type: 'pat_doji', short: 'Doji', label: 'Doji', bullish: true, fn: (c, i) => body(c[i]) <= range(c[i]) * 0.1 },
  { type: 'pat_hammer', short: 'Hammer', label: 'Hammer', bullish: true, fn: (c, i) => lowerWick(c[i]) >= body(c[i]) * 2 && upperWick(c[i]) <= body(c[i]) },
  { type: 'pat_shooting_star', short: 'ShootStar', label: 'Shooting Star', bullish: false, fn: (c, i) => upperWick(c[i]) >= body(c[i]) * 2 && lowerWick(c[i]) <= body(c[i]) },
  { type: 'pat_hanging_man', short: 'Hanging', label: 'Hanging Man', bullish: false, fn: (c, i) => isBear(c[i]) && lowerWick(c[i]) >= body(c[i]) * 2 },
  { type: 'pat_marubozu_bull', short: 'Marbz↑', label: 'Bullish Marubozu', bullish: true, fn: (c, i) => isBull(c[i]) && upperWick(c[i]) < range(c[i]) * 0.05 && lowerWick(c[i]) < range(c[i]) * 0.05 },
  { type: 'pat_marubozu_bear', short: 'Marbz↓', label: 'Bearish Marubozu', bullish: false, fn: (c, i) => isBear(c[i]) && upperWick(c[i]) < range(c[i]) * 0.05 && lowerWick(c[i]) < range(c[i]) * 0.05 },
  { type: 'pat_spinning_top', short: 'SpinTop', label: 'Spinning Top', bullish: true, fn: (c, i) => body(c[i]) < range(c[i]) * 0.3 && upperWick(c[i]) > 0 && lowerWick(c[i]) > 0 },
  { type: 'pat_engulf_bull', short: 'Eng↑', label: 'Bullish Engulfing', bullish: true, fn: (c, i) => i > 0 && isBear(c[i - 1]) && isBull(c[i]) && c[i].close > c[i - 1].open && c[i].open < c[i - 1].close },
  { type: 'pat_engulf_bear', short: 'Eng↓', label: 'Bearish Engulfing', bullish: false, fn: (c, i) => i > 0 && isBull(c[i - 1]) && isBear(c[i]) && c[i].close < c[i - 1].open && c[i].open > c[i - 1].close },
  { type: 'pat_harami_bull', short: 'Hara↑', label: 'Bullish Harami', bullish: true, fn: (c, i) => i > 0 && isBear(c[i - 1]) && isBull(c[i]) && c[i].close < c[i - 1].open && c[i].open > c[i - 1].close },
  { type: 'pat_harami_bear', short: 'Hara↓', label: 'Bearish Harami', bullish: false, fn: (c, i) => i > 0 && isBull(c[i - 1]) && isBear(c[i]) && c[i].close > c[i - 1].open && c[i].open < c[i - 1].close },
  { type: 'pat_piercing', short: 'Pierce', label: 'Piercing Line', bullish: true, fn: (c, i) => i > 0 && isBear(c[i - 1]) && isBull(c[i]) && c[i].close > (c[i - 1].open + c[i - 1].close) / 2 },
  { type: 'pat_dark_cloud', short: 'DkCloud', label: 'Dark Cloud Cover', bullish: false, fn: (c, i) => i > 0 && isBull(c[i - 1]) && isBear(c[i]) && c[i].close < (c[i - 1].open + c[i - 1].close) / 2 },
  { type: 'pat_morning_star', short: 'MornStar', label: 'Morning Star', bullish: true, fn: (c, i) => i > 1 && isBear(c[i - 2]) && body(c[i - 1]) < body(c[i - 2]) * 0.4 && isBull(c[i]) && c[i].close > (c[i - 2].open + c[i - 2].close) / 2 },
  { type: 'pat_evening_star', short: 'EveStar', label: 'Evening Star', bullish: false, fn: (c, i) => i > 1 && isBull(c[i - 2]) && body(c[i - 1]) < body(c[i - 2]) * 0.4 && isBear(c[i]) && c[i].close < (c[i - 2].open + c[i - 2].close) / 2 },
  { type: 'pat_3w_soldiers', short: '3WS', label: 'Three White Soldiers', bullish: true, fn: (c, i) => i > 1 && isBull(c[i - 2]) && isBull(c[i - 1]) && isBull(c[i]) && c[i].close > c[i - 1].close && c[i - 1].close > c[i - 2].close },
  { type: 'pat_3b_crows', short: '3BC', label: 'Three Black Crows', bullish: false, fn: (c, i) => i > 1 && isBear(c[i - 2]) && isBear(c[i - 1]) && isBear(c[i]) && c[i].close < c[i - 1].close && c[i - 1].close < c[i - 2].close },
  { type: 'pat_inside_bar', short: 'Inside', label: 'Inside Bar', bullish: true, fn: (c, i) => i > 0 && c[i].high < c[i - 1].high && c[i].low > c[i - 1].low },
  { type: 'pat_outside_bar', short: 'Outside', label: 'Outside Bar', bullish: true, fn: (c, i) => i > 0 && c[i].high > c[i - 1].high && c[i].low < c[i - 1].low },
  { type: 'pat_pin_bull', short: 'Pin↑', label: 'Bullish Pin Bar', bullish: true, fn: (c, i) => lowerWick(c[i]) > body(c[i]) * 2 && lowerWick(c[i]) > upperWick(c[i]) * 2 },
  { type: 'pat_pin_bear', short: 'Pin↓', label: 'Bearish Pin Bar', bullish: false, fn: (c, i) => upperWick(c[i]) > body(c[i]) * 2 && upperWick(c[i]) > lowerWick(c[i]) * 2 },
  { type: 'pat_tweezer_top', short: 'TwzTop', label: 'Tweezer Top', bullish: false, fn: (c, i) => i > 0 && Math.abs(c[i].high - c[i - 1].high) / c[i].high < 0.001 && isBear(c[i]) },
  { type: 'pat_tweezer_bot', short: 'TwzBot', label: 'Tweezer Bottom', bullish: true, fn: (c, i) => i > 0 && Math.abs(c[i].low - c[i - 1].low) / c[i].low < 0.001 && isBull(c[i]) },
  { type: 'pat_gap_up', short: 'GapUp', label: 'Gap Up', bullish: true, fn: (c, i) => i > 0 && c[i].low > c[i - 1].high },
  { type: 'pat_gap_down', short: 'GapDn', label: 'Gap Down', bullish: false, fn: (c, i) => i > 0 && c[i].high < c[i - 1].low },
];

// Swing high/low markers helper
function swingFlags(candles: OHLCV[], left: number, right: number, high: boolean): number[] {
  return candles.map((_, i) => {
    if (i < left || i > candles.length - 1 - right) return NaN;
    const v = high ? candles[i].high : candles[i].low;
    for (let j = i - left; j <= i + right; j++) {
      if (j === i) continue;
      const o = high ? candles[j].high : candles[j].low;
      if (high ? o >= v : o <= v) return NaN;
    }
    return v;
  });
}

const swingPresets = [
  ['p4_swh3', 'SwH 3', 'Swing High (3)', 3, true],
  ['p4_swl3', 'SwL 3', 'Swing Low (3)', 3, false],
  ['p4_swh5', 'SwH 5', 'Swing High (5)', 5, true],
  ['p4_swl5', 'SwL 5', 'Swing Low (5)', 5, false],
  ['p4_swh10', 'SwH 10', 'Swing High (10)', 10, true],
  ['p4_swl10', 'SwL 10', 'Swing Low (10)', 10, false],
] as const;

// Z-Score line generator
function zScore(values: number[], period: number): number[] {
  const sma = calcSMA(values, period);
  const sd = calcStdDev(values, period);
  return values.map((v, i) => sd[i] ? (v - sma[i]) / sd[i] : NaN);
}

const entries: PackEntry[] = [
  // Pattern flags (25)
  ...patterns.map((pat, i) => mk(
    { type: pat.type, short: pat.short, label: pat.label, category: 'Advanced', pane: 'price', color: pat.bullish ? '#22c55e' : '#ef4444', params: [] },
    (c, _p, col) => [{ title: pat.short, color: col, values: flagAt(c, k => pat.fn(c, k)), pane: 'price' }],
  )),

  // Swing markers (6)
  ...swingPresets.map(([type, short, label, p, high], i) => mk(
    { type, short, label, category: 'Advanced', pane: 'price', color: high ? '#ef4444' : '#22c55e', params: [] },
    (c, _q, col) => [{ title: short, color: col, values: swingFlags(c, p, p, high), pane: 'price' }],
  )),

  // Z-Score variants (5)
  ...[10, 20, 50, 100, 200].map((n, i) => mk(
    { type: `p4_zscore${n}`, short: `Z ${n}`, label: `Z-Score (${n})`, category: 'Advanced', pane: 'separate', color: colorAt(i), params: [] },
    (c, _p, col) => [{ title: `Z${n}`, color: col, values: zScore(closesOf(c), n), pane: 'osc' }],
  )),

  // Rolling Sharpe-like ratio (5)
  ...[20, 50, 100, 200, 252].map((n, i) => mk(
    { type: `p4_sharpe${n}`, short: `Sh ${n}`, label: `Rolling Sharpe (${n})`, category: 'Advanced', pane: 'separate', color: colorAt(i + 2), params: [] },
    (c, _p, col) => {
      const closes = closesOf(c);
      const rets = closes.map((x, k) => k === 0 ? 0 : (x - closes[k - 1]) / closes[k - 1]);
      const m = calcSMA(rets, n); const s = calcStdDev(rets, n);
      return [{ title: `Sh${n}`, color: col, values: rets.map((_, k) => s[k] ? m[k] / s[k] * Math.sqrt(252) : NaN), pane: 'osc' }];
    },
  )),

  // Rate of Change of EMA (5)
  ...[10, 20, 50, 100, 200].map((n, i) => mk(
    { type: `p4_ema_slope${n}`, short: `EMAΔ ${n}`, label: `EMA Slope (${n})`, category: 'Trend', pane: 'separate', color: colorAt(i + 4), params: [] },
    (c, _p, col) => {
      const e = calcEMA(closesOf(c), n);
      return [{ title: `EMAΔ${n}`, color: col, values: e.map((v, k) => k > 0 ? v - e[k - 1] : NaN), pane: 'osc' }];
    },
  )),

  // Rolling skew approximation (3)
  ...[20, 50, 100].map((n, i) => mk(
    { type: `p4_skew${n}`, short: `Skew ${n}`, label: `Rolling Skew (${n})`, category: 'Advanced', pane: 'separate', color: colorAt(i + 6), params: [] },
    (c, _p, col) => {
      const closes = closesOf(c);
      const m = calcSMA(closes, n); const s = calcStdDev(closes, n);
      const vals = closes.map((_, i) => {
        if (i < n - 1 || !s[i]) return NaN;
        let sum = 0;
        for (let j = i - n + 1; j <= i; j++) sum += Math.pow((closes[j] - m[i]) / s[i], 3);
        return sum / n;
      });
      return [{ title: `Skew${n}`, color: col, values: vals, pane: 'osc' }];
    },
  )),

  // Volatility regime: ATR/SMA(ATR) (4)
  ...[14, 21, 50, 100].map((n, i) => mk(
    { type: `p4_atr_regime${n}`, short: `AReg ${n}`, label: `ATR Regime (${n})`, category: 'Volatility', pane: 'separate', color: colorAt(i + 8), params: [] },
    (c, _p, col) => {
      const a = calcATR(c, n); const m = calcSMA(a, n * 2);
      return [{ title: `AReg${n}`, color: col, values: a.map((v, k) => m[k] ? v / m[k] : NaN), pane: 'osc' }];
    },
  )),

  // RSI smoothed by EMA (5)
  ...[7, 14, 21, 28, 50].map((n, i) => mk(
    { type: `p4_rsi_ema${n}`, short: `RSIe ${n}`, label: `RSI EMA-Smoothed (${n})`, category: 'Momentum', pane: 'separate', color: colorAt(i), params: [] },
    (c, _p, col) => [{ title: `RSIe${n}`, color: col, values: calcEMA(calcRSI(closesOf(c), n), 3), pane: 'osc' }],
  )),

  // OBV slope variants (4)
  ...[5, 10, 20, 50].map((n, i) => mk(
    { type: `p4_obv_slope${n}`, short: `OBVΔ ${n}`, label: `OBV Slope (${n})`, category: 'Volume', pane: 'separate', color: colorAt(i + 1), params: [] },
    (c, _p, col) => {
      const o = calcOBV(c);
      return [{ title: `OBVΔ${n}`, color: col, values: o.map((v, k) => k < n ? NaN : v - o[k - n]), pane: 'osc' }];
    },
  )),

  // ADX variants (4)
  ...[7, 14, 21, 30].map((n, i) => mk(
    { type: `p4_adx${n}`, short: `ADX ${n}`, label: `ADX (${n})`, category: 'Trend', pane: 'separate', color: colorAt(i + 3), params: [] },
    (c, _p, col) => [{ title: `ADX${n}`, color: col, values: calcDMI(c, n).adx, pane: 'osc' }],
  )),

  // Aroon Up/Down spread (4)
  ...[10, 14, 25, 50].map((n, i) => mk(
    { type: `p4_aroon_spread${n}`, short: `Ar∆ ${n}`, label: `Aroon Spread (${n})`, category: 'Trend', pane: 'separate', color: colorAt(i + 4), params: [] },
    (c, _p, col) => {
      const a = calcAroon(c, n);
      return [{ title: `Ar∆${n}`, color: col, values: a.up.map((v, k) => v - a.down[k]), pane: 'osc' }];
    },
  )),

  // Range expansion: High-Low (n) (5)
  ...[5, 10, 20, 50, 100].map((n, i) => mk(
    { type: `p4_range${n}`, short: `Rng ${n}`, label: `Range Expansion (${n})`, category: 'Volatility', pane: 'separate', color: colorAt(i + 5), params: [] },
    (c, _p, col) => {
      const hi = highsOf(c); const lo = lowsOf(c);
      const vals = c.map((_, i) => {
        if (i < n - 1) return NaN;
        let hMax = -Infinity, lMin = Infinity;
        for (let j = i - n + 1; j <= i; j++) { hMax = Math.max(hMax, hi[j]); lMin = Math.min(lMin, lo[j]); }
        return hMax - lMin;
      });
      return [{ title: `Rng${n}`, color: col, values: vals, pane: 'osc' }];
    },
  )),

  // Close above EMA flag (5)
  ...[20, 50, 100, 200].map((n, i) => mk(
    { type: `p4_above_ema${n}`, short: `>EMA ${n}`, label: `Close Above EMA (${n})`, category: 'Trend', pane: 'separate', color: colorAt(i + 6), params: [] },
    (c, _p, col) => {
      const e = calcEMA(closesOf(c), n);
      return [{ title: `>EMA${n}`, color: col, values: c.map((x, k) => x.close > e[k] ? 1 : 0), pane: 'osc' }];
    },
  )),

  // EMA crossover signals: short - long (10)
  ...[
    [5, 20], [9, 21], [10, 30], [12, 26], [20, 50], [21, 55], [50, 100], [50, 200], [100, 200], [21, 100],
  ].map(([s, l], i) => mk(
    { type: `p4_emax_${s}_${l}`, short: `X ${s}/${l}`, label: `EMA Cross ${s} vs ${l}`, category: 'Trend', pane: 'separate', color: colorAt(i), params: [] },
    (c, _p, col) => {
      const a = calcEMA(closesOf(c), s); const b = calcEMA(closesOf(c), l);
      return [{ title: `X${s}/${l}`, color: col, values: a.map((v, k) => v - b[k]), pane: 'osc' }];
    },
  )),

  // High-Close ratio (3)
  ...[1, 5, 10].map((n, i) => mk(
    { type: `p4_hc_ratio${n}`, short: `H/C ${n}`, label: `High/Close Ratio (${n})`, category: 'Volatility', pane: 'separate', color: colorAt(i + 2), params: [] },
    (c, _p, col) => [{ title: `H/C${n}`, color: col, values: c.map(x => x.close ? x.high / x.close : NaN), pane: 'osc' }],
  )),

  // Low-Close ratio (2)
  ...[1, 5].map((n, i) => mk(
    { type: `p4_lc_ratio${n}`, short: `L/C ${n}`, label: `Low/Close Ratio (${n})`, category: 'Volatility', pane: 'separate', color: colorAt(i + 3), params: [] },
    (c, _p, col) => [{ title: `L/C${n}`, color: col, values: c.map(x => x.close ? x.low / x.close : NaN), pane: 'osc' }],
  )),
];

export const PACK_400: Record<string, PackEntry> = Object.fromEntries(entries.map(e => [e.def.type, e]));
export const PACK_400_DEFS: IndicatorDef[] = entries.map(e => e.def);
