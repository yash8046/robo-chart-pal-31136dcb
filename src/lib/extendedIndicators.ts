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

// ============================================================
// ============ EXPANDED LIBRARY — v2 additions ===============
// ============================================================

// ---------- Additional Moving Averages ----------
export function calcDEMA(values: number[], period: number): number[] {
  const ema1 = calcEMA(values, period);
  const ema2 = calcEMA(ema1.map(v => isNaN(v) ? 0 : v), period);
  return values.map((_, i) => isNaN(ema1[i]) || isNaN(ema2[i]) ? NaN : 2 * ema1[i] - ema2[i]);
}

export function calcTEMA(values: number[], period: number): number[] {
  const e1 = calcEMA(values, period);
  const e2 = calcEMA(e1.map(v => isNaN(v) ? 0 : v), period);
  const e3 = calcEMA(e2.map(v => isNaN(v) ? 0 : v), period);
  return values.map((_, i) => isNaN(e1[i]) || isNaN(e2[i]) || isNaN(e3[i]) ? NaN : 3 * e1[i] - 3 * e2[i] + e3[i]);
}

export function calcALMA(values: number[], period: number, offset = 0.85, sigma = 6): number[] {
  const out: number[] = new Array(values.length).fill(NaN);
  const m = offset * (period - 1);
  const s = period / sigma;
  const w: number[] = [];
  let wsum = 0;
  for (let i = 0; i < period; i++) { w[i] = Math.exp(-((i - m) ** 2) / (2 * s * s)); wsum += w[i]; }
  for (let i = period - 1; i < values.length; i++) {
    let v = 0;
    for (let j = 0; j < period; j++) v += values[i - (period - 1 - j)] * w[j];
    out[i] = v / wsum;
  }
  return out;
}

export function calcKAMA(values: number[], period = 10, fast = 2, slow = 30): number[] {
  const out: number[] = new Array(values.length).fill(NaN);
  const fastSC = 2 / (fast + 1);
  const slowSC = 2 / (slow + 1);
  for (let i = period; i < values.length; i++) {
    let vol = 0;
    for (let j = i - period + 1; j <= i; j++) vol += Math.abs(values[j] - values[j - 1]);
    const change = Math.abs(values[i] - values[i - period]);
    const er = vol === 0 ? 0 : change / vol;
    const sc = (er * (fastSC - slowSC) + slowSC) ** 2;
    const prev = isNaN(out[i - 1]) ? values[i - 1] : out[i - 1];
    out[i] = prev + sc * (values[i] - prev);
  }
  return out;
}

export function calcZLEMA(values: number[], period: number): number[] {
  const lag = Math.floor((period - 1) / 2);
  const adj = values.map((v, i) => i < lag ? v : 2 * v - values[i - lag]);
  return calcEMA(adj, period);
}

export function calcT3(values: number[], period = 5, factor = 0.7): number[] {
  const e1 = calcEMA(values, period);
  const e2 = calcEMA(e1.map(v => isNaN(v) ? 0 : v), period);
  const e3 = calcEMA(e2.map(v => isNaN(v) ? 0 : v), period);
  const e4 = calcEMA(e3.map(v => isNaN(v) ? 0 : v), period);
  const e5 = calcEMA(e4.map(v => isNaN(v) ? 0 : v), period);
  const e6 = calcEMA(e5.map(v => isNaN(v) ? 0 : v), period);
  const b = factor, b2 = b * b, b3 = b2 * b;
  const c1 = -b3, c2 = 3 * b2 + 3 * b3, c3 = -6 * b2 - 3 * b - 3 * b3, c4 = 1 + 3 * b + b3 + 3 * b2;
  return values.map((_, i) => {
    if ([e3[i], e4[i], e5[i], e6[i]].some(isNaN)) return NaN;
    return c1 * e6[i] + c2 * e5[i] + c3 * e4[i] + c4 * e3[i];
  });
}

export function calcSMMA(values: number[], period: number): number[] {
  const out: number[] = new Array(values.length).fill(NaN);
  if (values.length < period) return out;
  let sum = 0;
  for (let i = 0; i < period; i++) sum += values[i];
  out[period - 1] = sum / period;
  for (let i = period; i < values.length; i++) out[i] = (out[i - 1] * (period - 1) + values[i]) / period;
  return out;
}

export function calcLSMA(values: number[], period: number, offset = 0): number[] {
  const out: number[] = new Array(values.length).fill(NaN);
  for (let i = period - 1; i < values.length; i++) {
    let sx = 0, sy = 0, sxy = 0, sxx = 0;
    for (let j = 0; j < period; j++) {
      const x = j, y = values[i - period + 1 + j];
      sx += x; sy += y; sxy += x * y; sxx += x * x;
    }
    const slope = (period * sxy - sx * sy) / (period * sxx - sx * sx);
    const intercept = (sy - slope * sx) / period;
    out[i] = intercept + slope * (period - 1 + offset);
  }
  return out;
}

