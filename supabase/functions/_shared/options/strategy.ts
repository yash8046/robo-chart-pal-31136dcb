// Multi-leg payoff, risk metrics, net greeks and strategy templates.
import { bsPrice, DEFAULT_RATE, greeks, intrinsic, normCdf, yearsTo, type Greeks, type OptionType } from './math.ts';
import { expiryMs } from './instruments.ts';
import { strikeIv, type MarketInputs } from './chain.ts';

export type Side = 'buy' | 'sell';
export interface LegSpec { kind: 'option' | 'future'; optionType?: OptionType; strike?: number; side: Side; lots: number }
export interface PricedLeg extends LegSpec { entryPrice: number }

export const sideSign = (side: Side) => side === 'buy' ? 1 : -1;

export function legPayoffAtExpiry(leg: PricedLeg, S: number, lotSize: number): number {
  const units = leg.lots * lotSize;
  const value = leg.kind === 'future' ? S : intrinsic(leg.optionType!, S, leg.strike!);
  return sideSign(leg.side) * (value - leg.entryPrice) * units;
}

export function legValueNow(leg: PricedLeg, S: number, lotSize: number, expiry: string, market: MarketInputs): number {
  const units = leg.lots * lotSize;
  const T = yearsTo(expiryMs(expiry), market.nowMs);
  const r = market.rate ?? DEFAULT_RATE;
  const value = leg.kind === 'future'
    ? S * Math.exp((r - (market.dividendYield ?? 0.012)) * T)
    : bsPrice(leg.optionType!, S, leg.strike!, T, r, strikeIv(leg.strike!, { ...market, spot: S }));
  return sideSign(leg.side) * (value - leg.entryPrice) * units;
}

export function payoffAtExpiry(legs: PricedLeg[], S: number, lotSize: number): number {
  return legs.reduce((sum, leg) => sum + legPayoffAtExpiry(leg, S, lotSize), 0);
}

export function netGreeks(legs: LegSpec[], lotSize: number, expiry: string, market: MarketInputs): Greeks {
  const T = yearsTo(expiryMs(expiry), market.nowMs);
  const r = market.rate ?? DEFAULT_RATE;
  return legs.reduce((acc, leg) => {
    const k = sideSign(leg.side) * leg.lots * lotSize;
    if (leg.kind === 'future') return { ...acc, delta: acc.delta + k };
    const g = greeks(leg.optionType!, market.spot, leg.strike!, T, r, strikeIv(leg.strike!, market));
    return { delta: acc.delta + g.delta * k, gamma: acc.gamma + g.gamma * k, theta: acc.theta + g.theta * k, vega: acc.vega + g.vega * k, rho: acc.rho + g.rho * k };
  }, { delta: 0, gamma: 0, theta: 0, vega: 0, rho: 0 });
}

/** Positive = credit received, negative = debit paid (options only). */
export function netPremium(legs: PricedLeg[], lotSize: number): number {
  return legs.filter(l => l.kind === 'option').reduce((s, l) => s - sideSign(l.side) * l.entryPrice * l.lots * lotSize, 0);
}

export interface StrategyAnalysis {
  maxProfit: number | null; // null = unlimited
  maxLoss: number | null;   // positive magnitude; null = unlimited
  breakevens: number[];
  netPremium: number;
  probabilityOfProfit: number | null;
  greeks: Greeks;
  curve: { price: number; expiry: number; now: number }[];
}

