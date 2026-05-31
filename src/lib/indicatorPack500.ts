// Pack 500: 100 more indicators — statistical/quant + cycles + breadth signals.
import type { IndicatorDef } from './indicatorLibrary';
import type { OHLCV } from './technicalIndicators';
import { calcSMA, calcEMA, calcRSI, calcATR } from './technicalIndicators';
import { calcStdDev, calcLinearRegression } from './extendedIndicators';

type Line = { title: string; color: string; values: number[]; pane?: 'price' | 'osc'; dash?: boolean };
type Renderer = (candles: OHLCV[], p: Record<string, number>, color: string) => Line[];
type PackEntry = { def: IndicatorDef; render: Renderer };

const closesOf = (c: OHLCV[]) => c.map(x => x.close);
const volsOf = (c: OHLCV[]) => c.map(x => x.volume ?? 0);
const palette = ['#3b82f6', '#22d3ee', '#a78bfa', '#fb7185', '#facc15', '#84cc16', '#f97316', '#ec4899', '#10b981', '#8b5cf6'];
const colorAt = (i: number) => palette[i % palette.length];
const mk = (def: IndicatorDef, render: Renderer): PackEntry => ({ def, render });

// Returns array of percentage returns
function returns(closes: number[]): number[] {
  return closes.map((v, i) => i === 0 ? 0 : (v - closes[i - 1]) / closes[i - 1]);
}

// Rolling sum
function rollSum(arr: number[], n: number): number[] {
  return arr.map((_, i) => {
    if (i < n - 1) return NaN;
    let s = 0;
    for (let j = i - n + 1; j <= i; j++) s += arr[j] || 0;
    return s;
  });
}

// Sine wave fit (Ehlers-style super smoother approximation)
function ehlersSuperSmoother(values: number[], period: number): number[] {
  const a1 = Math.exp(-1.414 * Math.PI / period);
  const b1 = 2 * a1 * Math.cos(1.414 * Math.PI / period);
  const c2 = b1; const c3 = -a1 * a1; const c1 = 1 - c2 - c3;
  const out = new Array(values.length).fill(NaN);
  for (let i = 2; i < values.length; i++) {
    out[i] = c1 * ((values[i] + values[i - 1]) / 2) + c2 * (out[i - 1] || values[i - 1]) + c3 * (out[i - 2] || values[i - 2]);
  }
  return out;
}

// Detrended Price Oscillator
function dpo(closes: number[], n: number): number[] {
  const s = calcSMA(closes, n);
  const shift = Math.floor(n / 2) + 1;
  return closes.map((v, i) => {
    const idx = i + shift;
    return idx < s.length && !isNaN(s[idx]) ? v - s[idx] : NaN;
  });
}

