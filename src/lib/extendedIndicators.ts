// Extended indicator calculations — pure functions, no chart deps.
// All take an OHLCV[] (or closes[]) and return number[] aligned to input length.
// NaN where insufficient data.

import type { OHLCV } from './technicalIndicators';
import { calcSMA, calcEMA, calcRSI, calcATR } from './technicalIndicators';

// ---------- Moving averages ----------
export function calcWMA(values: number[], period: number): number[] {
  const out: number[] = [];
  const denom = (period * (period + 1)) / 2;
  for (let i = 0; i < values.length; i++) {
    if (i < period - 1) { out.push(NaN); continue; }
    let sum = 0;
    for (let j = 0; j < period; j++) sum += values[i - j] * (period - j);
    out.push(sum / denom);
  }
  return out;
}

export function calcHMA(values: number[], period: number): number[] {
  const half = Math.max(1, Math.floor(period / 2));
  const sqrt = Math.max(1, Math.floor(Math.sqrt(period)));
  const wmaHalf = calcWMA(values, half);
  const wmaFull = calcWMA(values, period);
  const diff = values.map((_, i) =>
    isNaN(wmaHalf[i]) || isNaN(wmaFull[i]) ? NaN : 2 * wmaHalf[i] - wmaFull[i]
  );
  // WMA over the diff (skipping leading NaNs)
  const out: number[] = new Array(values.length).fill(NaN);
  const valid: { i: number; v: number }[] = [];
  diff.forEach((v, i) => { if (!isNaN(v)) valid.push({ i, v }); });
  if (valid.length < sqrt) return out;
  const justVals = valid.map(x => x.v);
  const hmaTail = calcWMA(justVals, sqrt);
  hmaTail.forEach((v, k) => { if (!isNaN(v)) out[valid[k].i] = v; });
  return out;
}

export function calcVWMA(candles: OHLCV[], period: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < candles.length; i++) {
    if (i < period - 1) { out.push(NaN); continue; }
    let pv = 0, v = 0;
    for (let j = i - period + 1; j <= i; j++) { pv += candles[j].close * candles[j].volume; v += candles[j].volume; }
    out.push(v === 0 ? NaN : pv / v);
  }
  return out;
}

// ---------- Trend / overlay ----------
export function calcSupertrend(candles: OHLCV[], period = 10, mult = 3): { line: number[]; dir: number[] } {
  const atr = calcATR(candles, period);
  const line: number[] = new Array(candles.length).fill(NaN);
  const dir: number[] = new Array(candles.length).fill(1);
  let prevUpper = NaN, prevLower = NaN, prevST = NaN, prevDir = 1;
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    const hl2 = (c.high + c.low) / 2;
    if (isNaN(atr[i])) { continue; }
    let upper = hl2 + mult * atr[i];
    let lower = hl2 - mult * atr[i];
    if (!isNaN(prevUpper)) upper = c.close > prevUpper ? upper : Math.min(upper, prevUpper);
    if (!isNaN(prevLower)) lower = c.close < prevLower ? lower : Math.max(lower, prevLower);
    let d = prevDir;
    if (prevST === prevUpper && c.close > upper) d = -1;
    else if (prevST === prevLower && c.close < lower) d = 1;
    else if (isNaN(prevST)) d = c.close > hl2 ? -1 : 1;
    const st = d === -1 ? lower : upper;
    line[i] = st; dir[i] = d;
    prevUpper = upper; prevLower = lower; prevST = st; prevDir = d;
  }
  return { line, dir };
}

export function calcIchimoku(candles: OHLCV[], tenkan = 9, kijun = 26, senkouB = 52) {
  const len = candles.length;
  const tenkanArr: number[] = new Array(len).fill(NaN);
  const kijunArr: number[] = new Array(len).fill(NaN);
  const senkouAArr: number[] = new Array(len).fill(NaN);
  const senkouBArr: number[] = new Array(len).fill(NaN);
  const chikou: number[] = new Array(len).fill(NaN);
  const hl = (p: number, i: number) => {
    let hi = -Infinity, lo = Infinity;
    for (let j = i - p + 1; j <= i; j++) { if (candles[j].high > hi) hi = candles[j].high; if (candles[j].low < lo) lo = candles[j].low; }
    return (hi + lo) / 2;
  };
  for (let i = 0; i < len; i++) {
    if (i >= tenkan - 1) tenkanArr[i] = hl(tenkan, i);
    if (i >= kijun - 1) kijunArr[i] = hl(kijun, i);
    if (i >= senkouB - 1) senkouBArr[i] = hl(senkouB, i);
    if (i >= kijun - 1) senkouAArr[i] = (tenkanArr[i] + kijunArr[i]) / 2;
    if (i + kijun < len) chikou[i + kijun] = candles[i].close;
  }
  return { tenkan: tenkanArr, kijun: kijunArr, senkouA: senkouAArr, senkouB: senkouBArr, chikou };
}

