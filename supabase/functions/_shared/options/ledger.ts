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

/** Fill price for one leg. Market/square-off callers may pass `liveLtp` from the
 *  fno-live snapshot store (liveLtpLookupFor); when it is a positive number the
 *  leg fills at that live quote (rounded to the exchange tick) instead of the
 *  model premium, matching ZeroStake's behaviour. A null/undefined/≤0 override
 *  falls back to the Black-Scholes model — resting limit/bracket evaluations
 *  pass nothing here, so trigger detection stays on the shared model price.
 *  MCX markets carry the exchange's own prices, which win on every path. */
export function priceLeg(leg: LegSpec, inst: FnoInstrument, expiry: string, market: MarketInputs, liveLtp?: number | null): number {
  const listed = market.listed?.prices[contractKey(leg, expiry)];
  if (listed !== undefined && listed > 0) return r2(listed);
  if (typeof liveLtp === 'number' && liveLtp > 0 && Number.isFinite(liveLtp)) {
    const tick = inst.tickSize > 0 ? inst.tickSize : 0.05;
    return Math.round(Math.round(liveLtp / tick) * tick * 100) / 100;
  }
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

/** Expiry settlement prices: options at intrinsic, futures at the settlement spot. */
export function settlementPrices(position: FnoPosition, settleSpot: number): number[] {
  return position.legs.map(leg => leg.kind === 'future' ? settleSpot : Number(intrinsic(leg.optionType!, settleSpot, leg.strike!).toFixed(2)));
}

/** Mark-to-market P&L before exit charges. */
export function positionMtm(position: FnoPosition, marks: number[]): number {
  return r2(position.legs.reduce((s, leg, i) => s + sideSign(leg.side) * (marks[i] - leg.entryPrice) * leg.lots * position.lotSize, 0));
}
