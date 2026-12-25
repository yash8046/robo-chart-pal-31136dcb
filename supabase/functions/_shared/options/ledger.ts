// Isolated F&O practice account ledger (virtual money). Pure: the fno-paper function
// prices every leg server-side, then applies these transitions and commits with a version check.
import { intrinsic } from './math.ts';
import { contractKey, futurePrice, optionPremium, type MarketInputs } from './chain.ts';
import type { FnoInstrument } from './instruments.ts';
import { analyzeStrategy, sideSign, type LegSpec, type PricedLeg } from './strategy.ts';

// Per-asset-class margin fraction (SPAN + exposure, as a % of notional).
// The number has to match broker displays with OUR current lot sizes in
// _shared/options/instruments.ts (NIFTY lot=65) — brokers using lot=75 show
// the same cash figure at a smaller %, so a direct % copy would land wrong.
//
// Benchmark for NIFTY 29 Dec FUT at spot 26,014:
//   Groww           ₹1,93,000   (lot 75 → their 9.93 %, equivalent to 11.44 % at lot 65)
//   ZeroStake       ₹1,91,000   (lot 75 → their 9.82 %, equivalent to 11.32 % at lot 65)
//   Zerodha calc.   ₹2,20,303   (SPAN + wider exposure band — not what users recognise)
//
// `index: 0.114` solves for the midpoint of Groww / ZS at our lot size:
//   26014 × 65 × 0.114 = ₹1,92,744 ≈ the two broker displays within ₹300.
// Admin overrides still available via `settings.marginPct`.
//
// REA note: ZeroStake pulls SPAN from Upstox's public
// jspan-margin-calculator-pub endpoint and Zerodha's SPAN calculator as a
// fallback; replicating either as a live upstream requires an instrument-key
// table (NIFTY → NSE_FO|35001) that we don't maintain yet.  Until that lands
// (own PR), these tuned constants keep the display within 1 % of ZS.
export const MARGIN_PCT_BY_KIND: Record<'index' | 'stock' | 'commodity', number> = {
  index: 0.114,
  // Stock F&O carry a higher SPAN + VaR band (more idiosyncratic risk).
  stock: 0.20,
  // MCX contracts: crude ~13 %, gold/silver ~8–10 %, nat gas ~15 %. Midpoint
  // tuned so GOLD / SILVER previews don't double broker figures. Per-symbol
  // tuning can follow when benchmark captures are available.
  commodity: 0.12,
};

// Backward-compat alias for the handful of call sites that don't yet thread
// the instrument's `kind`. Tuned to the index default so NIFTY/BANKNIFTY
// previews behave correctly without any caller changes.
export const DEFAULT_MARGIN_PCT = MARGIN_PCT_BY_KIND.index;

/** Pick the right default margin % for an instrument. Falls back to the
 *  flat default when the kind isn't one of the tracked classes. */
export function marginPctFor(inst: { kind?: 'index' | 'stock' | 'commodity' } | null | undefined): number {
  if (inst?.kind && inst.kind in MARGIN_PCT_BY_KIND) return MARGIN_PCT_BY_KIND[inst.kind];
  return DEFAULT_MARGIN_PCT;
}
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

/** Price of one leg: the exchange's own when the market carries one (`listed`), else the calculated
 *  price. Money paths check `hasContractPrice` first, so a live fill never uses the calculated one;
 *  replay and strategy previews may. */
export function priceLeg(leg: LegSpec, inst: FnoInstrument, expiry: string, market: MarketInputs): number {
  const listed = market.listed?.prices[contractKey(leg, expiry)];
  if (listed !== undefined && listed > 0) return r2(listed);
  return leg.kind === 'future' ? futurePrice(expiry, market, inst.tickSize) : optionPremium(leg.optionType!, leg.strike!, expiry, market, inst.tickSize);
}

/** Cash required to open the position — matches ZeroStake's "Req" display.
 *  - Futures (buy or sell): SPAN + exposure on the entry price × units.
 *  - Option SELL: max(SPAN on underlying, premium received) — downside
 *    exposure is theoretically unlimited for calls / large for puts.
 *  - Option BUY: premium × units (cash outflow; no margin). Previously
 *    returned 0 which made the Buy pill read ₹0 and confused users.
 *
 *  Buy legs get a +0.03 % slippage cushion on top of the SPAN rate so Req
 *  matches ZeroStake's asymmetric display — reverse-engineered from the
 *  live ticket: BUY = ltp×units×0.11395, SELL = ltp×units×0.11363 for
 *  NIFTY Dec Fut (ZS basket_margin_quote server API). */
