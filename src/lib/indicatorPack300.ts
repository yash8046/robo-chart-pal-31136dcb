// Pack 300: 100 more indicators — advanced MA family + extended oscillators.
import type { IndicatorDef } from './indicatorLibrary';
import type { OHLCV } from './technicalIndicators';
import { calcSMA, calcEMA, calcRSI, calcATR, calcBollingerBands } from './technicalIndicators';
import {
  calcDEMA, calcTEMA, calcALMA, calcKAMA, calcZLEMA, calcT3, calcSMMA, calcLSMA, calcMcGinley,
  calcStochRSI, calcStochastic, calcChandelier, calcBBPercentB, calcBBWidth,
  calcCMF, calcAD, calcMomentum, calcROC, calcWilliamsR, calcCCI, calcMFI,
} from './extendedIndicators';

type Line = { title: string; color: string; values: number[]; pane?: 'price' | 'osc'; dash?: boolean };
type Renderer = (candles: OHLCV[], p: Record<string, number>, color: string) => Line[];
type PackEntry = { def: IndicatorDef; render: Renderer };

const closesOf = (c: OHLCV[]) => c.map(x => x.close);
const palette = ['#60a5fa', '#a78bfa', '#34d399', '#fbbf24', '#fb7185', '#22d3ee', '#f472b6', '#facc15', '#84cc16', '#fb923c'];
const colorAt = (i: number) => palette[i % palette.length];

const mk = (def: IndicatorDef, render: Renderer): PackEntry => ({ def, render });

const maEntry = (
  prefix: string, kind: string, period: number, i: number,
  fn: (c: OHLCV[]) => number[],
): PackEntry => mk(
  { type: `p3_${prefix}${period}`, short: `${kind} ${period}`, label: `${kind} (${period})`, category: 'Trend', pane: 'price', color: colorAt(i), params: [] },
  (c, _p, col) => [{ title: `${kind}${period}`, color: col, values: fn(c), pane: 'price' }],
);

const oscEntry = (
  type: string, short: string, label: string, category: IndicatorDef['category'],
  fn: (c: OHLCV[]) => number[], i: number,
): PackEntry => mk(
  { type, short, label, category, pane: 'separate', color: colorAt(i), params: [] },
  (c, _p, col) => [{ title: short, color: col, values: fn(c), pane: 'osc' }],
);