export function calcPSAR(candles: OHLCV[], step = 0.02, max = 0.2): number[] {
  const len = candles.length;
  const out: number[] = new Array(len).fill(NaN);
  if (len < 2) return out;
  let bull = candles[1].close > candles[0].close;
  let af = step;
  let ep = bull ? candles[0].high : candles[0].low;
  let sar = bull ? candles[0].low : candles[0].high;
  out[1] = sar;
  for (let i = 2; i < len; i++) {
    sar = sar + af * (ep - sar);
    if (bull) {
      sar = Math.min(sar, candles[i - 1].low, candles[i - 2].low);
      if (candles[i].low < sar) { bull = false; sar = ep; ep = candles[i].low; af = step; }
      else if (candles[i].high > ep) { ep = candles[i].high; af = Math.min(af + step, max); }
    } else {
      sar = Math.max(sar, candles[i - 1].high, candles[i - 2].high);
      if (candles[i].high > sar) { bull = true; sar = ep; ep = candles[i].high; af = step; }
      else if (candles[i].low < ep) { ep = candles[i].low; af = Math.min(af + step, max); }
    }
    out[i] = sar;
  }
  return out;
}

// ---------- Volatility ----------
export function calcKeltner(candles: OHLCV[], period = 20, mult = 2) {
  const closes = candles.map(c => c.close);
  const mid = calcEMA(closes, period);
  const atr = calcATR(candles, period);
  return mid.map((m, i) => ({
    middle: m,
    upper: isNaN(m) || isNaN(atr[i]) ? NaN : m + mult * atr[i],
    lower: isNaN(m) || isNaN(atr[i]) ? NaN : m - mult * atr[i],
  }));
}

export function calcDonchian(candles: OHLCV[], period = 20) {
  return candles.map((_, i) => {
    if (i < period - 1) return { upper: NaN, lower: NaN, middle: NaN };
    let hi = -Infinity, lo = Infinity;
    for (let j = i - period + 1; j <= i; j++) { if (candles[j].high > hi) hi = candles[j].high; if (candles[j].low < lo) lo = candles[j].low; }
    return { upper: hi, lower: lo, middle: (hi + lo) / 2 };
  });
}

export function calcStdDev(closes: number[], period = 20): number[] {
  const sma = calcSMA(closes, period);
  return closes.map((_, i) => {
    if (isNaN(sma[i])) return NaN;
    let v = 0;
    for (let j = i - period + 1; j <= i; j++) { const d = closes[j] - sma[i]; v += d * d; }
    return Math.sqrt(v / period);
  });
}

// ---------- Momentum / oscillators ----------
export function calcStochRSI(closes: number[], rsiP = 14, stochP = 14, k = 3, d = 3) {
  const rsi = calcRSI(closes, rsiP);
  const sto: number[] = new Array(closes.length).fill(NaN);
  for (let i = 0; i < closes.length; i++) {
    if (i < rsiP + stochP) continue;
    let hi = -Infinity, lo = Infinity;
    for (let j = i - stochP + 1; j <= i; j++) { if (!isNaN(rsi[j])) { if (rsi[j] > hi) hi = rsi[j]; if (rsi[j] < lo) lo = rsi[j]; } }
    sto[i] = hi === lo ? 0 : ((rsi[i] - lo) / (hi - lo)) * 100;
  }
  const kArr = calcSMA(sto.map(v => isNaN(v) ? 0 : v), k).map((v, i) => isNaN(sto[i]) ? NaN : v);
  const dArr = calcSMA(kArr.map(v => isNaN(v) ? 0 : v), d).map((v, i) => isNaN(kArr[i]) ? NaN : v);
  return { k: kArr, d: dArr };
}

export function calcStochastic(candles: OHLCV[], period = 14, k = 3, d = 3) {
  const raw: number[] = new Array(candles.length).fill(NaN);
  for (let i = period - 1; i < candles.length; i++) {
    let hi = -Infinity, lo = Infinity;
    for (let j = i - period + 1; j <= i; j++) { if (candles[j].high > hi) hi = candles[j].high; if (candles[j].low < lo) lo = candles[j].low; }
    raw[i] = hi === lo ? 0 : ((candles[i].close - lo) / (hi - lo)) * 100;
  }
  const kArr = calcSMA(raw.map(v => isNaN(v) ? 0 : v), k).map((v, i) => isNaN(raw[i]) ? NaN : v);
  const dArr = calcSMA(kArr.map(v => isNaN(v) ? 0 : v), d).map((v, i) => isNaN(kArr[i]) ? NaN : v);
  return { k: kArr, d: dArr };
}