export function calcMcGinley(values: number[], period = 14): number[] {
  const out: number[] = new Array(values.length).fill(NaN);
  out[period - 1] = values.slice(0, period).reduce((a, b) => a + b, 0) / period;
  for (let i = period; i < values.length; i++) {
    const prev = out[i - 1];
    const ratio = values[i] / prev;
    out[i] = prev + (values[i] - prev) / (period * Math.pow(ratio, 4));
  }
  return out;
}

// GMMA (Guppy): short group + long group EMAs
export function calcGMMA(values: number[]) {
  const shortLens = [3, 5, 8, 10, 12, 15];
  const longLens = [30, 35, 40, 45, 50, 60];
  return {
    short: shortLens.map(p => calcEMA(values, p)),
    long: longLens.map(p => calcEMA(values, p)),
  };
}

// ---------- Bollinger derivatives ----------
export function calcBBPercentB(closes: number[], period = 20, mult = 2): number[] {
  const sma = calcSMA(closes, period);
  const sd = calcStdDev(closes, period);
  return closes.map((c, i) => {
    if (isNaN(sma[i]) || isNaN(sd[i])) return NaN;
    const u = sma[i] + mult * sd[i], l = sma[i] - mult * sd[i];
    return u === l ? 0 : ((c - l) / (u - l)) * 100;
  });
}

export function calcBBWidth(closes: number[], period = 20, mult = 2): number[] {
  const sma = calcSMA(closes, period);
  const sd = calcStdDev(closes, period);
  return closes.map((_, i) => isNaN(sma[i]) || isNaN(sd[i]) ? NaN : ((2 * mult * sd[i]) / sma[i]) * 100);
}

// ---------- Chandelier Exit ----------
export function calcChandelier(candles: OHLCV[], period = 22, mult = 3) {
  const atr = calcATR(candles, period);
  const longExit: number[] = new Array(candles.length).fill(NaN);
  const shortExit: number[] = new Array(candles.length).fill(NaN);
  for (let i = period - 1; i < candles.length; i++) {
    let hi = -Infinity, lo = Infinity;
    for (let j = i - period + 1; j <= i; j++) { if (candles[j].high > hi) hi = candles[j].high; if (candles[j].low < lo) lo = candles[j].low; }
    if (!isNaN(atr[i])) { longExit[i] = hi - mult * atr[i]; shortExit[i] = lo + mult * atr[i]; }
  }
  return { long: longExit, short: shortExit };
}

// ---------- STARC Bands ----------
export function calcSTARC(candles: OHLCV[], period = 15, atrMult = 2) {
  const closes = candles.map(c => c.close);
  const sma = calcSMA(closes, period);
  const atr = calcATR(candles, period);
  return sma.map((m, i) => ({
    middle: m,
    upper: isNaN(m) || isNaN(atr[i]) ? NaN : m + atrMult * atr[i],
    lower: isNaN(m) || isNaN(atr[i]) ? NaN : m - atrMult * atr[i],
  }));
}

// ---------- Additional Pivots ----------
export function calcCamarilla(candles: OHLCV[]) {
  if (candles.length < 2) return null;
  const days = new Map<string, { h: number; l: number; c: number }>();
  for (const c of candles) {
    const d = new Date(c.time * 1000).toISOString().slice(0, 10);
    const cur = days.get(d);
    if (!cur) days.set(d, { h: c.high, l: c.low, c: c.close });
    else { cur.h = Math.max(cur.h, c.high); cur.l = Math.min(cur.l, c.low); cur.c = c.close; }
  }
  const arr = [...days.entries()];
  if (arr.length < 2) return null;
  const [, p] = arr[arr.length - 2];
  const r = p.h - p.l;
  return {
    P: (p.h + p.l + p.c) / 3,
    R4: p.c + r * 1.1 / 2, R3: p.c + r * 1.1 / 4, R2: p.c + r * 1.1 / 6, R1: p.c + r * 1.1 / 12,
    S1: p.c - r * 1.1 / 12, S2: p.c - r * 1.1 / 6, S3: p.c - r * 1.1 / 4, S4: p.c - r * 1.1 / 2,
  };
}

export function calcWoodie(candles: OHLCV[]) {
  if (candles.length < 2) return null;
  const days = new Map<string, { h: number; l: number; c: number; o: number }>();
  for (const c of candles) {
    const d = new Date(c.time * 1000).toISOString().slice(0, 10);
    const cur = days.get(d);
    if (!cur) days.set(d, { h: c.high, l: c.low, c: c.close, o: c.open });
    else { cur.h = Math.max(cur.h, c.high); cur.l = Math.min(cur.l, c.low); cur.c = c.close; }
  }
  const arr = [...days.entries()];
  if (arr.length < 2) return null;
  const [, p] = arr[arr.length - 2];
  const cur = arr[arr.length - 1][1];
  const P = (p.h + p.l + 2 * cur.o) / 4;
  return { P, R1: 2 * P - p.l, R2: P + (p.h - p.l), S1: 2 * P - p.h, S2: P - (p.h - p.l) };
}