const entries: PackEntry[] = [
  // DEMA / TEMA / ALMA / KAMA / ZLEMA / T3 / SMMA / LSMA / McGinley presets (45)
  ...[5, 9, 14, 21, 50].map((n, i) => maEntry('dema', 'DEMA', n, i, c => calcDEMA(closesOf(c), n))),
  ...[5, 9, 14, 21, 50].map((n, i) => maEntry('tema', 'TEMA', n, i + 5, c => calcTEMA(closesOf(c), n))),
  ...[9, 14, 21, 50, 100].map((n, i) => maEntry('alma', 'ALMA', n, i + 10, c => calcALMA(closesOf(c), n))),
  ...[10, 20, 30, 50, 100].map((n, i) => maEntry('kama', 'KAMA', n, i + 15, c => calcKAMA(closesOf(c), n))),
  ...[9, 14, 21, 50, 100].map((n, i) => maEntry('zlema', 'ZLEMA', n, i + 20, c => calcZLEMA(closesOf(c), n))),
  ...[5, 8, 13, 21, 34].map((n, i) => maEntry('t3', 'T3', n, i + 25, c => calcT3(closesOf(c), n))),
  ...[9, 14, 21, 50, 100].map((n, i) => maEntry('smma', 'SMMA', n, i + 30, c => calcSMMA(closesOf(c), n))),
  ...[9, 14, 21, 50, 100].map((n, i) => maEntry('lsma', 'LSMA', n, i + 35, c => calcLSMA(closesOf(c), n))),
  ...[10, 14, 21, 30, 50].map((n, i) => maEntry('mcg', 'McGinley', n, i + 40, c => calcMcGinley(closesOf(c), n))),

  // Stochastic variants (10)
  ...[5, 14, 21].map((n, i) => oscEntry(`p3_stoch_k${n}`, `%K ${n}`, `Stochastic %K (${n})`, 'Momentum', c => calcStochastic(c, n, 3, 3).k, i + 45)),
  ...[5, 14, 21].map((n, i) => oscEntry(`p3_stoch_d${n}`, `%D ${n}`, `Stochastic %D (${n})`, 'Momentum', c => calcStochastic(c, n, 3, 3).d, i + 48)),
  ...[7, 14].map((n, i) => oscEntry(`p3_stochrsi_k${n}`, `SR%K ${n}`, `StochRSI %K (${n})`, 'Momentum', c => calcStochRSI(closesOf(c), n, n, 3, 3).k, i + 51)),
  ...[7, 14].map((n, i) => oscEntry(`p3_stochrsi_d${n}`, `SR%D ${n}`, `StochRSI %D (${n})`, 'Momentum', c => calcStochRSI(closesOf(c), n, n, 3, 3).d, i + 53)),

  // RSI/CCI/MFI/WillR/MOM/ROC extended periods (20)
  ...[2, 4, 5, 7, 9, 21, 50].map((n, i) => oscEntry(`p3_rsi${n}`, `RSI ${n}`, `RSI (${n})`, 'Momentum', c => calcRSI(closesOf(c), n), i + 55)),
  ...[5, 30, 50].map((n, i) => oscEntry(`p3_cci${n}`, `CCI ${n}`, `CCI (${n})`, 'Momentum', c => calcCCI(c, n), i + 62)),
  ...[5, 7, 21, 50].map((n, i) => oscEntry(`p3_mfi${n}`, `MFI ${n}`, `MFI (${n})`, 'Volume', c => calcMFI(c, n), i + 65)),
  ...[7, 21, 30].map((n, i) => oscEntry(`p3_willr${n}`, `%R ${n}`, `Williams %R (${n})`, 'Momentum', c => calcWilliamsR(c, n), i + 69)),
  ...[5, 20].map((n, i) => oscEntry(`p3_mom${n}`, `MOM ${n}`, `Momentum (${n})`, 'Momentum', c => calcMomentum(closesOf(c), n), i + 72)),
  ...[5, 30].map((n, i) => oscEntry(`p3_roc${n}`, `ROC ${n}`, `ROC (${n})`, 'Momentum', c => calcROC(closesOf(c), n), i + 74)),

  // ATR variants (5)
  ...[3, 5, 9, 50, 200].map((n, i) => oscEntry(`p3_atr${n}`, `ATR ${n}`, `ATR (${n})`, 'Volatility', c => calcATR(c, n), i + 76)),

  // BB %B / Width variants (8)
  ...[10, 14, 30, 50].map((n, i) => oscEntry(`p3_bbpctb${n}`, `%B ${n}`, `Bollinger %B (${n})`, 'Volatility', c => calcBBPercentB(closesOf(c), n, 2), i + 81)),
  ...[10, 14, 30, 50].map((n, i) => oscEntry(`p3_bbw${n}`, `BBW ${n}`, `Bollinger Width (${n})`, 'Volatility', c => calcBBWidth(closesOf(c), n, 2), i + 85)),

  // Chandelier offsets (4)
  ...[10, 14, 22, 30].map((n, i) => mk(
    { type: `p3_ce_long${n}`, short: `CE-L ${n}`, label: `Chandelier Exit Long (${n})`, category: 'Volatility', pane: 'price', color: colorAt(i + 89), params: [] },
    (c, _p, col) => [{ title: `CE-L${n}`, color: col, values: calcChandelier(c, n, 3).long, pane: 'price' }],
  )),

  // CMF / AD variants (6)
  ...[10, 20, 50].map((n, i) => oscEntry(`p3_cmf${n}`, `CMF ${n}`, `Chaikin Money Flow (${n})`, 'Volume', c => calcCMF(c, n), i + 93)),
  ...[10, 50, 200].map((n, i) => oscEntry(`p3_ad_sma${n}`, `AD/SMA ${n}`, `A/D Smoothed (${n})`, 'Volume', c => calcSMA(calcAD(c), n), i + 96)),

  // Price/MA spread (1)
  oscEntry('p3_price_ema200_spread', 'Px−EMA200', 'Price Minus EMA 200', 'Trend', c => {
    const e = calcEMA(closesOf(c), 200); return c.map((x, k) => x.close - e[k]);
  }, 99),
];

export const PACK_300: Record<string, PackEntry> = Object.fromEntries(entries.map(e => [e.def.type, e]));
export const PACK_300_DEFS: IndicatorDef[] = entries.map(e => e.def);