const entries: PackEntry[] = [
  // Ehlers Super Smoother (5)
  ...[10, 20, 50, 100, 200].map((n, i) => mk(
    { type: `p5_ess${n}`, short: `ESS ${n}`, label: `Ehlers Super Smoother (${n})`, category: 'Trend', pane: 'price', color: colorAt(i), params: [] },
    (c, _p, col) => [{ title: `ESS${n}`, color: col, values: ehlersSuperSmoother(closesOf(c), n), pane: 'price' }],
  )),

  // DPO (5)
  ...[10, 14, 21, 50, 100].map((n, i) => mk(
    { type: `p5_dpo${n}`, short: `DPO ${n}`, label: `Detrended Price Osc (${n})`, category: 'Momentum', pane: 'separate', color: colorAt(i + 1), params: [] },
    (c, _p, col) => [{ title: `DPO${n}`, color: col, values: dpo(closesOf(c), n), pane: 'osc' }],
  )),

  // Rolling Variance (5)
  ...[10, 20, 50, 100, 200].map((n, i) => mk(
    { type: `p5_var${n}`, short: `Var ${n}`, label: `Rolling Variance (${n})`, category: 'Advanced', pane: 'separate', color: colorAt(i + 2), params: [] },
    (c, _p, col) => {
      const sd = calcStdDev(closesOf(c), n);
      return [{ title: `Var${n}`, color: col, values: sd.map(v => v * v), pane: 'osc' }];
    },
  )),

  // Cumulative return (3)
  ...[20, 50, 100].map((n, i) => mk(
    { type: `p5_cumret${n}`, short: `ΣR ${n}`, label: `Cumulative Return (${n})`, category: 'Momentum', pane: 'separate', color: colorAt(i + 3), params: [] },
    (c, _p, col) => {
      const r = returns(closesOf(c));
      return [{ title: `ΣR${n}`, color: col, values: rollSum(r, n).map(v => v * 100), pane: 'osc' }];
    },
  )),

  // Max drawdown rolling (3)
  ...[20, 50, 100].map((n, i) => mk(
    { type: `p5_maxdd${n}`, short: `MDD ${n}`, label: `Max Drawdown (${n})`, category: 'Advanced', pane: 'separate', color: colorAt(i + 4), params: [] },
    (c, _p, col) => {
      const closes = closesOf(c);
      const vals = closes.map((_, i) => {
        if (i < n - 1) return NaN;
        let peak = -Infinity, dd = 0;
        for (let j = i - n + 1; j <= i; j++) {
          if (closes[j] > peak) peak = closes[j];
          const d = (closes[j] - peak) / peak;
          if (d < dd) dd = d;
        }
        return dd * 100;
      });
      return [{ title: `MDD${n}`, color: col, values: vals, pane: 'osc' }];
    },
  )),

  // Linear regression slope (5)
  ...[10, 20, 50, 100, 200].map((n, i) => mk(
    { type: `p5_lr_slope${n}`, short: `LRΔ ${n}`, label: `LinReg Slope (${n})`, category: 'Trend', pane: 'separate', color: colorAt(i + 5), params: [] },
    (c, _p, col) => {
      const lr = calcLinearRegression(closesOf(c), n);
      return [{ title: `LRΔ${n}`, color: col, values: lr.map((v, k) => k > 0 ? v - lr[k - 1] : NaN), pane: 'osc' }];
    },
  )),

  // Volume Z-Score (4)
  ...[10, 20, 50, 100].map((n, i) => mk(
    { type: `p5_volz${n}`, short: `VolZ ${n}`, label: `Volume Z-Score (${n})`, category: 'Volume', pane: 'separate', color: colorAt(i + 6), params: [] },
    (c, _p, col) => {
      const v = volsOf(c); const m = calcSMA(v, n); const sd = calcStdDev(v, n);
      return [{ title: `VolZ${n}`, color: col, values: v.map((x, k) => sd[k] ? (x - m[k]) / sd[k] : NaN), pane: 'osc' }];
    },
  )),

  // High water mark (3)
  ...[20, 100, 252].map((n, i) => mk(
    { type: `p5_hwm${n}`, short: `HWM ${n}`, label: `High Water Mark (${n})`, category: 'Trend', pane: 'price', color: colorAt(i + 7), params: [] },
    (c, _p, col) => {
      const closes = closesOf(c);
      const vals = closes.map((_, i) => {
        if (i < n - 1) return NaN;
        let m = -Infinity;
        for (let j = i - n + 1; j <= i; j++) m = Math.max(m, closes[j]);
        return m;
      });
      return [{ title: `HWM${n}`, color: col, values: vals, pane: 'price' }];
    },
  )),

  // Streak counter — consecutive up/down (2)
  mk({ type: 'p5_up_streak', short: 'Up#', label: 'Up Streak Count', category: 'Momentum', pane: 'separate', color: '#22c55e', params: [] },
    (c, _p, col) => {
      const vals: number[] = []; let s = 0;
      for (let i = 0; i < c.length; i++) { s = i > 0 && c[i].close > c[i - 1].close ? s + 1 : 0; vals.push(s); }
      return [{ title: 'Up#', color: col, values: vals, pane: 'osc' }];
    }),
  mk({ type: 'p5_down_streak', short: 'Dn#', label: 'Down Streak Count', category: 'Momentum', pane: 'separate', color: '#ef4444', params: [] },
    (c, _p, col) => {
      const vals: number[] = []; let s = 0;
      for (let i = 0; i < c.length; i++) { s = i > 0 && c[i].close < c[i - 1].close ? s + 1 : 0; vals.push(s); }
      return [{ title: 'Dn#', color: col, values: vals, pane: 'osc' }];
    }),

  // RSI cross 50 signal (5)
  ...[7, 14, 21, 30, 50].map((n, i) => mk(
    { type: `p5_rsi50${n}`, short: `R-50 ${n}`, label: `RSI Above 50 (${n})`, category: 'Momentum', pane: 'separate', color: colorAt(i + 8), params: [] },
    (c, _p, col) => {
      const r = calcRSI(closesOf(c), n);
      return [{ title: `R-50${n}`, color: col, values: r.map(v => v - 50), pane: 'osc' }];
    },
  )),

  // ATR normalized by close (5)
  ...[5, 14, 21, 50, 100].map((n, i) => mk(
    { type: `p5_atr_norm${n}`, short: `ATRn ${n}`, label: `Normalized ATR (${n})`, category: 'Volatility', pane: 'separate', color: colorAt(i + 1), params: [] },
    (c, _p, col) => {
      const a = calcATR(c, n);
      return [{ title: `ATRn${n}`, color: col, values: a.map((v, k) => c[k].close ? (v / c[k].close) * 1000 : NaN), pane: 'osc' }];
    },
  )),

  // Volume EMA (5)
  ...[5, 10, 20, 50, 200].map((n, i) => mk(
    { type: `p5_vol_ema${n}`, short: `VolE ${n}`, label: `Volume EMA (${n})`, category: 'Volume', pane: 'separate', color: colorAt(i + 2), params: [] },
    (c, _p, col) => [{ title: `VolE${n}`, color: col, values: calcEMA(volsOf(c), n), pane: 'osc' }],
  )),

  // Close - EMA distance % (5)
  ...[20, 50, 100, 200, 500].map((n, i) => mk(
    { type: `p5_dist_ema${n}`, short: `dEMA ${n}`, label: `Distance from EMA % (${n})`, category: 'Trend', pane: 'separate', color: colorAt(i + 3), params: [] },
    (c, _p, col) => {
      const e = calcEMA(closesOf(c), n);
      return [{ title: `dEMA${n}`, color: col, values: c.map((x, k) => e[k] ? ((x.close - e[k]) / e[k]) * 100 : NaN), pane: 'osc' }];
    },
  )),

  // Rate of EMA acceleration (5)
  ...[10, 20, 50, 100, 200].map((n, i) => mk(
    { type: `p5_ema_acc${n}`, short: `EMA² ${n}`, label: `EMA Acceleration (${n})`, category: 'Trend', pane: 'separate', color: colorAt(i + 4), params: [] },
    (c, _p, col) => {
      const e = calcEMA(closesOf(c), n);
      const d = e.map((v, k) => k > 0 ? v - e[k - 1] : NaN);
      return [{ title: `EMA²${n}`, color: col, values: d.map((v, k) => k > 0 ? v - d[k - 1] : NaN), pane: 'osc' }];
    },
  )),

  // High-Low spread pct (4)
  ...[1, 5, 10, 20].map((n, i) => mk(
    { type: `p5_hl_pct${n}`, short: `HL% ${n}`, label: `High-Low Spread % (${n})`, category: 'Volatility', pane: 'separate', color: colorAt(i + 5), params: [] },
    (c, _p, col) => {
      if (n === 1) return [{ title: `HL%${n}`, color: col, values: c.map(x => x.close ? ((x.high - x.low) / x.close) * 100 : NaN), pane: 'osc' }];
      const vals = c.map((_, i) => {
        if (i < n - 1) return NaN;
        let h = -Infinity, l = Infinity;
        for (let j = i - n + 1; j <= i; j++) { h = Math.max(h, c[j].high); l = Math.min(l, c[j].low); }
        return c[i].close ? ((h - l) / c[i].close) * 100 : NaN;
      });
      return [{ title: `HL%${n}`, color: col, values: vals, pane: 'osc' }];
    },
  )),

  // Volume rate of change (4)
  ...[5, 10, 20, 50].map((n, i) => mk(
    { type: `p5_vol_roc${n}`, short: `VolROC ${n}`, label: `Volume ROC (${n})`, category: 'Volume', pane: 'separate', color: colorAt(i + 6), params: [] },
    (c, _p, col) => {
      const v = volsOf(c);
      return [{ title: `VolROC${n}`, color: col, values: v.map((x, k) => k < n || !v[k - n] ? NaN : ((x - v[k - n]) / v[k - n]) * 100), pane: 'osc' }];
    },
  )),

  // Money flow proxy: close * volume EMA (3)
  ...[10, 20, 50].map((n, i) => mk(
    { type: `p5_dollar_vol${n}`, short: `$Vol ${n}`, label: `Dollar Volume EMA (${n})`, category: 'Volume', pane: 'separate', color: colorAt(i + 7), params: [] },
    (c, _p, col) => [{ title: `$Vol${n}`, color: col, values: calcEMA(c.map(x => x.close * (x.volume ?? 0)), n), pane: 'osc' }],
  )),

  // Bullish/Bearish bar ratio rolling (3)
  ...[10, 20, 50].map((n, i) => mk(
    { type: `p5_bull_ratio${n}`, short: `Bull% ${n}`, label: `Bullish Bar Ratio (${n})`, category: 'Momentum', pane: 'separate', color: colorAt(i + 8), params: [] },
    (c, _p, col) => {
      const f = c.map(x => x.close > x.open ? 1 : 0);
      return [{ title: `Bull%${n}`, color: col, values: f.map((_, i) => {
        if (i < n - 1) return NaN;
        let s = 0; for (let j = i - n + 1; j <= i; j++) s += f[j];
        return (s / n) * 100;
      }), pane: 'osc' }];
    },
  )),

  // Hourly seasonality proxy: SMA over week-day spans (1 simple)
  mk({ type: 'p5_close_z_long', short: 'ZC 252', label: 'Long-term Close Z-Score (252)', category: 'Advanced', pane: 'separate', color: '#a855f7', params: [] },
    (c, _p, col) => {
      const closes = closesOf(c);
      const m = calcSMA(closes, 252); const s = calcStdDev(closes, 252);
      return [{ title: 'ZC252', color: col, values: closes.map((v, i) => s[i] ? (v - m[i]) / s[i] : NaN), pane: 'osc' }];
    }),

  // Trend strength composite (5)
  ...[20, 50, 100, 200, 500].map((n, i) => mk(
    { type: `p5_trend_strength${n}`, short: `TS ${n}`, label: `Trend Strength (${n})`, category: 'Trend', pane: 'separate', color: colorAt(i), params: [] },
    (c, _p, col) => {
      const e = calcEMA(closesOf(c), n); const sd = calcStdDev(closesOf(c), n);
      return [{ title: `TS${n}`, color: col, values: c.map((x, k) => sd[k] ? (x.close - e[k]) / sd[k] : NaN), pane: 'osc' }];
    },
  )),

  // Range position % (where in range) (4)
  ...[10, 20, 50, 100].map((n, i) => mk(
    { type: `p5_range_pos${n}`, short: `RP ${n}`, label: `Range Position % (${n})`, category: 'Momentum', pane: 'separate', color: colorAt(i + 2), params: [] },
    (c, _p, col) => {
      const vals = c.map((_, i) => {
        if (i < n - 1) return NaN;
        let h = -Infinity, l = Infinity;
        for (let j = i - n + 1; j <= i; j++) { h = Math.max(h, c[j].high); l = Math.min(l, c[j].low); }
        return h === l ? 50 : ((c[i].close - l) / (h - l)) * 100;
      });
      return [{ title: `RP${n}`, color: col, values: vals, pane: 'osc' }];
    },
  )),

  // Smoothed RSI with super smoother (4)
  ...[7, 14, 21, 50].map((n, i) => mk(
    { type: `p5_rsi_ess${n}`, short: `RSIess ${n}`, label: `RSI Ehlers-Smoothed (${n})`, category: 'Momentum', pane: 'separate', color: colorAt(i + 3), params: [] },
    (c, _p, col) => [{ title: `RSIess${n}`, color: col, values: ehlersSuperSmoother(calcRSI(closesOf(c), n), 10), pane: 'osc' }],
  )),

  // Price percentile rank rolling (4)
  ...[20, 50, 100, 252].map((n, i) => mk(
    { type: `p5_pct_rank${n}`, short: `PR ${n}`, label: `Percentile Rank (${n})`, category: 'Advanced', pane: 'separate', color: colorAt(i + 4), params: [] },
    (c, _p, col) => {
      const closes = closesOf(c);
      const vals = closes.map((_, i) => {
        if (i < n - 1) return NaN;
        let cnt = 0;
        for (let j = i - n + 1; j < i; j++) if (closes[j] < closes[i]) cnt++;
        return (cnt / (n - 1)) * 100;
      });
      return [{ title: `PR${n}`, color: col, values: vals, pane: 'osc' }];
    },
  )),

  // Median price (3)
  ...[5, 10, 20].map((n, i) => mk(
    { type: `p5_median${n}`, short: `Med ${n}`, label: `Rolling Median (${n})`, category: 'Trend', pane: 'price', color: colorAt(i + 5), params: [] },
    (c, _p, col) => {
      const closes = closesOf(c);
      const vals = closes.map((_, i) => {
        if (i < n - 1) return NaN;
        const slice = closes.slice(i - n + 1, i + 1).sort((a, b) => a - b);
        const mid = Math.floor(slice.length / 2);
        return slice.length % 2 ? slice[mid] : (slice[mid - 1] + slice[mid]) / 2;
      });
      return [{ title: `Med${n}`, color: col, values: vals, pane: 'price' }];
    },
  )),
];

export const PACK_500: Record<string, PackEntry> = Object.fromEntries(entries.map(e => [e.def.type, e]));
export const PACK_500_DEFS: IndicatorDef[] = entries.map(e => e.def);
