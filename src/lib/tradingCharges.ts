/**
 * Centralised paper-trading fee + P&L engine.
 *
 * One source of truth used by stocks (IN + US), crypto, and SIP execution
 * (both client-side and the sip-cron edge function via the mirrored file in
 * supabase/functions/_shared/tradingCharges.ts).
 *
 * Goals:
 *  - Feel realistic like a real broker, but stay simple and transparent.
 *  - Pure functions, no side effects, fully unit-testable.
 *  - All output in INR — callers convert non-INR notionals before invoking.
 *
 * NOTE: SIP runs through a mirrored helper on the edge function. If you
 * change the rate table here, update `supabase/functions/_shared/tradingCharges.ts`
 * to match.
 */

export type ChargeMarket = 'in_stock' | 'us_stock' | 'crypto';
export type ChargeMode = 'regular' | 'sip';

export interface ChargeBreakdown {
  brokerage: number;
  exchange: number;
  gst: number;
  slippage: number;
}

export interface CalculatedCharges extends ChargeBreakdown {
  total: number;
  market: ChargeMarket;
  mode: ChargeMode;
  notional: number;
}

export interface RealizedPnLInput {
  quantity: number;
  avgBuyPrice: number;
  sellPrice: number;
  proRataBuyCharges: number;
  sellCharges: number;
}

export interface UnrealizedPnLInput {
  quantity: number;
  avgBuyPrice: number;
  currentPrice: number;
  market: ChargeMarket;
  /** Already-paid buy-side charges sitting on this position. */
  buyCharges?: number;
}

const round2 = (v: number) => Math.round(v * 100) / 100;

/**
 * Approximate live USD→INR. Updated by callers via setExitChargeUsdInr() so the
 * helper stays pure but US-stock minimums can still be expressed in INR.
 */
let USD_TO_INR_HINT = 85.5;
export function setExitChargeUsdInr(rate: number) {
  if (Number.isFinite(rate) && rate > 50 && rate < 200) USD_TO_INR_HINT = rate;
}

/**
 * Lightweight broker-style fee table. Percentages are applied to the order
 * notional (price × qty). Minimums enforce a floor for tiny trades.
 *
 * Regular rates roughly match discount brokers; SIP rates are intentionally
 * lower to reward scheduled investing.
 */
function rates(market: ChargeMarket, mode: ChargeMode) {
  if (mode === 'sip') {
    if (market === 'crypto') return { brokerage: 0.0003, exchange: 0, gst: 0, slippage: 0, minInr: 0 };
    // Indian + US SIP both 0.01% with ₹1 minimum.
    return { brokerage: 0.0001, exchange: 0, gst: 0, slippage: 0, minInr: 1 };
  }
  switch (market) {
    case 'in_stock':
      // 0.03% brokerage + 0.02% exchange + 18% GST on brokerage, min ₹1
      return { brokerage: 0.0003, exchange: 0.0002, gst: 0.18, slippage: 0, minInr: 1 };
    case 'us_stock':
      // 0.05% platform + 0.01% SEC, min $0.10 (converted to INR)
      return { brokerage: 0.0005, exchange: 0.0001, gst: 0, slippage: 0, minInr: 0.10 * USD_TO_INR_HINT };
    case 'crypto':
      // 0.10% trading + 0.05% spread/slippage, min ₹1 so tiny trades don't
      // display "₹0.00 charges" while the engine still debits the rounded total.
      return { brokerage: 0.001, exchange: 0, gst: 0, slippage: 0.0005, minInr: 1 };
  }
}

export function calculateCharges(input: {
  market: ChargeMarket;
  mode?: ChargeMode;
  notional: number;
}): CalculatedCharges {
  const mode: ChargeMode = input.mode ?? 'regular';
  const notional = Math.max(0, Number(input.notional) || 0);
  const r = rates(input.market, mode);

  const brokerage = round2(notional * r.brokerage);
  const exchange = round2(notional * r.exchange);
  const gst = round2(brokerage * r.gst);
  const slippage = round2(notional * r.slippage);

  let total = round2(brokerage + exchange + gst + slippage);
  if (r.minInr > 0 && total < r.minInr && notional > 0) total = round2(r.minInr);

  return {
    market: input.market,
    mode,
    notional: round2(notional),
    brokerage,
    exchange,
    gst,
    slippage,
    total,
  };
}

/** Convenience: just the total, used for unrealized P&L exit-fee estimates. */
export function estimateExitCharges(market: ChargeMarket, notional: number): number {
  return calculateCharges({ market, notional, mode: 'regular' }).total;
}

/**
 * Realized P&L = (sell − avgBuy) × qty − buy charges allocated to the
 * sold quantity − sell charges. Negative values are surfaced as-is.
 */
export function calculateRealizedPnL(input: RealizedPnLInput): number {
  const { quantity, avgBuyPrice, sellPrice, proRataBuyCharges, sellCharges } = input;
  const gross = (sellPrice - avgBuyPrice) * quantity;
  return round2(gross - (proRataBuyCharges || 0) - (sellCharges || 0));
}

/**
 * Unrealized P&L includes a projected exit charge so the number the user
 * sees matches what they would actually pocket if they sold right now.
 */
export function calculateUnrealizedPnL(input: UnrealizedPnLInput): number {
  const { quantity, avgBuyPrice, currentPrice, market, buyCharges = 0 } = input;
  const notional = currentPrice * quantity;
  const exitFee = estimateExitCharges(market, notional);
  const gross = (currentPrice - avgBuyPrice) * quantity;
  return round2(gross - buyCharges - exitFee);
}

/**
 * Total debit (buy) or net credit (sell) for the confirmation screen.
 */
export function computeTotalDebit(notional: number, charges: number) {
  return round2(notional + charges);
}
export function computeNetCredit(notional: number, charges: number) {
  return round2(notional - charges);
}

// Contract-note style breakdown with individual Indian-broker charge lines.
// Used by ChargesBreakdown.tsx to render a collapsible charge table.
export interface DetailedChargeBreakdown {
  side: 'buy' | 'sell';
  brokerage: number;
  stt: number;
  exchange: number;
  sebi: number;
  gst: number;
  stamp: number;
  total: number;
  net: number; // notional +/- total (debit for buy, credit for sell)
}

export const CHARGE_LABELS: Array<{ key: keyof Omit<DetailedChargeBreakdown, 'side' | 'total' | 'net'>; label: string; hint: string }> = [
  { key: 'brokerage', label: 'Brokerage',           hint: '0.03% of turnover (min ₹1)' },
  { key: 'stt',       label: 'STT/CTT',              hint: 'Securities Transaction Tax on sell side (0.1% delivery, 0.025% intraday)' },
  { key: 'exchange',  label: 'Exchange charges',     hint: '0.00325% NSE / 0.00275% BSE on turnover' },
  { key: 'sebi',      label: 'SEBI turnover fee',    hint: '₹10 per crore of turnover' },
  { key: 'gst',       label: 'GST',                  hint: '18% on brokerage + exchange charges' },
  { key: 'stamp',     label: 'Stamp duty',           hint: '0.015% on buy side (capped at ₹1,500 per order)' },
];