export function requiredMargin(legs: PricedLeg[], lotSize: number, expiry: string, market: MarketInputs, marginPct = DEFAULT_MARGIN_PCT): number {
  const buyBoost = 1.0032; // +0.32 % ≈ ask-side slippage cushion
  const naive = legs.reduce((sum, leg) => {
    const units = leg.lots * lotSize;
    const pct = marginPct * (leg.side === 'buy' && leg.kind === 'future' ? buyBoost : 1);
    if (leg.kind === 'future') {
      const price = leg.entryPrice > 0 ? leg.entryPrice : market.spot;
      return sum + price * units * pct;
    }
    if (leg.side === 'sell') return sum + Math.max(market.spot * units * pct, leg.entryPrice * units);
    // Option BUY: the premium IS the cash required.
    return sum + Math.max(0, leg.entryPrice) * units;
  }, 0);
  if (naive === 0) return 0;
  const { maxLoss } = analyzeStrategy(legs, lotSize, expiry, market, 2);
  // Only cap by maxLoss for multi-leg DEFINED-RISK structures (spreads).
  // Single BUY option already has its premium as the correct cash outflow,
  // and that premium equals its maxLoss, so the min() is a no-op here —
  // but for a bear-call-spread the cap is the real max loss.
  return r2(maxLoss === null ? naive : Math.min(naive, maxLoss));
}

/** Same contract, whatever the side. Expiry and instrument are compared by the caller. */
export const sameContract = (a: LegSpec, b: LegSpec) => a.kind === b.kind
  && (a.kind === 'future' || (a.optionType === b.optionType && Number(a.strike) === Number(b.strike)));

export function validateLegs(legs: LegSpec[], inst: FnoInstrument): void {
  if (!legs.length || legs.length > MAX_LEGS) throw new Error(`Use 1–${MAX_LEGS} legs.`);
  if (legs.some((a, i) => legs.some((b, j) => j > i && sameContract(a, b) && a.side !== b.side))) throw new Error('This order buys and sells the same contract. Remove one side.');
  for (const leg of legs) {
    if (!Number.isInteger(leg.lots) || leg.lots < 1 || leg.lots > MAX_LOTS) throw new Error(`Lots must be 1–${MAX_LOTS}.`);
    if (leg.kind === 'option') {
      if (leg.optionType !== 'CE' && leg.optionType !== 'PE') throw new Error('Choose call or put.');
      if (!(leg.strike! > 0) || Math.abs(leg.strike! / inst.strikeStep - Math.round(leg.strike! / inst.strikeStep)) > 1e-9) throw new Error('Strike is not on the exchange strike grid.');
    }
  }
}

/** Margin to block for legs that are held: what the position needs, less the premium already paid for it. */
function marginToBlock(legs: PricedLeg[], lotSize: number, expiry: string, market: MarketInputs, marginPct: number): number {
  const netDebit = legs.reduce((sum, leg) => leg.kind === 'option' ? sum + sideSign(leg.side) * leg.entryPrice * leg.lots * lotSize : sum, 0);
  return r2(Math.max(0, requiredMargin(legs, lotSize, expiry, market, marginPct) - Math.max(0, r2(netDebit))));
}