export function calcCCI(candles: OHLCV[], period = 20): number[] {
  const tp = candles.map(c => (c.high + c.low + c.close) / 3);
  const sma = calcSMA(tp, period);
  return tp.map((t, i) => {
    if (isNaN(sma[i])) return NaN;
    let md = 0;
    for (let j = i - period + 1; j <= i; j++) md += Math.abs(tp[j] - sma[i]);
    md /= period;
    return md === 0 ? 0 : (t - sma[i]) / (0.015 * md);
  });
}

export function calcMomentum(closes: number[], period = 10): number[] {
  return closes.map((c, i) => i < period ? NaN : c - closes[i - period]);
}

export function calcROC(closes: number[], period = 12): number[] {
  return closes.map((c, i) => i < period ? NaN : ((c - closes[i - period]) / closes[i - period]) * 100);
}

export function calcWilliamsR(candles: OHLCV[], period = 14): number[] {
  return candles.map((_, i) => {
    if (i < period - 1) return NaN;
    let hi = -Infinity, lo = Infinity;
    for (let j = i - period + 1; j <= i; j++) { if (candles[j].high > hi) hi = candles[j].high; if (candles[j].low < lo) lo = candles[j].low; }
    return hi === lo ? 0 : ((hi - candles[i].close) / (hi - lo)) * -100;
  });
}

// ---------- Volume ----------
export function calcOBV(candles: OHLCV[]): number[] {
  const out: number[] = [0];
  for (let i = 1; i < candles.length; i++) {
    const prev = out[i - 1];
    if (candles[i].close > candles[i - 1].close) out.push(prev + candles[i].volume);
    else if (candles[i].close < candles[i - 1].close) out.push(prev - candles[i].volume);
    else out.push(prev);
  }
  return out;
}

export function calcAD(candles: OHLCV[]): number[] {
  const out: number[] = [];
  let ad = 0;
  for (const c of candles) {
    const range = c.high - c.low;
    const mfm = range === 0 ? 0 : ((c.close - c.low) - (c.high - c.close)) / range;
    ad += mfm * c.volume;
    out.push(ad);
  }
  return out;
}

export function calcMFI(candles: OHLCV[], period = 14): number[] {
  const tp = candles.map(c => (c.high + c.low + c.close) / 3);
  const mf = candles.map((c, i) => tp[i] * c.volume);
  const out: number[] = new Array(candles.length).fill(NaN);
  for (let i = period; i < candles.length; i++) {
    let pos = 0, neg = 0;
    for (let j = i - period + 1; j <= i; j++) {
      if (tp[j] > tp[j - 1]) pos += mf[j];
      else if (tp[j] < tp[j - 1]) neg += mf[j];
    }
    out[i] = neg === 0 ? 100 : 100 - (100 / (1 + pos / neg));
  }
  return out;
}

export function calcCMF(candles: OHLCV[], period = 20): number[] {
  const mfv = candles.map(c => {
    const range = c.high - c.low;
    const mfm = range === 0 ? 0 : ((c.close - c.low) - (c.high - c.close)) / range;
    return mfm * c.volume;
  });
  const out: number[] = new Array(candles.length).fill(NaN);
  for (let i = period - 1; i < candles.length; i++) {
    let sMfv = 0, sVol = 0;
    for (let j = i - period + 1; j <= i; j++) { sMfv += mfv[j]; sVol += candles[j].volume; }
    out[i] = sVol === 0 ? 0 : sMfv / sVol;
  }
  return out;
}