// ---------- Momentum additions ----------
export function calcTSI(closes: number[], long = 25, short = 13): number[] {
  const mom = closes.map((c, i) => i === 0 ? 0 : c - closes[i - 1]);
  const absMom = mom.map(v => Math.abs(v));
  const e1 = calcEMA(mom, long);
  const e2 = calcEMA(e1.map(v => isNaN(v) ? 0 : v), short);
  const a1 = calcEMA(absMom, long);
  const a2 = calcEMA(a1.map(v => isNaN(v) ? 0 : v), short);
  return closes.map((_, i) => {
    if (isNaN(e2[i]) || isNaN(a2[i]) || a2[i] === 0) return NaN;
    return 100 * (e2[i] / a2[i]);
  });
}

export function calcFisher(candles: OHLCV[], period = 9): number[] {
  const out: number[] = new Array(candles.length).fill(NaN);
  let v1Prev = 0, fishPrev = 0;
  for (let i = period - 1; i < candles.length; i++) {
    let hi = -Infinity, lo = Infinity;
    for (let j = i - period + 1; j <= i; j++) {
      const h = candles[j].high, l = candles[j].low;
      if (h > hi) hi = h; if (l < lo) lo = l;
    }
    const med = (candles[i].high + candles[i].low) / 2;
    let v1 = hi === lo ? 0 : 0.33 * 2 * ((med - lo) / (hi - lo) - 0.5) + 0.67 * v1Prev;
    v1 = Math.max(-0.999, Math.min(0.999, v1));
    const fish = 0.5 * Math.log((1 + v1) / (1 - v1)) + 0.5 * fishPrev;
    out[i] = fish;
    v1Prev = v1; fishPrev = fish;
  }
  return out;
}

export function calcAO(candles: OHLCV[]): number[] {
  const median = candles.map(c => (c.high + c.low) / 2);
  const sma5 = calcSMA(median, 5);
  const sma34 = calcSMA(median, 34);
  return median.map((_, i) => isNaN(sma5[i]) || isNaN(sma34[i]) ? NaN : sma5[i] - sma34[i]);
}

export function calcAC(candles: OHLCV[]): number[] {
  const ao = calcAO(candles);
  const sma5 = calcSMA(ao.map(v => isNaN(v) ? 0 : v), 5).map((v, i) => isNaN(ao[i]) ? NaN : v);
  return ao.map((v, i) => isNaN(v) || isNaN(sma5[i]) ? NaN : v - sma5[i]);
}

export function calcCoppock(closes: number[], roc1 = 14, roc2 = 11, wma = 10): number[] {
  const r1 = calcROC(closes, roc1);
  const r2 = calcROC(closes, roc2);
  const sum = closes.map((_, i) => isNaN(r1[i]) || isNaN(r2[i]) ? NaN : r1[i] + r2[i]);
  return calcWMA(sum.map(v => isNaN(v) ? 0 : v), wma).map((v, i) => isNaN(sum[i]) ? NaN : v);
}

export function calcDPO(closes: number[], period = 20): number[] {
  const sma = calcSMA(closes, period);
  const shift = Math.floor(period / 2) + 1;
  return closes.map((c, i) => {
    const j = i + shift;
    if (j >= closes.length || isNaN(sma[j])) return NaN;
    return c - sma[j];
  });
}

export function calcTRIX(closes: number[], period = 15): number[] {
  const e1 = calcEMA(closes, period);
  const e2 = calcEMA(e1.map(v => isNaN(v) ? 0 : v), period);
  const e3 = calcEMA(e2.map(v => isNaN(v) ? 0 : v), period);
  return closes.map((_, i) => {
    if (i === 0 || isNaN(e3[i]) || isNaN(e3[i - 1]) || e3[i - 1] === 0) return NaN;
    return ((e3[i] - e3[i - 1]) / e3[i - 1]) * 10000;
  });
}

export function calcPPO(closes: number[], fast = 12, slow = 26, signal = 9) {
  const ef = calcEMA(closes, fast);
  const es = calcEMA(closes, slow);
  const ppo = closes.map((_, i) => isNaN(ef[i]) || isNaN(es[i]) || es[i] === 0 ? NaN : ((ef[i] - es[i]) / es[i]) * 100);
  const sig = calcEMA(ppo.map(v => isNaN(v) ? 0 : v), signal).map((v, i) => isNaN(ppo[i]) ? NaN : v);
  return { ppo, signal: sig };
}

