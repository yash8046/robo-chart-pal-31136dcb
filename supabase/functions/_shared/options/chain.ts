// Option-chain provider seam. The default provider prices every strike analytically
// (Black-Scholes on the live underlying + model IV); a licensed market-data adapter can
// implement the same interface later without UI changes.
import { bsPrice, DEFAULT_RATE, greeks, intrinsic, roundTick, yearsTo, type Greeks, type OptionType } from './math.ts';
import { expiryMs, instrumentForExpiry, listExpiries, type FnoInstrument } from './instruments.ts';

export interface MarketInputs {
  spot: number;
  prevClose: number | null;
  /** Base (ATM) implied volatility as a decimal. */
  iv: number;
  nowMs: number;
  rate?: number;
  /** Smile coefficient: iv(K) = iv + skew × |K − S| / S. */
  skew?: number;
  /** Index dividend yield used for futures carry. */
  dividendYield?: number;
  optionTick?: number;
  futureTick?: number;
  /** Set for MCX only: the exchange's own contracts and their last prices. */
  listed?: ListedContracts;
}

export interface ListedContracts {
  /** Last price by contractKey. A contract the exchange sent no price for is absent. */
  prices: Record<string, number>;
  /** Listed option expiries the feed carries no strikes for. The chain shows model estimates there, and so do fills. */
  estimated: string[];
}

export interface ContractRef { kind: 'option' | 'future'; strike?: number; optionType?: OptionType }

export const contractKey = (leg: ContractRef, expiry: string): string => leg.kind === 'future' ? `${expiry}:FUT` : `${expiry}:${leg.strike}:${leg.optionType}`;

/** False when the exchange is the price source and has none for this contract. Order paths must check
 *  it first: the model needs a cash underlying, so it cannot stand in for a commodity contract. */
export function hasContractPrice(leg: ContractRef, expiry: string, market: Pick<MarketInputs, 'listed'>): boolean {
  if (!market.listed) return true;
  return market.listed.prices[contractKey(leg, expiry)] > 0 || (leg.kind === 'option' && market.listed.estimated.includes(expiry));
}

export interface OptionQuote extends Greeks {
  strike: number;
  type: OptionType;
  ltp: number;
  /** Change vs model price at the previous close (null when previous close unknown). */
  changePct: number | null;
  iv: number;
  intrinsic: number;
  timeValue: number;
  moneyness: 'ITM' | 'ATM' | 'OTM';
  /** Open interest from the live feed (null when model-priced or feed omits it). */
  oi?: number | null;
  /** Change in open interest since previous session. */
  oiChange?: number | null;
  /** Traded volume from the live feed. */
  volume?: number | null;
  /** Best bid/ask premium from the live feed. */
  bid?: number | null;
  ask?: number | null;
}

export interface ChainRow { strike: number; ce: OptionQuote; pe: OptionQuote }

export interface FutureQuote { expiry: string; ltp: number; basis: number; changePct: number | null; lotSize: number; oi?: number | null; volume?: number | null; bid?: number | null; ask?: number | null; bidQuantity?: number | null; askQuantity?: number | null; contractId?: string | null }

export interface OptionChainProvider {
  readonly source: 'model' | 'licensed';
  computeChain(inst: FnoInstrument, expiry: string, market: MarketInputs, strikeCount?: number): ChainRow[];
  listExpiries(inst: FnoInstrument, nowMs: number): string[];
  genStrikes(spot: number, step: number, count: number): number[];
}

export const DEFAULT_SKEW = 0.6;
export const DEFAULT_DIVIDEND_YIELD = 0.012;

export function atmStrike(spot: number, step: number): number {
  return Math.round(spot / step) * step;
}

export function genStrikes(spot: number, step: number, count: number): number[] {
  const atm = atmStrike(spot, step);
  const out: number[] = [];
  for (let i = -count; i <= count; i++) { const k = atm + i * step; if (k > 0) out.push(k); }
  return out;
}

export function strikeIv(strike: number, market: Pick<MarketInputs, 'spot' | 'iv' | 'skew'>): number {
  return market.iv + (market.skew ?? DEFAULT_SKEW) * Math.abs(strike - market.spot) / market.spot;
}