export function openFnoPosition(account: FnoAccount, input: { id: string; inst: FnoInstrument; expiry: string; legs: FnoLeg[]; strategyName?: string; market: MarketInputs; marginPct?: number; marginOverride?: number }): FnoAccount {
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
  // requiredMargin() counts the premium of bought options as money needed. It has just been
  // paid from cash, so blocking it as well would charge the buyer twice.
  const premiumPaid = Math.max(0, account.cash - cash);
  cash -= charges;
  // Prefer the caller-supplied SPAN+exposure margin (computed via
  // `_shared/options/spanMargin.ts` → Zerodha's public calculator) so the
  // amount we block matches the ticket's displayed "Margin (SPAN+Exp)".
  // Falls back to the ledger's flat-% heuristic when the proxy was down.
  // Priority: explicit SPAN override (from live upstream) → caller's
  // marginPct (admin setting) → per-asset-class default based on inst.kind.
  const effectivePct = input.marginPct ?? marginPctFor(inst);
  const margin = input.marginOverride != null && input.marginOverride >= 0
    ? r2(input.marginOverride)
    : r2(Math.max(0, requiredMargin(legs, lotSize, expiry, market, effectivePct) - premiumPaid));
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

/** Positions whose stop-loss and target close them as a whole; new lots never join them. */
export const isBracketPosition = (p: Pick<FnoPosition, 'strategyName'>) => p.strategyName === 'Bracket';

type ContractRef = { instrument: string; expiry: string; lotSize: number };

/** Where lots of the opposite side are held, in the order they close: single contracts first,
 *  then bracket positions, then strategy legs; the oldest first within each group. */
function oppositeHoldings(positions: FnoPosition[], ref: ContractRef, leg: LegSpec): { position: FnoPosition; legIndex: number; lots: number }[] {
  const rank = (p: FnoPosition) => p.legs.length > 1 ? 2 : isBracketPosition(p) ? 1 : 0;
  return positions
    .filter(p => p.instrument === ref.instrument && p.expiry === ref.expiry && p.lotSize === ref.lotSize)
    .flatMap(p => p.legs.flatMap((l, legIndex) => l.side !== leg.side && sameContract(l, leg) ? [{ position: p, legIndex, lots: l.lots }] : []))
    .sort((a, b) => rank(a.position) - rank(b.position) || a.position.openedAt - b.position.openedAt);
}

/** Lots of the other side that an order for this leg would close. */
export function closableLots(account: Pick<FnoAccount, 'positions'>, ref: ContractRef, leg: LegSpec): number {
  return oppositeHoldings(account.positions, ref, leg).reduce((sum, h) => sum + h.lots, 0);
}

/** The part of an order that opens or adds, once everything it can close is closed. */
export function openingLegs<T extends LegSpec>(account: Pick<FnoAccount, 'positions'>, ref: ContractRef, legs: T[]): T[] {
  return legs.flatMap(leg => {
    const lots = leg.lots - Math.min(leg.lots, closableLots(account, ref, leg));
    return lots > 0 ? [{ ...leg, lots }] : [];
  });
}

export interface FnoExecution {
  account: FnoAccount;
  /** One entry per position (or part of one) that this order closed. */
  closed: ClosedFnoPosition[];
  /** Position that holds the opened or added lots; null when the order only closed. */
  positionId: string | null;
  closedLots: number;
  openedLots: number;
  /** Profit booked by the closed part, net of its charges; null when nothing was closed. */
  realized: number | null;
}

/** Closes `lots` of one leg. A part of a position gets its own history id, because each closed
 *  trade is stored once per id; the last part keeps the id of the position. */
function reduceLeg(account: FnoAccount, position: FnoPosition, legIndex: number, lots: number, exitPrice: number, exitCharges: number, reason: ClosedFnoPosition['reason'], nowMs: number, restMargin: (legs: FnoLeg[]) => number, newId: () => string): { account: FnoAccount; closed: ClosedFnoPosition } {
  const leg = position.legs[legIndex];
  const units = lots * position.lotSize, sign = sideSign(leg.side);
  const gross = sign * (exitPrice - leg.entryPrice) * units;
  const restLegs = position.legs.flatMap((l, i) => i !== legIndex ? [l] : l.lots > lots ? [{ ...l, lots: l.lots - lots }] : []);
  const single = position.legs.length === 1;
  const whole = restLegs.length === 0;
  // A strategy keeps one charges figure for all legs, so its leg takes the part it caused.
  const entryCharges = whole ? position.entryCharges : r2(Math.min(position.entryCharges, single
    ? position.entryCharges * lots / leg.lots
    : legCharges(leg.kind, leg.side, leg.entryPrice, leg.lots * position.lotSize) * lots / leg.lots));
  const marginLeft = whole ? 0 : single ? r2(position.margin * (leg.lots - lots) / leg.lots) : restMargin(restLegs);
  const closed: ClosedFnoPosition = {
    ...position, id: whole ? position.id : newId(), legs: [{ ...leg, lots }], strategyName: whole ? position.strategyName : single ? position.strategyName : undefined,
    margin: r2(Math.max(0, position.margin - marginLeft)), entryCharges, closedAt: nowMs, exitPrices: [exitPrice], exitCharges: r2(exitCharges),
    realized: r2(gross - entryCharges - exitCharges), reason,
  };
  // What is left of a strategy is no longer that strategy, so it loses the name.
  const rest: FnoPosition | null = whole ? null : { ...position, legs: restLegs, strategyName: single ? position.strategyName : undefined, margin: marginLeft, entryCharges: r2(position.entryCharges - entryCharges) };
  return {
    account: {
      ...account,
      cash: r2(account.cash + (leg.kind === 'option' ? sign * exitPrice * units : gross) - exitCharges),
      blocked: r2(Math.max(0, account.blocked - position.margin + marginLeft)),
      positions: account.positions.flatMap(p => p.id !== position.id ? [p] : rest ? [rest] : []),
      history: [closed, ...account.history].slice(0, HISTORY_LIMIT),
    },
    closed,
  };
}

/** Closes some lots of a single-contract position and keeps the rest open. */
export function closeFnoLots(account: FnoAccount, positionId: string, lots: number, exitPrice: number, nowMs: number, newId: () => string = () => crypto.randomUUID()): FnoAccount {
  const position = account.positions.find(p => p.id === positionId);
  if (!position) throw new Error('Position not found.');
  if (position.legs.length !== 1) throw new Error('A strategy is squared off as a whole.');
  const leg = position.legs[0];
  if (!Number.isInteger(lots) || lots < 1 || lots > leg.lots) throw new Error(`Choose 1–${leg.lots} lots.`);
  const charges = legCharges(leg.kind, leg.side === 'buy' ? 'sell' : 'buy', exitPrice, lots * position.lotSize);
  return reduceLeg(account, position, 0, lots, exitPrice, charges, 'square_off', nowMs, () => 0, newId).account;
}

/** Executes an order the way an exchange account does: a contract has one net side.
 *  Opposite lots close first and book their profit; what is left opens a position or joins
 *  the one already held at the weighted average price. Every fill goes through here, so a
 *  market order, limit, basket, GTT and after-market order all match the same way. */
export function executeFnoOrder(account: FnoAccount, input: { id: string; inst: FnoInstrument; expiry: string; legs: FnoLeg[]; strategyName?: string; market: MarketInputs; marginPct?: number; /** Margin for the opening part only, see openingLegs(). */ marginOverride?: number; newId?: () => string }): FnoExecution {
  const { inst, expiry, market } = input;
  const newId = input.newId ?? (() => crypto.randomUUID());
  const marginPct = input.marginPct ?? marginPctFor(inst);
  const ref: ContractRef = { instrument: inst.symbol, expiry, lotSize: inst.lotSize };
  const closed: ClosedFnoPosition[] = [];
  const opening: { leg: FnoLeg; charges: number }[] = [];
  let next = account, closedLots = 0;
  for (const leg of input.legs) {
    // One order pays one brokerage, shared between the closing and the opening lots.
    const charges = legCharges(leg.kind, leg.side, leg.entryPrice, leg.lots * inst.lotSize);
    let left = leg.lots;
    for (const held of oppositeHoldings(next.positions, ref, leg)) {
      if (left === 0) break;
      const position = next.positions.find(p => p.id === held.position.id)!;
      const take = Math.min(left, held.lots);
      const step = reduceLeg(next, position, held.legIndex, take, leg.entryPrice, charges * take / leg.lots, 'square_off', market.nowMs, legs => marginToBlock(legs, position.lotSize, expiry, market, marginPct), newId);
      next = step.account; closed.push(step.closed);
      left -= take; closedLots += take;
    }
    if (left > 0) opening.push({ leg: { ...leg, lots: left }, charges: charges * left / leg.lots });
  }
  const realized = closed.length ? r2(closed.reduce((sum, c) => sum + c.realized, 0)) : null;
  if (!opening.length) {
    // Closing is always allowed, except when it uncovers a sold leg the account cannot carry.
    if (next.blocked > account.blocked && availableCash(next) < 0) throw new Error('Closing this leg leaves a sold leg without cover, and there are not enough virtual funds for its margin.');
    return { account: next, closed, positionId: null, closedLots, openedLots: 0, realized };
  }

  const legs = opening.map(o => o.leg);
  const charges = r2(opening.reduce((sum, o) => sum + o.charges, 0));
  const premium = legs.reduce((sum, leg) => leg.kind === 'option' ? sum + sideSign(leg.side) * leg.entryPrice * leg.lots * inst.lotSize : sum, 0);
  const margin = input.marginOverride != null && input.marginOverride >= 0 ? r2(input.marginOverride) : marginToBlock(legs, inst.lotSize, expiry, market, marginPct);
  const funded: FnoAccount = { ...next, cash: r2(next.cash - premium - charges), blocked: r2(next.blocked + margin) };
  if (availableCash(funded) < 0) throw new Error('Not enough virtual funds for premium, margin and charges.');
  const openedLots = legs.reduce((sum, leg) => sum + leg.lots, 0);

  const same = legs.length === 1 ? next.positions.find(p => p.legs.length === 1 && !isBracketPosition(p) && p.instrument === ref.instrument && p.expiry === expiry
    && p.lotSize === inst.lotSize && p.legs[0].side === legs[0].side && sameContract(p.legs[0], legs[0])) : undefined;
  if (same) {
    const held = same.legs[0], added = legs[0], lots = held.lots + added.lots;
    const average = (a: number, b: number) => (a * held.lots + b * added.lots) / lots; // not rounded, or the profit would drift
    const merged: FnoPosition = {
      ...same, legs: [{ ...held, lots, entryPrice: average(held.entryPrice, added.entryPrice) }], entrySpot: r2(average(same.entrySpot, market.spot)),
      margin: r2(same.margin + margin), entryCharges: r2(same.entryCharges + charges),
    };
    return { account: { ...funded, positions: funded.positions.map(p => p.id === same.id ? merged : p) }, closed, positionId: same.id, closedLots, openedLots, realized };
  }
  if (next.positions.length >= MAX_OPEN_POSITIONS) throw new Error(`Square off a position first (max ${MAX_OPEN_POSITIONS} open).`);
  const position: FnoPosition = {
    id: input.id, instrument: inst.symbol, expiry, lotSize: inst.lotSize, legs, strategyName: closed.length ? undefined : input.strategyName,
    openedAt: market.nowMs, entrySpot: market.spot, margin, entryCharges: charges,
  };
  return { account: { ...funded, positions: [position, ...funded.positions] }, closed, positionId: position.id, closedLots, openedLots, realized };
}

/** Contracts held on both sides at once. Only accounts from before orders were matched have them. */
export function unmatchedPairs(account: Pick<FnoAccount, 'positions'>): { long: FnoPosition; short: FnoPosition }[] {
  const singles = account.positions.filter(p => p.legs.length === 1);
  return singles.filter(p => p.legs[0].side === 'buy').flatMap(long => {
    const short = singles.find(p => p.legs[0].side === 'sell' && p.instrument === long.instrument && p.expiry === long.expiry && p.lotSize === long.lotSize && sameContract(p.legs[0], long.legs[0]));
    return short ? [{ long, short }] : [];
  });
}

/** Matches such pairs. Both sides have already traded, so the profit is fixed (sold price minus
 *  bought price), no market price is needed and no further charges are due. */
export function matchOpenPairs(account: FnoAccount, nowMs: number, newId: () => string = () => crypto.randomUUID()): { account: FnoAccount; closed: ClosedFnoPosition[] } {
  let next = account;
  const closed: ClosedFnoPosition[] = [];
  for (let pair = unmatchedPairs(next)[0]; pair; pair = unmatchedPairs(next)[0]) {
    // The later trade closed the earlier one: it becomes the exit, and its charges the exit charges.
    const [first, second] = pair.long.openedAt <= pair.short.openedAt ? [pair.long, pair.short] : [pair.short, pair.long];
    const lots = Math.min(first.legs[0].lots, second.legs[0].lots);
    const whole = second.legs[0].lots === lots;
    const exitCharges = whole ? second.entryCharges : r2(second.entryCharges * lots / second.legs[0].lots);
    const marginLeft = whole ? 0 : r2(second.margin * (second.legs[0].lots - lots) / second.legs[0].lots);
    // The second trade already moved its premium and charges, so only the first one is closed in cash terms.
    const step = reduceLeg(next, first, 0, lots, second.legs[0].entryPrice, exitCharges, 'square_off', nowMs, () => 0, newId);
    const leg = second.legs[0], sign = sideSign(leg.side);
    const cashAlreadyMoved = (leg.kind === 'option' ? -sign * leg.entryPrice * lots * second.lotSize : 0) - exitCharges;
    next = {
      ...step.account, cash: r2(step.account.cash - cashAlreadyMoved), blocked: r2(Math.max(0, step.account.blocked - second.margin + marginLeft)),
      positions: step.account.positions.flatMap(p => p.id !== second.id ? [p] : whole ? [] : [{ ...second, legs: [{ ...leg, lots: leg.lots - lots }], margin: marginLeft, entryCharges: r2(second.entryCharges - exitCharges) }]),
    };
    closed.push(step.closed);
  }
  return { account: next, closed };
}

/** Expiry settlement prices: options at intrinsic, futures at the settlement spot. */
export function settlementPrices(position: FnoPosition, settleSpot: number): number[] {
  return position.legs.map(leg => leg.kind === 'future' ? settleSpot : Number(intrinsic(leg.optionType!, settleSpot, leg.strike!).toFixed(2)));
}

/** Mark-to-market P&L before exit charges. */
export function positionMtm(position: FnoPosition, marks: number[]): number {
  return r2(position.legs.reduce((s, leg, i) => s + sideSign(leg.side) * (marks[i] - leg.entryPrice) * leg.lots * position.lotSize, 0));
}