export function calcUltimateOscillator(candles: OHLCV[], p1 = 7, p2 = 14, p3 = 28): number[] {
  const out: number[] = new Array(candles.length).fill(NaN);
  const bp: number[] = [0], tr: number[] = [0];
  for (let i = 1; i < candles.length; i++) {
    const prevC = candles[i - 1].close;
    bp.push(candles[i].close - Math.min(candles[i].low, prevC));
    tr.push(Math.max(candles[i].high, prevC) - Math.min(candles[i].low, prevC));
  }
  const avg = (n: number, i: number) => {
    let sb = 0, st = 0;
    for (let j = i - n + 1; j <= i; j++) { sb += bp[j]; st += tr[j]; }
    return st === 0 ? 0 : sb / st;
  };
  for (let i = p3; i < candles.length; i++) {
    out[i] = 100 * ((4 * avg(p1, i) + 2 * avg(p2, i) + avg(p3, i)) / 7);
  }
  return out;
}

export function calcCMO(closes: number[], period = 14): number[] {
  const out: number[] = new Array(closes.length).fill(NaN);
  for (let i = period; i < closes.length; i++) {
    let up = 0, dn = 0;
    for (let j = i - period + 1; j <= i; j++) {
      const ch = closes[j] - closes[j - 1];
      if (ch > 0) up += ch; else dn += -ch;
    }
    out[i] = up + dn === 0 ? 0 : ((up - dn) / (up + dn)) * 100;
  }
  return out;
}

// ---------- Volume additions ----------
export function calcForceIndex(candles: OHLCV[], period = 13): number[] {
  const raw = candles.map((c, i) => i === 0 ? 0 : (c.close - candles[i - 1].close) * c.volume);
  return calcEMA(raw, period);
}

export function calcEMV(candles: OHLCV[], period = 14): number[] {
  const raw = candles.map((c, i) => {
    if (i === 0) return 0;
    const dm = ((c.high + c.low) / 2) - ((candles[i - 1].high + candles[i - 1].low) / 2);
    const br = c.volume === 0 ? 0 : (c.volume / 10000) / (c.high - c.low || 1);
    return br === 0 ? 0 : dm / br;
  });
  return calcSMA(raw, period);
}

export function calcKlinger(candles: OHLCV[], fast = 34, slow = 55, signal = 13) {
  const tr: number[] = [0];
  const trend: number[] = [0];
  const dm: number[] = [0];
  const cm: number[] = [0];
  const vf: number[] = [0];
  for (let i = 1; i < candles.length; i++) {
    const sum = candles[i].high + candles[i].low + candles[i].close;
    const prevSum = candles[i - 1].high + candles[i - 1].low + candles[i - 1].close;
    trend.push(sum > prevSum ? 1 : -1);
    dm.push(candles[i].high - candles[i].low);
    cm.push(trend[i] === trend[i - 1] ? cm[i - 1] + dm[i] : dm[i - 1] + dm[i]);
    const ratio = cm[i] === 0 ? 0 : dm[i] / cm[i];
    vf.push(candles[i].volume * Math.abs(2 * ratio - 1) * trend[i] * 100);
    tr.push(0);
  }
  const ef = calcEMA(vf, fast);
  const es = calcEMA(vf, slow);
  const kvo = vf.map((_, i) => isNaN(ef[i]) || isNaN(es[i]) ? NaN : ef[i] - es[i]);
  const sig = calcEMA(kvo.map(v => isNaN(v) ? 0 : v), signal).map((v, i) => isNaN(kvo[i]) ? NaN : v);
  return { kvo, signal: sig };
}

export function calcPVT(candles: OHLCV[]): number[] {
  const out: number[] = [0];
  for (let i = 1; i < candles.length; i++) {
    const prev = candles[i - 1].close;
    out.push(out[i - 1] + ((candles[i].close - prev) / prev) * candles[i].volume);
  }
  return out;
}

export function calcVolumeOsc(candles: OHLCV[], fast = 5, slow = 10): number[] {
  const vols = candles.map(c => c.volume);
  const ef = calcEMA(vols, fast);
  const es = calcEMA(vols, slow);
  return vols.map((_, i) => isNaN(ef[i]) || isNaN(es[i]) || es[i] === 0 ? NaN : ((ef[i] - es[i]) / es[i]) * 100);
}

// ---------- Volatility additions ----------
export function calcHistoricalVolatility(closes: number[], period = 20, annualize = 252): number[] {
  const log: number[] = [0];
  for (let i = 1; i < closes.length; i++) log.push(Math.log(closes[i] / closes[i - 1]));
  const out: number[] = new Array(closes.length).fill(NaN);
  for (let i = period; i < closes.length; i++) {
    let s = 0, m = 0;
    for (let j = i - period + 1; j <= i; j++) m += log[j];
    m /= period;
    for (let j = i - period + 1; j <= i; j++) s += (log[j] - m) ** 2;
    out[i] = Math.sqrt(s / (period - 1)) * Math.sqrt(annualize) * 100;
  }
  return out;
}

