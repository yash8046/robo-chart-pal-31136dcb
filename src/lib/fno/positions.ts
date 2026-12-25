// What the positions screens show and calculate. Pure, so the numbers on the card, in the exit
// sheet and in the tests come from one place.
import { findInstrument } from '../../../supabase/functions/_shared/options/instruments';
import { legCharges, positionMtm, priceLeg, type FnoPosition } from '../../../supabase/functions/_shared/options/ledger';
import { sideSign, type LegSpec, type Side } from '../../../supabase/functions/_shared/options/strategy';
import { inr, marketInputs, type FnoExecutionResult, type FnoQuote } from './api';
import { isEstimate } from './contractPrices';

/** Order levels are typed and stored in rupees, whatever currency the account displays. */
export const rupees = (n: number) => `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const lotsText = (n: number) => `${n} lot${n === 1 ? '' : 's'}`;
export const contractText = (leg: LegSpec) => (leg.kind === 'future' ? 'Future' : `${leg.strike} ${leg.optionType}`);
export const legText = (leg: LegSpec) => `${leg.side === 'buy' ? 'Buy' : 'Sell'} ${lotsText(leg.lots)} · ${contractText(leg)}`;

/** "NIFTY 25500 CE" for one contract, the strategy's name for several. */
export function positionName(p: Pick<FnoPosition, 'instrument' | 'legs' | 'strategyName'>): string {
  if (p.legs.length === 1) return `${p.instrument} ${contractText(p.legs[0])}`;
  return p.strategyName ?? `${p.instrument} · ${p.legs.length} legs`;
}

export interface PositionView {
  /** Price of each leg now. */
  marks: number[];
  /** The exchange has no price for one of the legs, so its number is calculated. */
  estimated: boolean;
  /** Profit now, before the charges of selling. */
  pnl: number;
  /** Profit as a share of the money the position ties up; null when it ties up none. */
  pct: number | null;
}

export function viewPosition(p: FnoPosition, quote: FnoQuote | undefined): PositionView | null {
  const inst = findInstrument(p.instrument);
  if (!quote || !inst) return null;
  const market = marketInputs(quote);
  const marks = p.legs.map(l => priceLeg(l, inst, p.expiry, market));
  const pnl = positionMtm(p, marks);
  const debit = p.legs.reduce((sum, l) => (l.kind === 'option' ? sum + sideSign(l.side) * l.entryPrice * l.lots * p.lotSize : sum), 0);
  const used = p.margin + Math.max(0, debit);
  return { marks, estimated: p.legs.some(l => isEstimate(quote, l, p.expiry)), pnl, pct: used > 0 ? (pnl / used) * 100 : null };
}

/** What leaving some lots would book now, after its share of the charges. */
export function exitEstimate(p: FnoPosition, marks: number[], lots?: number): { units: number; charges: number; result: number } {
  const single = p.legs.length === 1;
  let units = 0, charges = 0, gross = 0;
  p.legs.forEach((leg, i) => {
    const n = (single && lots ? lots : leg.lots) * p.lotSize;
    units += n;
    gross += sideSign(leg.side) * (marks[i] - leg.entryPrice) * n;
    charges += legCharges(leg.kind, leg.side === 'buy' ? 'sell' : 'buy', marks[i], n);
  });
  const share = single && lots ? lots / p.legs[0].lots : 1;
  return { units, charges, result: Math.round((gross - charges - p.entryCharges * share) * 100) / 100 };
}

const signed = (n: number) => `${n >= 0 ? '+' : ''}${inr(n)}`;

/** Toast text for a filled market order. Older servers do not report what an order closed. */
export function executionText(side: Side, lots: number, name: string, done: FnoExecutionResult | undefined): { title: string; description?: string } {
  const verb = side === 'buy' ? 'Bought' : 'Sold';
  const title = `${verb} ${lotsText(lots)} · ${name}`;
  if (!done) return { title };
  const at = done.price ? `at ${inr(done.price)}` : '';
  if (!done.closedLots) return { title, description: at || undefined };
  const parts = [`Closed ${lotsText(done.closedLots)}${done.realized !== null ? `, booked ${signed(done.realized)}` : ''}`];
  if (done.openedLots) parts.push(`opened ${lotsText(done.openedLots)}`);
  return { title, description: `${parts.join(' and ')}.` };
}