/** Model premium for one option contract at the given inputs (tick-rounded). */
export function optionPremium(type: OptionType, strike: number, expiry: string, market: MarketInputs, tick = 0.05): number {
  const T = yearsTo(expiryMs(expiry), market.nowMs);
  const raw = bsPrice(type, market.spot, strike, T, market.rate ?? DEFAULT_RATE, strikeIv(strike, market));
  return roundTick(raw, market.optionTick ?? tick, T > 0);
}

/** Futures fair value by cost of carry: S × e^{(r − q)T}. */
export function futurePrice(expiry: string, market: MarketInputs, tick = 0.05): number {
  const T = yearsTo(expiryMs(expiry), market.nowMs);
  return roundTick(market.spot * Math.exp(((market.rate ?? DEFAULT_RATE) - (market.dividendYield ?? DEFAULT_DIVIDEND_YIELD)) * T), market.futureTick ?? tick);
}

/** Model mark for previous close: same IV, underlying at prevClose, one day more time. */
function previousMark(fn: (m: MarketInputs) => number, market: MarketInputs): number | null {
  if (!(market.prevClose && market.prevClose > 0)) return null;
  return fn({ ...market, spot: market.prevClose, nowMs: market.nowMs - 86_400_000 });
}

function quote(inst: FnoInstrument, type: OptionType, strike: number, expiry: string, market: MarketInputs, atm: number): OptionQuote {
  const T = yearsTo(expiryMs(expiry), market.nowMs);
  const iv = strikeIv(strike, market);
  const ltp = optionPremium(type, strike, expiry, market, inst.tickSize);
  const prev = previousMark(m => optionPremium(type, strike, expiry, m, inst.tickSize), market);
  const intr = intrinsic(type, market.spot, strike);
  const g = greeks(type, market.spot, strike, T, market.rate ?? DEFAULT_RATE, iv);
  return {
    strike, type, ltp, iv, ...g,
    changePct: prev && prev > 0 ? ((ltp - prev) / prev) * 100 : null,
    intrinsic: intr,
    timeValue: Math.max(0, ltp - intr),
    moneyness: strike === atm ? 'ATM' : intr > 0 ? 'ITM' : 'OTM',
  };
}

/** Explicit listed strikes keep the replay table on the dataset's contract universe. */
export function chainForStrikes(inst: FnoInstrument, expiry: string, market: MarketInputs, strikes: number[]): ChainRow[] {
  inst = instrumentForExpiry(inst, expiry);
  const atm = atmStrike(market.spot, inst.strikeStep);
  return [...new Set(strikes)].sort((a, b) => a - b).map(strike => ({
    strike,
    ce: quote(inst, 'CE', strike, expiry, market, atm),
    pe: quote(inst, 'PE', strike, expiry, market, atm),
  }));
}

/** All displayed values for a quote use its server pricing instant, not render time. */
export function snapshotMarket(q: { spot: number; prevClose: number | null; iv: number; asOf: number; pricedAt?: number; optionTick?: number; futureTick?: number; listed?: ListedContracts }, nowMs?: number): MarketInputs {
  const timestamp = nowMs ?? q.pricedAt ?? q.asOf;
  if (!Number.isFinite(timestamp) || timestamp <= 0) throw new Error('Quote pricing time is unavailable. Refresh the quote.');
  return { spot: q.spot, prevClose: q.prevClose, iv: q.iv, nowMs: timestamp, optionTick: q.optionTick, futureTick: q.futureTick, listed: q.listed };
}

export const analyticalProvider: OptionChainProvider = {
  source: 'model',
  listExpiries,
  genStrikes,
  computeChain(inst, expiry, market, strikeCount = 15) {
    inst = instrumentForExpiry(inst, expiry);
    return chainForStrikes(inst, expiry, market, genStrikes(market.spot, inst.strikeStep, strikeCount));
  },
};

export function futuresBoard(inst: FnoInstrument, market: MarketInputs): FutureQuote[] {
  // Index futures list monthly contracts only (near/next/far).
  const monthly = listExpiries({ ...inst, expiry: { ...inst.expiry, weekly: false } }, market.nowMs);
  return monthly.map(expiry => {
    const ltp = futurePrice(expiry, market, inst.tickSize);
    const prev = previousMark(m => futurePrice(expiry, m, inst.tickSize), market);
    return { expiry, ltp, basis: Number((ltp - market.spot).toFixed(2)), changePct: prev ? ((ltp - prev) / prev) * 100 : null, lotSize: instrumentForExpiry(inst, expiry).lotSize };
  });
}