export function calcChoppiness(candles: OHLCV[], period = 14): number[] {
  const atr = calcATR(candles, 1);
  const out: number[] = new Array(candles.length).fill(NaN);
  for (let i = period - 1; i < candles.length; i++) {
    let hi = -Infinity, lo = Infinity, sumTR = 0;
    for (let j = i - period + 1; j <= i; j++) {
      if (candles[j].high > hi) hi = candles[j].high;
      if (candles[j].low < lo) lo = candles[j].low;
      if (!isNaN(atr[j])) sumTR += atr[j];
    }
    const range = hi - lo;
    out[i] = range === 0 ? 0 : 100 * Math.log10(sumTR / range) / Math.log10(period);
  }
  return out;
}

export function calcUlcer(closes: number[], period = 14): number[] {
  const out: number[] = new Array(closes.length).fill(NaN);
  for (let i = period - 1; i < closes.length; i++) {
    let max = -Infinity;
    for (let j = i - period + 1; j <= i; j++) if (closes[j] > max) max = closes[j];
    let s = 0;
    for (let j = i - period + 1; j <= i; j++) {
      const dd = ((closes[j] - max) / max) * 100;
      s += dd * dd;
    }
    out[i] = Math.sqrt(s / period);
  }
  return out;
}

export function calcRVI(candles: OHLCV[], period = 10): number[] {
  const upDev: number[] = [], dnDev: number[] = [];
  for (let i = 0; i < candles.length; i++) {
    const closes = candles.slice(Math.max(0, i - period + 1), i + 1).map(c => c.close);
    const mean = closes.reduce((a, b) => a + b, 0) / closes.length;
    const sd = Math.sqrt(closes.reduce((a, b) => a + (b - mean) ** 2, 0) / closes.length);
    const isUp = i > 0 && candles[i].close > candles[i - 1].close;
    upDev.push(isUp ? sd : 0);
    dnDev.push(!isUp ? sd : 0);
  }
  const upEMA = calcEMA(upDev, period);
  const dnEMA = calcEMA(dnDev, period);
  return candles.map((_, i) => {
    if (isNaN(upEMA[i]) || isNaN(dnEMA[i])) return NaN;
    const sum = upEMA[i] + dnEMA[i];
    return sum === 0 ? 0 : (upEMA[i] / sum) * 100;
  });
}

// ---------- Statistical ----------
export function calcZScore(closes: number[], period = 20): number[] {
  const sma = calcSMA(closes, period);
  const sd = calcStdDev(closes, period);
  return closes.map((c, i) => isNaN(sma[i]) || isNaN(sd[i]) || sd[i] === 0 ? NaN : (c - sma[i]) / sd[i]);
}

// ---------- Advanced trend ----------
export function calcHalfTrend(candles: OHLCV[], amp = 2): number[] {
  const out: number[] = new Array(candles.length).fill(NaN);
  if (candles.length < amp + 2) return out;
  let trend = 0;
  let nextTrend = 0;
  let up = candles[0].low, dn = candles[0].high;
  for (let i = amp; i < candles.length; i++) {
    const hi = Math.max(...candles.slice(i - amp, i + 1).map(c => c.high));
    const lo = Math.min(...candles.slice(i - amp, i + 1).map(c => c.low));
    const maHi = candles.slice(i - amp, i + 1).reduce((a, b) => a + b.high, 0) / (amp + 1);
    const maLo = candles.slice(i - amp, i + 1).reduce((a, b) => a + b.low, 0) / (amp + 1);
    if (nextTrend === 1) {
      up = Math.max(lo, up);
      if (maHi < up && candles[i].close < candles[i - 1].low) { trend = 1; nextTrend = 0; dn = hi; }
    } else {
      dn = Math.min(hi, dn);
      if (maLo > dn && candles[i].close > candles[i - 1].high) { trend = 0; nextTrend = 1; up = lo; }
    }
    out[i] = trend === 0 ? up : dn;
  }
  return out;
}

export function calcSSL(candles: OHLCV[], period = 10) {
  const highs = candles.map(c => c.high);
  const lows = candles.map(c => c.low);
  const smaHi = calcSMA(highs, period);
  const smaLo = calcSMA(lows, period);
  const sslUp: number[] = new Array(candles.length).fill(NaN);
  const sslDn: number[] = new Array(candles.length).fill(NaN);
  let hlv = 0;
  for (let i = 0; i < candles.length; i++) {
    if (isNaN(smaHi[i]) || isNaN(smaLo[i])) continue;
    if (candles[i].close > smaHi[i]) hlv = 1;
    else if (candles[i].close < smaLo[i]) hlv = -1;
    sslUp[i] = hlv < 0 ? smaHi[i] : smaLo[i];
    sslDn[i] = hlv < 0 ? smaLo[i] : smaHi[i];
  }
  return { up: sslUp, down: sslDn };
}

