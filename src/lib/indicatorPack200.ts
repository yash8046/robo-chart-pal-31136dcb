// Second registry expansion: 100 more preset indicators.
// Uses compact factories so every entry is searchable in the modal and renderable
// by the generic chart renderer without adding a 100-case switch statement.

import type { IndicatorDef } from './indicatorLibrary';
import type { OHLCV } from './technicalIndicators';
import { calcSMA, calcEMA, calcRSI, calcATR, calcBollingerBands } from './technicalIndicators';
import {
  calcWMA, calcHMA, calcVWMA, calcCCI, calcMomentum, calcROC, calcWilliamsR,
  calcMFI, calcKeltner, calcDonchian, calcStdDev, calcAroon, calcDMI, calcOBV,
} from './extendedIndicators';

type Line = { title: string; color: string; values: number[]; pane?: 'price' | 'osc'; dash?: boolean };
type Renderer = (candles: OHLCV[], p: Record<string, number>, color: string) => Line[];
type PackEntry = { def: IndicatorDef; render: Renderer };

const closesOf = (c: OHLCV[]) => c.map(x => x.close);
const highsOf = (c: OHLCV[]) => c.map(x => x.high);
const lowsOf = (c: OHLCV[]) => c.map(x => x.low);
const volsOf = (c: OHLCV[]) => c.map(x => x.volume ?? 0);

const palette = ['#22d3ee', '#60a5fa', '#818cf8', '#a78bfa', '#f472b6', '#fb7185', '#fb923c', '#facc15', '#84cc16', '#34d399'];
const colorAt = (i: number) => palette[i % palette.length];

function rollingMax(arr: number[], n: number): number[] {
  return arr.map((_, i) => {
    if (i < n - 1) return NaN;
    let m = -Infinity;
    for (let j = i - n + 1; j <= i; j++) m = Math.max(m, arr[j]);
    return m;
  });
}

function rollingMin(arr: number[], n: number): number[] {
  return arr.map((_, i) => {
    if (i < n - 1) return NaN;
    let m = Infinity;
    for (let j = i - n + 1; j <= i; j++) m = Math.min(m, arr[j]);
    return m;
  });
}

const mk = (def: IndicatorDef, render: Renderer): PackEntry => ({ def, render });

const maPreset = (kind: 'ema' | 'sma' | 'wma' | 'hma' | 'vwma', period: number, i: number): PackEntry => {
  const label = kind.toUpperCase();
  const fn = (c: OHLCV[]) => {
    const closes = closesOf(c);
    if (kind === 'ema') return calcEMA(closes, period);
    if (kind === 'sma') return calcSMA(closes, period);
    if (kind === 'wma') return calcWMA(closes, period);
    if (kind === 'hma') return calcHMA(closes, period);
    return calcVWMA(c, period);
  };
  return mk(
    { type: `p2_${kind}${period}`, short: `${label} ${period}`, label: `${label} (${period})`, category: 'Trend', pane: 'price', color: colorAt(i), params: [] },
    (c, _p, col) => [{ title: `${label}${period}`, color: col, values: fn(c), pane: 'price' }],
  );
};

const oscPreset = (
  type: string,
  short: string,
  label: string,
  period: number,
  category: IndicatorDef['category'],
  compute: (c: OHLCV[], period: number) => number[],
  i: number,
): PackEntry => mk(
  { type, short, label, category, pane: 'separate', color: colorAt(i), params: [] },
  (c, _p, col) => [{ title: short, color: col, values: compute(c, period), pane: 'osc' }],
);

const channelMetric = (
  type: string,
  short: string,
  label: string,
  period: number,
  compute: (c: OHLCV[], period: number) => number[],
  i: number,
  pane: 'price' | 'separate' = 'separate',
  category: IndicatorDef['category'] = 'Volatility',
): PackEntry => mk(
  { type, short, label, category, pane, color: colorAt(i), params: [] },
  (c, _p, col) => [{ title: short, color: col, values: compute(c, period), pane: pane === 'price' ? 'price' : 'osc' }],
);