export function analyzeStrategy(legs: PricedLeg[], lotSize: number, expiry: string, market: MarketInputs, points = 120): StrategyAnalysis {
  const strikes = [...new Set(legs.filter(l => l.kind === 'option').map(l => l.strike!))].sort((a, b) => a - b);
  const far = Math.max(market.spot, ...strikes) * 3;
  const kinks = [0, ...strikes, far];
  const values = kinks.map(S => payoffAtExpiry(legs, S, lotSize));
  // Upside slope beyond the last strike: long calls/futures add, short subtract.
  const slopeUp = legs.reduce((s, l) => s + ((l.kind === 'future' || l.optionType === 'CE') ? sideSign(l.side) * l.lots * lotSize : 0), 0);
  const maxV = Math.max(...values), minV = Math.min(...values);
  const breakevens: number[] = [];
  for (let i = 0; i < kinks.length - 1; i++) {
    const a = values[i], b = values[i + 1];
    if (a === 0 && i > 0) breakevens.push(kinks[i]);
    else if ((a < 0 && b > 0) || (a > 0 && b < 0)) breakevens.push(kinks[i] + (kinks[i + 1] - kinks[i]) * (-a / (b - a)));
  }
  const uniqueBe = [...new Set(breakevens.map(v => Number(v.toFixed(2))))];

  // Risk-neutral lognormal probability that the expiry payoff is positive.
  const T = yearsTo(expiryMs(expiry), market.nowMs);
  let pop: number | null = null;
  if (T > 0) {
    const v = market.iv, r = market.rate ?? DEFAULT_RATE;
    const below = (x: number) => x <= 0 ? 0 : normCdf(-(Math.log(market.spot / x) + (r - v * v / 2) * T) / (v * Math.sqrt(T)));
    const edges = [0, ...uniqueBe, Infinity];
    pop = 0;
    for (let i = 0; i < edges.length - 1; i++) {
      const lo = edges[i], hi = edges[i + 1];
      const mid = hi === Infinity ? Math.max(lo * 1.5, market.spot * 2) : (lo + hi) / 2;
      if (payoffAtExpiry(legs, mid, lotSize) > 0) pop += (hi === Infinity ? 1 : below(hi)) - below(lo);
    }
  }

  const minK = Math.min(market.spot, ...strikes), maxK = Math.max(market.spot, ...strikes);
  const span = Math.max(market.spot * 0.03, maxK - minK);
  const lo = Math.max(0, minK - span * 0.75);
  const hi = maxK + span * 0.75;
  const curve = Array.from({ length: points + 1 }, (_, i) => {
    const price = lo + (hi - lo) * i / points;
    return { price: Number(price.toFixed(2)), expiry: payoffAtExpiry(legs, price, lotSize), now: legs.reduce((s, l) => s + legValueNow(l, price, lotSize, expiry, market), 0) };
  });

  return {
    maxProfit: slopeUp > 0 ? null : Math.max(0, maxV),
    maxLoss: slopeUp < 0 ? null : Math.max(0, -minV),
    breakevens: uniqueBe,
    netPremium: netPremium(legs, lotSize),
    probabilityOfProfit: pop,
    greeks: netGreeks(legs, lotSize, expiry, market),
    curve,
  };
}

export const STRATEGY_TEMPLATES = [
  'Long Call', 'Long Put', 'Short Call', 'Short Put', 'Covered Call',
  'Bull Call Spread', 'Bear Put Spread', 'Bull Put Spread', 'Bear Call Spread',
  'Long Straddle', 'Short Straddle', 'Long Strangle', 'Short Strangle',
  'Iron Condor', 'Iron Butterfly', 'Call Ratio Spread', 'Put Ratio Spread',
] as const;
export type StrategyTemplate = typeof STRATEGY_TEMPLATES[number];

const opt = (side: Side, optionType: OptionType, strike: number, lots = 1): LegSpec => ({ kind: 'option', side, optionType, strike, lots });

export function buildTemplate(name: StrategyTemplate, atm: number, step: number, lots = 1): LegSpec[] {
  const w = step * 2;
  switch (name) {
    case 'Long Call': return [opt('buy', 'CE', atm, lots)];
    case 'Long Put': return [opt('buy', 'PE', atm, lots)];
    case 'Short Call': return [opt('sell', 'CE', atm, lots)];
    case 'Short Put': return [opt('sell', 'PE', atm, lots)];
    case 'Covered Call': return [{ kind: 'future', side: 'buy', lots }, opt('sell', 'CE', atm + w, lots)];
    case 'Bull Call Spread': return [opt('buy', 'CE', atm, lots), opt('sell', 'CE', atm + w, lots)];
    case 'Bear Put Spread': return [opt('buy', 'PE', atm, lots), opt('sell', 'PE', atm - w, lots)];
    case 'Bull Put Spread': return [opt('sell', 'PE', atm, lots), opt('buy', 'PE', atm - w, lots)];
    case 'Bear Call Spread': return [opt('sell', 'CE', atm, lots), opt('buy', 'CE', atm + w, lots)];
    case 'Long Straddle': return [opt('buy', 'CE', atm, lots), opt('buy', 'PE', atm, lots)];
    case 'Short Straddle': return [opt('sell', 'CE', atm, lots), opt('sell', 'PE', atm, lots)];
    case 'Long Strangle': return [opt('buy', 'CE', atm + w, lots), opt('buy', 'PE', atm - w, lots)];
    case 'Short Strangle': return [opt('sell', 'CE', atm + w, lots), opt('sell', 'PE', atm - w, lots)];
    case 'Iron Condor': return [opt('buy', 'PE', atm - 2 * w, lots), opt('sell', 'PE', atm - w, lots), opt('sell', 'CE', atm + w, lots), opt('buy', 'CE', atm + 2 * w, lots)];
    case 'Iron Butterfly': return [opt('buy', 'PE', atm - w, lots), opt('sell', 'PE', atm, lots), opt('sell', 'CE', atm, lots), opt('buy', 'CE', atm + w, lots)];
    case 'Call Ratio Spread': return [opt('buy', 'CE', atm, lots), opt('sell', 'CE', atm + w, lots * 2)];
    case 'Put Ratio Spread': return [opt('buy', 'PE', atm, lots), opt('sell', 'PE', atm - w, lots * 2)];
  }
}