// ============================================================
// v3 Expansion: 30+ additional indicators
// ============================================================

// ---- Helpers ----
const _tp = (c: OHLCV) => (c.high + c.low + c.close) / 3;
const _hl2 = (c: OHLCV) => (c.high + c.low) / 2;

// Simple price transforms
export function calcMedianPrice(candles: OHLCV[]): number[] {
  return candles.map(_hl2);
}
export function calcTypicalPrice(candles: OHLCV[]): number[] {
  return candles.map(_tp);
}
export function calcWeightedClose(candles: OHLCV[]): number[] {
  return candles.map(c => (c.high + c.low + 2 * c.close) / 4);
}

// True Range (per bar)
export function calcTrueRange(candles: OHLCV[]): number[] {
  const out: number[] = [];
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    if (i === 0) { out.push(c.high - c.low); continue; }
    const pc = candles[i - 1].close;
    out.push(Math.max(c.high - c.low, Math.abs(c.high - pc), Math.abs(c.low - pc)));
  }
  return out;
}

// Normalized ATR (% of close)
export function calcNATR(candles: OHLCV[], period = 14): number[] {
  const atr = calcATR(candles, period);
  return atr.map((v, i) => isNaN(v) ? NaN : (v / candles[i].close) * 100);
}

// Vortex Indicator (+VI / -VI)
export function calcVortex(candles: OHLCV[], period = 14): { plus: number[]; minus: number[] } {
  const len = candles.length;
  const tr = calcTrueRange(candles);
  const vmP: number[] = new Array(len).fill(0);
  const vmM: number[] = new Array(len).fill(0);
  for (let i = 1; i < len; i++) {
    vmP[i] = Math.abs(candles[i].high - candles[i - 1].low);
    vmM[i] = Math.abs(candles[i].low - candles[i - 1].high);
  }
  const plus: number[] = new Array(len).fill(NaN);
  const minus: number[] = new Array(len).fill(NaN);
  for (let i = period; i < len; i++) {
    let sP = 0, sM = 0, sT = 0;
    for (let j = i - period + 1; j <= i; j++) { sP += vmP[j]; sM += vmM[j]; sT += tr[j]; }
    if (sT > 0) { plus[i] = sP / sT; minus[i] = sM / sT; }
  }
  return { plus, minus };
}

// KST (Know Sure Thing)
export function calcKST(closes: number[]): { kst: number[]; signal: number[] } {
  const roc = (p: number) => closes.map((_, i) => i < p ? NaN : ((closes[i] - closes[i - p]) / closes[i - p]) * 100);
  const r1 = calcSMA(roc(10), 10);
  const r2 = calcSMA(roc(15), 10);
  const r3 = calcSMA(roc(20), 10);
  const r4 = calcSMA(roc(30), 15);
  const kst = closes.map((_, i) =>
    [r1[i], r2[i], r3[i], r4[i]].some(isNaN) ? NaN : r1[i] * 1 + r2[i] * 2 + r3[i] * 3 + r4[i] * 4
  );
  return { kst, signal: calcSMA(kst, 9) };
}

// Schaff Trend Cycle (simplified)
export function calcSTC(closes: number[], fast = 23, slow = 50, cycle = 10): number[] {
  const ef = calcEMA(closes, fast);
  const es = calcEMA(closes, slow);
  const macd = closes.map((_, i) => isNaN(ef[i]) || isNaN(es[i]) ? NaN : ef[i] - es[i]);
  const stoch = (vals: number[], p: number) => {
    const out: number[] = new Array(vals.length).fill(NaN);
    for (let i = p - 1; i < vals.length; i++) {
      let lo = Infinity, hi = -Infinity;
      for (let j = i - p + 1; j <= i; j++) { if (isNaN(vals[j])) { lo = NaN; break; } lo = Math.min(lo, vals[j]); hi = Math.max(hi, vals[j]); }
      if (!isNaN(lo) && hi !== lo) out[i] = ((vals[i] - lo) / (hi - lo)) * 100;
    }
    return out;
  };
  const k1 = stoch(macd, cycle);
  const d1 = calcEMA(k1, 3);
  const k2 = stoch(d1, cycle);
  return calcEMA(k2, 3);
}

// Trend Intensity Index
export function calcTII(closes: number[], period = 30): number[] {
  const sma = calcSMA(closes, period);
  const out: number[] = new Array(closes.length).fill(NaN);
  const half = Math.floor(period / 2);
  for (let i = period - 1; i < closes.length; i++) {
    let sdp = 0, sdm = 0;
    for (let j = i - half + 1; j <= i; j++) {
      if (isNaN(sma[j])) continue;
      const d = closes[j] - sma[j];
      if (d > 0) sdp += d; else sdm -= d;
    }
    const tot = sdp + sdm;
    out[i] = tot > 0 ? (sdp / tot) * 100 : 50;
  }
  return out;
}

