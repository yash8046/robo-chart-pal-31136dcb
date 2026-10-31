// Isolated F&O practice account ledger (virtual money). Pure: the fno-paper function
// prices every leg server-side, then applies these transitions and commits with a version check.
import { intrinsic } from './math.ts';
import { futurePrice, optionPremium, type MarketInputs } from './chain.ts';
import type { FnoInstrument } from './instruments.ts';
import { analyzeStrategy, sideSign, type LegSpec, type PricedLeg } from './strategy.ts';

export const DEFAULT_MARGIN_PCT = 0.12;
export const MAX_OPEN_POSITIONS = 20;
export const MAX_LEGS = 4;
export const MAX_LOTS = 50;
const HISTORY_LIMIT = 100;

export interface FnoLeg extends PricedLeg { id: string }
export interface FnoPosition {
  id: string;
  instrument: string;
  expiry: string;
  lotSize: number;
  legs: FnoLeg[];
  strategyName?: string;
  openedAt: number;
  entrySpot: number;
  margin: number;
  entryCharges: number;
}
export interface ClosedFnoPosition extends FnoPosition {
  closedAt: number;
  exitPrices: number[];
  exitCharges: number;
  /** Net of entry and exit charges. */
  realized: number;
  reason: 'square_off' | 'expiry' | 'stop_loss' | 'target';
}
export interface FnoAccount { initialCash: number; cash: number; blocked: number; positions: FnoPosition[]; history: ClosedFnoPosition[] }

export const createFnoAccount = (initialCash: number): FnoAccount => ({ initialCash, cash: initialCash, blocked: 0, positions: [], history: [] });
export const availableCash = (a: FnoAccount) => Number((a.cash - a.blocked).toFixed(2));

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Estimated Indian F&O charges for one leg order (brokerage ₹20, STT, exchange, SEBI, stamp, GST). */
export function legCharges(kind: 'option' | 'future', side: 'buy' | 'sell', price: number, units: number): number {
  const turnover = price * units;
  const brokerage = turnover > 0 ? 20 : 0;
  const stt = side === 'sell' ? turnover * (kind === 'option' ? 0.0015 : 0.0005) : 0;
  const txn = turnover * (kind === 'option' ? 0.0003503 : 0.0000173);
  const sebi = turnover * 1e-6;
  const stamp = side === 'buy' ? turnover * (kind === 'option' ? 0.00003 : 0.00002) : 0;
  const gst = 0.18 * (brokerage + txn + sebi);
  return r2(brokerage + stt + txn + sebi + stamp + gst);
}

export function priceLeg(leg: LegSpec, inst: FnoInstrument, expiry: string, market: MarketInputs): number {
  return leg.kind === 'future' ? futurePrice(expiry, market, inst.tickSize) : optionPremium(leg.optionType!, leg.strike!, expiry, market, inst.tickSize);
}

/** Short-side exposure; defined-risk structures are capped at their maximum expiry loss. */
export function requiredMargin(legs: PricedLeg[], lotSize: number, expiry: string, market: MarketInputs, marginPct = DEFAULT_MARGIN_PCT): number {
  const naive = legs.reduce((sum, leg) => {
    const units = leg.lots * lotSize;
    if (leg.kind === 'future') return sum + market.spot * units * marginPct;
    if (leg.side === 'sell') return sum + Math.max(market.spot * units * marginPct, leg.entryPrice * units);
    return sum;
  }, 0);
  if (naive === 0) return 0;
  const { maxLoss } = analyzeStrategy(legs, lotSize, expiry, market, 2);
  return r2(maxLoss === null ? naive : Math.min(naive, maxLoss));
}

