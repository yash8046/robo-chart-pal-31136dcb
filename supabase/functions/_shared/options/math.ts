// Pure Black-Scholes (European) pricing, greeks and implied-volatility solver.
// Shared by the app (chain, ticket, positions, payoff) and the fno-paper function
// (server-side fills), so displayed and filled premiums come from one formula.

export type OptionType = 'CE' | 'PE';

export interface Greeks { delta: number; gamma: number; theta: number; vega: number; rho: number }

export const YEAR_MS = 365 * 24 * 3600 * 1000;
export const DEFAULT_RATE = 0.065;
const MIN_T = 1e-7;

/** Standard normal CDF (Abramowitz–Stegun 7.1.26, |error| < 1.5e-7). */
export function normCdf(x: number): number {
  const sign = x < 0 ? -1 : 1;
  const z = Math.abs(x) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * z);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-z * z);
  return 0.5 * (1 + sign * y);
}

export function normPdf(x: number): number {
  return Math.exp(-0.5 * x * x) / Math.sqrt(2 * Math.PI);
}

export function intrinsic(type: OptionType, S: number, K: number): number {
  return type === 'CE' ? Math.max(0, S - K) : Math.max(0, K - S);
}

function d1d2(S: number, K: number, T: number, r: number, iv: number) {
  const t = Math.max(T, MIN_T);
  const v = Math.max(iv, 1e-4);
  const d1 = (Math.log(S / K) + (r + 0.5 * v * v) * t) / (v * Math.sqrt(t));
  return { d1, d2: d1 - v * Math.sqrt(t), t, v };
}

/** Premium per unit. T in years, r and iv as decimals (0.065, 0.15). */
export function bsPrice(type: OptionType, S: number, K: number, T: number, r: number, iv: number): number {
  if (!(S > 0) || !(K > 0)) return 0;
  if (T <= 0) return intrinsic(type, S, K);
  const { d1, d2, t } = d1d2(S, K, T, r, iv);
  const df = Math.exp(-r * t);
  return type === 'CE'
    ? S * normCdf(d1) - K * df * normCdf(d2)
    : K * df * normCdf(-d2) - S * normCdf(-d1);
}

/** Greeks per unit: theta per calendar day, vega and rho per 1 percentage point. */
export function greeks(type: OptionType, S: number, K: number, T: number, r: number, iv: number): Greeks {
  if (T <= 0 || !(S > 0) || !(K > 0)) {
    const itm = type === 'CE' ? S > K : S < K;
    return { delta: itm ? (type === 'CE' ? 1 : -1) : 0, gamma: 0, theta: 0, vega: 0, rho: 0 };
  }
  const { d1, d2, t, v } = d1d2(S, K, T, r, iv);
  const df = Math.exp(-r * t);
  const pdf = normPdf(d1);
  const gamma = pdf / (S * v * Math.sqrt(t));
  const vega = S * pdf * Math.sqrt(t) / 100;
  if (type === 'CE') {
    const theta = (-(S * pdf * v) / (2 * Math.sqrt(t)) - r * K * df * normCdf(d2)) / 365;
    return { delta: normCdf(d1), gamma, theta, vega, rho: K * t * df * normCdf(d2) / 100 };
  }
  const theta = (-(S * pdf * v) / (2 * Math.sqrt(t)) + r * K * df * normCdf(-d2)) / 365;
  return { delta: normCdf(d1) - 1, gamma, theta, vega, rho: -K * t * df * normCdf(-d2) / 100 };
}

/** Implied volatility by bisection (robust, bounded 0.1%–500%). Returns NaN when no-arbitrage bounds are violated. */
export function impliedVol(type: OptionType, price: number, S: number, K: number, T: number, r: number): number {
  if (T <= 0) return NaN;
  const lower = Math.max(0, type === 'CE' ? S - K * Math.exp(-r * T) : K * Math.exp(-r * T) - S);
  const upper = type === 'CE' ? S : K * Math.exp(-r * T);
  if (!(price > lower) || !(price < upper)) return NaN;
  let lo = 0.001, hi = 5;
  for (let i = 0; i < 120; i++) {
    const mid = (lo + hi) / 2;
    if (bsPrice(type, S, K, T, r, mid) > price) hi = mid; else lo = mid;
    if (hi - lo < 1e-7) break;
  }
  return (lo + hi) / 2;
}

/** Years until `expiryMs` from `nowMs` (never negative). */
export function yearsTo(expiryMs: number, nowMs: number): number {
  return Math.max(0, (expiryMs - nowMs) / YEAR_MS);
}

/** Round to exchange tick (default ₹0.05), never below one tick for live options. */
export function roundTick(value: number, tick = 0.05, floorOneTick = false): number {
  const rounded = Math.round(value / tick) * tick;
  const fixed = Number(rounded.toFixed(2));
  return floorOneTick ? Math.max(tick, fixed) : fixed;
}