// Mass Index
export function calcMassIndex(candles: OHLCV[], period = 25): number[] {
  const range = candles.map(c => c.high - c.low);
  const ema1 = calcEMA(range, 9);
  const ema2 = calcEMA(ema1, 9);
  const ratio = ema1.map((v, i) => isNaN(v) || isNaN(ema2[i]) || ema2[i] === 0 ? NaN : v / ema2[i]);
  const out: number[] = new Array(candles.length).fill(NaN);
  for (let i = period - 1; i < candles.length; i++) {
    let s = 0, ok = true;
    for (let j = i - period + 1; j <= i; j++) { if (isNaN(ratio[j])) { ok = false; break; } s += ratio[j]; }
    if (ok) out[i] = s;
  }
  return out;
}

// Balance of Power
export function calcBOP(candles: OHLCV[]): number[] {
  return candles.map(c => {
    const r = c.high - c.low;
    return r === 0 ? 0 : (c.close - c.open) / r;
  });
}

// Connors RSI (simplified): RSI(close, 3), RSI(streak, 2), PercentRank(ROC, 100)
export function calcConnorsRSI(closes: number[]): number[] {
  const r1 = calcRSI(closes, 3);
  // streak
  const streak: number[] = new Array(closes.length).fill(0);
  for (let i = 1; i < closes.length; i++) {
    if (closes[i] > closes[i - 1]) streak[i] = Math.max(1, streak[i - 1] + 1);
    else if (closes[i] < closes[i - 1]) streak[i] = Math.min(-1, streak[i - 1] - 1);
    else streak[i] = 0;
  }
  const r2 = calcRSI(streak, 2);
  // percent rank of 1-bar ROC over 100 bars
  const roc1 = closes.map((_, i) => i === 0 ? NaN : ((closes[i] - closes[i - 1]) / closes[i - 1]) * 100);
  const pr: number[] = new Array(closes.length).fill(NaN);
  const L = 100;
  for (let i = L; i < closes.length; i++) {
    let cnt = 0;
    for (let j = i - L + 1; j < i; j++) if (!isNaN(roc1[j]) && roc1[j] < roc1[i]) cnt++;
    pr[i] = (cnt / L) * 100;
  }
  return closes.map((_, i) => isNaN(r1[i]) || isNaN(r2[i]) || isNaN(pr[i]) ? NaN : (r1[i] + r2[i] + pr[i]) / 3);
}

// Stochastic Momentum Index
export function calcSMI(candles: OHLCV[], period = 10, smooth1 = 3, smooth2 = 3): number[] {
  const len = candles.length;
  const m: number[] = new Array(len).fill(NaN);
  const r: number[] = new Array(len).fill(NaN);
  for (let i = period - 1; i < len; i++) {
    let hi = -Infinity, lo = Infinity;
    for (let j = i - period + 1; j <= i; j++) { hi = Math.max(hi, candles[j].high); lo = Math.min(lo, candles[j].low); }
    m[i] = candles[i].close - (hi + lo) / 2;
    r[i] = hi - lo;
  }
  const mE = calcEMA(calcEMA(m, smooth1), smooth2);
  const rE = calcEMA(calcEMA(r, smooth1), smooth2);
  return mE.map((v, i) => isNaN(v) || isNaN(rE[i]) || rE[i] === 0 ? NaN : (v / (rE[i] / 2)) * 100);
}

// Williams Alligator (Jaw 13/8, Teeth 8/5, Lips 5/3 — SMMA shifted)
export function calcAlligator(candles: OHLCV[]): { jaw: number[]; teeth: number[]; lips: number[] } {
  const med = candles.map(_hl2);
  const smma = (vals: number[], p: number): number[] => {
    const out: number[] = new Array(vals.length).fill(NaN);
    let prev = NaN;
    for (let i = 0; i < vals.length; i++) {
      if (i === p - 1) {
        let s = 0; for (let j = 0; j < p; j++) s += vals[j];
        prev = s / p; out[i] = prev;
      } else if (i >= p) {
        prev = (prev * (p - 1) + vals[i]) / p; out[i] = prev;
      }
    }
    return out;
  };
  const shift = (a: number[], s: number): number[] => {
    const out: number[] = new Array(a.length).fill(NaN);
    for (let i = s; i < a.length; i++) out[i] = a[i - s];
    return out;
  };
  return {
    jaw: shift(smma(med, 13), 8),
    teeth: shift(smma(med, 8), 5),
    lips: shift(smma(med, 5), 3),
  };
}