export function validateLegs(legs: LegSpec[], inst: FnoInstrument): void {
  if (!legs.length || legs.length > MAX_LEGS) throw new Error(`Use 1–${MAX_LEGS} legs.`);
  for (const leg of legs) {
    if (!Number.isInteger(leg.lots) || leg.lots < 1 || leg.lots > MAX_LOTS) throw new Error(`Lots must be 1–${MAX_LOTS}.`);
    if (leg.kind === 'option') {
      if (leg.optionType !== 'CE' && leg.optionType !== 'PE') throw new Error('Choose call or put.');
      if (!(leg.strike! > 0) || Math.abs(leg.strike! / inst.strikeStep - Math.round(leg.strike! / inst.strikeStep)) > 1e-9) throw new Error('Strike is not on the exchange strike grid.');
    }
  }
}

export function openFnoPosition(account: FnoAccount, input: { id: string; inst: FnoInstrument; expiry: string; legs: FnoLeg[]; strategyName?: string; market: MarketInputs; marginPct?: number }): FnoAccount {
  if (account.positions.length >= MAX_OPEN_POSITIONS) throw new Error(`Square off a position first (max ${MAX_OPEN_POSITIONS} open).`);
  const { inst, expiry, legs, market } = input;
  const lotSize = inst.lotSize;
  let cash = account.cash;
  let charges = 0;
  for (const leg of legs) {
    const units = leg.lots * lotSize;
    if (leg.kind === 'option') cash -= sideSign(leg.side) * leg.entryPrice * units;
    charges += legCharges(leg.kind, leg.side, leg.entryPrice, units);
  }
  cash -= charges;
  const margin = requiredMargin(legs, lotSize, expiry, market, input.marginPct);
  const next: FnoAccount = { ...account, cash: r2(cash), blocked: r2(account.blocked + margin) };
  if (availableCash(next) < 0) throw new Error('Not enough virtual funds for premium, margin and charges.');
  const position: FnoPosition = { id: input.id, instrument: inst.symbol, expiry, lotSize, legs, strategyName: input.strategyName, openedAt: market.nowMs, entrySpot: market.spot, margin, entryCharges: r2(charges) };
  return { ...next, positions: [position, ...account.positions] };
}

export function closeFnoPosition(account: FnoAccount, positionId: string, exitPrices: number[], reason: ClosedFnoPosition['reason'], nowMs: number): FnoAccount {
  const position = account.positions.find(p => p.id === positionId);
  if (!position) throw new Error('Position not found.');
  if (exitPrices.length !== position.legs.length) throw new Error('Exit prices do not match legs.');
  let cash = account.cash, exitCharges = 0, gross = 0;
  position.legs.forEach((leg, i) => {
    const units = leg.lots * position.lotSize;
    const exit = exitPrices[i];
    const sign = sideSign(leg.side);
    gross += sign * (exit - leg.entryPrice) * units;
    cash += leg.kind === 'option' ? sign * exit * units : sign * (exit - leg.entryPrice) * units;
    // Expiry settlement at intrinsic carries no order brokerage; STT applies to exercised ITM options only approx.
    exitCharges += reason === 'expiry' ? 0 : legCharges(leg.kind, leg.side === 'buy' ? 'sell' : 'buy', exit, units);
  });
  cash -= exitCharges;
  const closed: ClosedFnoPosition = { ...position, closedAt: nowMs, exitPrices, exitCharges: r2(exitCharges), realized: r2(gross - position.entryCharges - exitCharges), reason };
  return {
    ...account,
    cash: r2(cash),
    blocked: r2(Math.max(0, account.blocked - position.margin)),
    positions: account.positions.filter(p => p.id !== positionId),
    history: [closed, ...account.history].slice(0, HISTORY_LIMIT),
  };
}

/** Expiry settlement prices: options at intrinsic, futures at the settlement spot. */
export function settlementPrices(position: FnoPosition, settleSpot: number): number[] {
  return position.legs.map(leg => leg.kind === 'future' ? settleSpot : Number(intrinsic(leg.optionType!, settleSpot, leg.strike!).toFixed(2)));
}

/** Mark-to-market P&L before exit charges. */
export function positionMtm(position: FnoPosition, marks: number[]): number {
  return r2(position.legs.reduce((s, leg, i) => s + sideSign(leg.side) * (marks[i] - leg.entryPrice) * leg.lots * position.lotSize, 0));
}