const entries: PackEntry[] = [
  ...[3, 6, 10, 13, 15, 18, 24, 30, 34, 40, 55, 89, 144, 169, 233].map((n, i) => maPreset('ema', n, i)),
  ...[3, 6, 10, 13, 15, 18, 24, 30, 34, 40, 55, 89, 144, 169, 233].map((n, i) => maPreset('sma', n, i + 15)),
  ...[
    ['wma', 9], ['wma', 21], ['wma', 100], ['wma', 144],
    ['hma', 9], ['hma', 21], ['hma', 200],
    ['vwma', 9], ['vwma', 21], ['vwma', 100],
  ].map(([kind, n], i) => maPreset(kind as 'wma' | 'hma' | 'vwma', n as number, i + 30)),

  ...[3, 10, 13, 30].map((n, i) => oscPreset(`p2_rsi${n}`, `RSI ${n}`, `RSI (${n})`, n, 'Momentum', (c, p) => calcRSI(closesOf(c), p), i + 40)),
  ...[3, 10, 100].map((n, i) => oscPreset(`p2_roc${n}`, `ROC ${n}`, `Rate of Change (${n})`, n, 'Momentum', (c, p) => calcROC(closesOf(c), p), i + 44)),
  ...[3, 12, 100].map((n, i) => oscPreset(`p2_mom${n}`, `MOM ${n}`, `Momentum (${n})`, n, 'Momentum', (c, p) => calcMomentum(closesOf(c), p), i + 47)),
  ...[10, 50].map((n, i) => oscPreset(`p2_willr${n}`, `%R ${n}`, `Williams %R (${n})`, n, 'Momentum', (c, p) => calcWilliamsR(c, p), i + 50)),
  ...[10, 100].map((n, i) => oscPreset(`p2_cci${n}`, `CCI ${n}`, `CCI (${n})`, n, 'Momentum', (c, p) => calcCCI(c, p), i + 52)),
  oscPreset('p2_mfi10', 'MFI 10', 'Money Flow Index (10)', 10, 'Volume', (c, p) => calcMFI(c, p), 54),

  ...[7, 21, 100].map((n, i) => oscPreset(`p2_atr${n}`, `ATR ${n}`, `Average True Range (${n})`, n, 'Volatility', (c, p) => calcATR(c, p), i + 55)),
  ...[7, 21, 100].map((n, i) => channelMetric(`p2_atr_pct${n}`, `ATR% ${n}`, `ATR Percent (${n})`, n, (c, p) => calcATR(c, p).map((v, k) => c[k].close ? (v / c[k].close) * 100 : NaN), i + 58)),
  ...[10, 50, 100].map((n, i) => channelMetric(`p2_bb_width${n}`, `BBW ${n}`, `Bollinger Width (${n})`, n, (c, p) => {
    const b = calcBollingerBands(closesOf(c), p, 2);
    return b.map(x => x.middle ? ((x.upper - x.lower) / x.middle) * 100 : NaN);
  }, i + 61)),
  ...[10, 50].map((n, i) => channelMetric(`p2_kc_width${n}`, `KCW ${n}`, `Keltner Width (${n})`, n, (c, p) => calcKeltner(c, p, 2).map(x => x.upper - x.lower), i + 64)),
  ...[10, 50].map((n, i) => channelMetric(`p2_dc_width${n}`, `DCW ${n}`, `Donchian Width (${n})`, n, (c, p) => calcDonchian(c, p).map(x => x.upper - x.lower), i + 66)),
  ...[10, 100].map((n, i) => channelMetric(`p2_stddev${n}`, `σ ${n}`, `Standard Deviation (${n})`, n, (c, p) => calcStdDev(closesOf(c), p), i + 68, 'separate', 'Advanced')),

  ...[10, 50, 100].map((n, i) => channelMetric(`p2_highest${n}`, `HH ${n}`, `Highest High (${n})`, n, (c, p) => rollingMax(highsOf(c), p), i + 70, 'price', 'Advanced')),
  ...[10, 50, 100].map((n, i) => channelMetric(`p2_lowest${n}`, `LL ${n}`, `Lowest Low (${n})`, n, (c, p) => rollingMin(lowsOf(c), p), i + 73, 'price', 'Advanced')),
  ...[10, 50, 100].map((n, i) => channelMetric(`p2_mid${n}`, `Mid ${n}`, `High/Low Midline (${n})`, n, (c, p) => {
    const hi = rollingMax(highsOf(c), p); const lo = rollingMin(lowsOf(c), p);
    return hi.map((v, k) => (v + lo[k]) / 2);
  }, i + 76, 'price', 'Trend')),
  ...[20, 50].map((n, i) => channelMetric(`p2_close_sma_ratio${n}`, `C/SMA ${n}`, `Close to SMA Ratio (${n})`, n, (c, p) => {
    const s = calcSMA(closesOf(c), p);
    return c.map((x, k) => s[k] ? (x.close / s[k]) * 100 : NaN);
  }, i + 79, 'separate', 'Momentum')),
  ...[20, 50].map((n, i) => channelMetric(`p2_close_ema_ratio${n}`, `C/EMA ${n}`, `Close to EMA Ratio (${n})`, n, (c, p) => {
    const e = calcEMA(closesOf(c), p);
    return c.map((x, k) => e[k] ? (x.close / e[k]) * 100 : NaN);
  }, i + 81, 'separate', 'Momentum')),
  channelMetric('p2_true_range_pct', 'TR%', 'True Range Percent', 1, (c) => c.map((x, i) => {
    const prev = i > 0 ? c[i - 1].close : x.close;
    const tr = Math.max(x.high - x.low, Math.abs(x.high - prev), Math.abs(x.low - prev));
    return x.close ? (tr / x.close) * 100 : NaN;
  }), 83, 'separate', 'Volatility'),
  channelMetric('p2_hl_range_ratio', 'HL Ratio', 'High/Low Range Ratio', 1, (c) => c.map(x => x.low ? x.high / x.low : NaN), 84, 'separate', 'Volatility'),

  ...[7, 25].map((n, i) => mk(
    { type: `p2_aroon${n}`, short: `Aroon ${n}`, label: `Aroon (${n})`, category: 'Trend', pane: 'separate', color: colorAt(i + 85), params: [] },
    (c) => {
      const a = calcAroon(c, n);
      return [{ title: 'Up', color: '#22c55e', values: a.up, pane: 'osc' }, { title: 'Down', color: '#ef4444', values: a.down, pane: 'osc' }];
    },
  )),
  ...[7, 25].map((n, i) => channelMetric(`p2_aroon_osc${n}`, `AroonO ${n}`, `Aroon Oscillator (${n})`, n, (c, p) => {
    const a = calcAroon(c, p);
    return a.up.map((v, k) => v - a.down[k]);
  }, i + 87, 'separate', 'Trend')),
  ...[7, 21].map((n, i) => oscPreset(`p2_dmi_plus${n}`, `+DI ${n}`, `Directional Index +DI (${n})`, n, 'Trend', (c, p) => calcDMI(c, p).plusDI, i + 89)),
  ...[7, 21].map((n, i) => oscPreset(`p2_dmi_minus${n}`, `-DI ${n}`, `Directional Index -DI (${n})`, n, 'Trend', (c, p) => calcDMI(c, p).minusDI, i + 91)),
  ...[7, 21].map((n, i) => oscPreset(`p2_dmi_diff${n}`, `DIΔ ${n}`, `DI Difference (${n})`, n, 'Trend', (c, p) => {
    const d = calcDMI(c, p);
    return d.plusDI.map((v, k) => v - d.minusDI[k]);
  }, i + 93)),
  ...[10, 50].map((n, i) => oscPreset(`p2_volume_sma${n}`, `VolSMA ${n}`, `Volume SMA (${n})`, n, 'Volume', (c, p) => calcSMA(volsOf(c), p), i + 95)),
  ...[10, 50].map((n, i) => oscPreset(`p2_volume_ratio${n}`, `VolR ${n}`, `Volume Ratio (${n})`, n, 'Volume', (c, p) => {
    const v = volsOf(c); const s = calcSMA(v, p);
    return v.map((x, k) => s[k] ? x / s[k] : NaN);
  }, i + 97)),
  oscPreset('p2_obv_slope10', 'OBVΔ 10', 'OBV Slope (10)', 10, 'Volume', (c, p) => {
    const obv = calcOBV(c);
    return obv.map((v, i) => i < p ? NaN : v - obv[i - p]);
  }, 99),
];

export const PACK_200: Record<string, PackEntry> = Object.fromEntries(entries.map((entry) => [entry.def.type, entry]));
export const PACK_200_DEFS: IndicatorDef[] = entries.map((entry) => entry.def);