// Disparity Index = (close - SMA) / SMA * 100
export function calcDisparity(closes: number[], period = 14): number[] {
  const sma = calcSMA(closes, period);
  return closes.map((c, i) => isNaN(sma[i]) ? NaN : ((c - sma[i]) / sma[i]) * 100);
}

// KDJ (based on stochastic)
export function calcKDJ(candles: OHLCV[], period = 9, k = 3, d = 3): { k: number[]; d: number[]; j: number[] } {
  const len = candles.length;
  const rsv: number[] = new Array(len).fill(NaN);
  for (let i = period - 1; i < len; i++) {
    let hi = -Infinity, lo = Infinity;
    for (let j = i - period + 1; j <= i; j++) { hi = Math.max(hi, candles[j].high); lo = Math.min(lo, candles[j].low); }
    if (hi !== lo) rsv[i] = ((candles[i].close - lo) / (hi - lo)) * 100;
  }
  const kArr: number[] = new Array(len).fill(NaN);
  const dArr: number[] = new Array(len).fill(NaN);
  let prevK = 50, prevD = 50;
  for (let i = 0; i < len; i++) {
    if (isNaN(rsv[i])) continue;
    prevK = (prevK * (k - 1) + rsv[i]) / k;
    prevD = (prevD * (d - 1) + prevK) / d;
    kArr[i] = prevK; dArr[i] = prevD;
  }
  const jArr = kArr.map((v, i) => isNaN(v) ? NaN : 3 * v - 2 * dArr[i]);
  return { k: kArr, d: dArr, j: jArr };
}

// Negative Volume Index
export function calcNVI(candles: OHLCV[]): number[] {
  const out: number[] = new Array(candles.length).fill(1000);
  for (let i = 1; i < candles.length; i++) {
    out[i] = out[i - 1];
    if (candles[i].volume < candles[i - 1].volume && candles[i - 1].close !== 0) {
      out[i] = out[i - 1] * (1 + (candles[i].close - candles[i - 1].close) / candles[i - 1].close);
    }
  }
  return out;
}

// Positive Volume Index
export function calcPVI(candles: OHLCV[]): number[] {
  const out: number[] = new Array(candles.length).fill(1000);
  for (let i = 1; i < candles.length; i++) {
    out[i] = out[i - 1];
    if (candles[i].volume > candles[i - 1].volume && candles[i - 1].close !== 0) {
      out[i] = out[i - 1] * (1 + (candles[i].close - candles[i - 1].close) / candles[i - 1].close);
    }
  }
  return out;
}

// Twiggs Money Flow
export function calcTwiggsMF(candles: OHLCV[], period = 21): number[] {
  const tr = calcTrueRange(candles);
  const adv = candles.map((c, i) => {
    const t = tr[i];
    if (!t) return 0;
    const pc = i > 0 ? candles[i - 1].close : c.close;
    const tHigh = Math.max(c.high, pc), tLow = Math.min(c.low, pc);
    return ((2 * c.close - tLow - tHigh) / (tHigh - tLow || 1)) * c.volume;
  });
  const emaAdv = calcEMA(adv, period);
  const emaVol = calcEMA(candles.map(c => c.volume), period);
  return emaAdv.map((v, i) => isNaN(v) || isNaN(emaVol[i]) || emaVol[i] === 0 ? NaN : v / emaVol[i]);
}

// Volume Rate of Change
export function calcVROC(candles: OHLCV[], period = 14): number[] {
  return candles.map((c, i) => {
    if (i < period) return NaN;
    const prev = candles[i - period].volume;
    return prev === 0 ? NaN : ((c.volume - prev) / prev) * 100;
  });
}

// Rainbow MA — 10 SMAs from period 2 to 20
export function calcRainbow(closes: number[]): number[][] {
  return Array.from({ length: 10 }, (_, k) => calcSMA(closes, 2 + k * 2));
}

// Fibonacci Pivots
export function calcFibPivots(candles: OHLCV[]) {
  if (candles.length < 2) return null;
  const prev = candles[candles.length - 2];
  const P = (prev.high + prev.low + prev.close) / 3;
  const R = prev.high - prev.low;
  return {
    P,
    R1: P + 0.382 * R, R2: P + 0.618 * R, R3: P + 1.000 * R,
    S1: P - 0.382 * R, S2: P - 0.618 * R, S3: P - 1.000 * R,
  };
}

// DeMark Pivots
export function calcDeMarkPivots(candles: OHLCV[]) {
  if (candles.length < 2) return null;
  const prev = candles[candles.length - 2];
  let X: number;
  if (prev.close < prev.open) X = prev.high + 2 * prev.low + prev.close;
  else if (prev.close > prev.open) X = 2 * prev.high + prev.low + prev.close;
  else X = prev.high + prev.low + 2 * prev.close;
  const P = X / 4;
  return { P, R1: X / 2 - prev.low, S1: X / 2 - prev.high };
}