// ---------- Advanced ----------
export function calcDMI(candles: OHLCV[], period = 14): { plusDI: number[]; minusDI: number[]; adx: number[] } {
  const len = candles.length;
  const tr: number[] = [0];
  const pDM: number[] = [0];
  const mDM: number[] = [0];
  for (let i = 1; i < len; i++) {
    const up = candles[i].high - candles[i - 1].high;
    const dn = candles[i - 1].low - candles[i].low;
    pDM.push(up > dn && up > 0 ? up : 0);
    mDM.push(dn > up && dn > 0 ? dn : 0);
    tr.push(Math.max(candles[i].high - candles[i].low, Math.abs(candles[i].high - candles[i - 1].close), Math.abs(candles[i].low - candles[i - 1].close)));
  }
  // Wilder smoothing
  const smooth = (arr: number[]): number[] => {
    const out: number[] = new Array(len).fill(NaN);
    let sum = 0;
    for (let i = 1; i <= period && i < len; i++) sum += arr[i];
    if (period < len) out[period] = sum;
    for (let i = period + 1; i < len; i++) out[i] = out[i - 1] - out[i - 1] / period + arr[i];
    return out;
  };
  const sTR = smooth(tr), sP = smooth(pDM), sM = smooth(mDM);
  const plusDI = sP.map((v, i) => isNaN(v) || isNaN(sTR[i]) || sTR[i] === 0 ? NaN : (v / sTR[i]) * 100);
  const minusDI = sM.map((v, i) => isNaN(v) || isNaN(sTR[i]) || sTR[i] === 0 ? NaN : (v / sTR[i]) * 100);
  const dx = plusDI.map((p, i) => {
    const m = minusDI[i];
    if (isNaN(p) || isNaN(m)) return NaN;
    const s = p + m;
    return s === 0 ? 0 : (Math.abs(p - m) / s) * 100;
  });
  const adx: number[] = new Array(len).fill(NaN);
  let first = -1;
  for (let i = 0; i < len; i++) if (!isNaN(dx[i])) { first = i; break; }
  if (first >= 0 && first + period < len) {
    let s = 0; for (let i = first; i < first + period; i++) s += dx[i];
    adx[first + period - 1] = s / period;
    for (let i = first + period; i < len; i++) adx[i] = (adx[i - 1] * (period - 1) + dx[i]) / period;
  }
  return { plusDI, minusDI, adx };
}

export function calcAroon(candles: OHLCV[], period = 14): { up: number[]; down: number[] } {
  const up: number[] = new Array(candles.length).fill(NaN);
  const down: number[] = new Array(candles.length).fill(NaN);
  for (let i = period; i < candles.length; i++) {
    let hiIdx = i, loIdx = i;
    for (let j = i - period; j <= i; j++) { if (candles[j].high >= candles[hiIdx].high) hiIdx = j; if (candles[j].low <= candles[loIdx].low) loIdx = j; }
    up[i] = ((period - (i - hiIdx)) / period) * 100;
    down[i] = ((period - (i - loIdx)) / period) * 100;
  }
  return { up, down };
}

export function calcLinearRegression(closes: number[], period = 20): number[] {
  const out: number[] = new Array(closes.length).fill(NaN);
  for (let i = period - 1; i < closes.length; i++) {
    let sx = 0, sy = 0, sxy = 0, sxx = 0;
    for (let j = 0; j < period; j++) {
      const x = j, y = closes[i - period + 1 + j];
      sx += x; sy += y; sxy += x * y; sxx += x * x;
    }
    const slope = (period * sxy - sx * sy) / (period * sxx - sx * sx);
    const intercept = (sy - slope * sx) / period;
    out[i] = intercept + slope * (period - 1);
  }
  return out;
}

export function calcElderRay(candles: OHLCV[], period = 13): { bull: number[]; bear: number[] } {
  const closes = candles.map(c => c.close);
  const ema = calcEMA(closes, period);
  return {
    bull: candles.map((c, i) => isNaN(ema[i]) ? NaN : c.high - ema[i]),
    bear: candles.map((c, i) => isNaN(ema[i]) ? NaN : c.low - ema[i]),
  };
}

// Daily pivot points based on previous day's H/L/C — returns the last
// computed pivot levels (single set of horizontal lines covering visible range).
export function calcPivots(candles: OHLCV[]) {
  if (candles.length < 2) return null;
  // Aggregate by UTC day
  const days = new Map<string, { h: number; l: number; c: number }>();
  for (const c of candles) {
    const d = new Date(c.time * 1000).toISOString().slice(0, 10);
    const cur = days.get(d);
    if (!cur) days.set(d, { h: c.high, l: c.low, c: c.close });
    else { cur.h = Math.max(cur.h, c.high); cur.l = Math.min(cur.l, c.low); cur.c = c.close; }
  }
  const arr = [...days.entries()];
  if (arr.length < 2) return null;
  const [, prev] = arr[arr.length - 2];
  const P = (prev.h + prev.l + prev.c) / 3;
  const R1 = 2 * P - prev.l, S1 = 2 * P - prev.h;
  const R2 = P + (prev.h - prev.l), S2 = P - (prev.h - prev.l);
  const R3 = prev.h + 2 * (P - prev.l), S3 = prev.l - 2 * (prev.h - P);
  return { P, R1, R2, R3, S1, S2, S3 };
}
