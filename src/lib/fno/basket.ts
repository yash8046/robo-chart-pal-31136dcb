// Legs of a basket: several orders that are checked together and sent with one swipe.
//
// The quick basket of the option chain lives in this store until the app is closed. Baskets with a name
// are in savedBaskets.ts. Both are edited and sent by BasketSheet, one leg after the other through the
// normal order functions, so every fill is priced by the server.

import { create } from 'zustand';
import type { LegSpec, Side } from '../../../supabase/functions/_shared/options/strategy';
import type { MarketInputs } from '../../../supabase/functions/_shared/options/chain';
import { findInstrument, instrumentForExpiry, istDate, sessionCloseMs } from '../../../supabase/functions/_shared/options/instruments';
import { closableLots, MAX_LOTS, requiredMargin, type FnoAccount } from '../../../supabase/functions/_shared/options/ledger';
import { QUICK_LEGS } from './basketPolicy';

export type BasketOrderType = 'market' | 'limit';
export type BasketValidity = 'DAY' | 'IOC';

export interface BasketLeg extends LegSpec {
  /** Local id so React keys stay stable across edits. */
  id: string;
  symbol: string;
  expiry: string;
  orderType: BasketOrderType;
  /** Required when orderType === 'limit'. */
  limitPrice?: number;
  /** Limit legs only. DAY waits until session close; IOC cancels unless it fills at once. */
  validity: BasketValidity;
  /** The last-known LTP at the moment the leg was added, for the basket card. */
  snapPrice: number;
}

/** Shares in a basket. They are bought for delivery and sold from what is held. */
export interface StockLeg { id: string; kind: 'stock'; symbol: string; yahooSymbol: string; name: string; side: Side; quantity: number; snapPrice: number }
export type BasketItem = BasketLeg | StockLeg;
export type NewLeg = Omit<BasketLeg, 'id'> | Omit<StockLeg, 'id'>;
export const isStockLeg = (l: BasketItem): l is StockLeg => l.kind === 'stock';

interface BasketState {
  legs: BasketItem[];
  setLegs: (legs: BasketItem[]) => void;
  addLeg: (leg: NewLeg, maxLegs?: number) => { ok: boolean; reason?: string };
}

const uid = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : Math.random().toString(36).slice(2));

/** The same contract on the same side is one leg, whatever its size. */
const legKey = (l: BasketItem | NewLeg) => (l.kind === 'stock' ? ['stock', l.symbol, l.side] : [l.symbol, l.expiry, l.kind, l.optionType ?? '', l.strike ?? '', l.side]).join('|');
export const findLeg = (legs: readonly BasketItem[], leg: BasketItem | NewLeg) => legs.find(l => legKey(l) === legKey(leg));

/** Adds a leg, or its size to the same leg when it is there already. That needs no free slot. */
export function addToLegs(legs: BasketItem[], leg: NewLeg, maxLegs: number): { legs: BasketItem[] } | { reason: string } {
  const same = findLeg(legs, leg);
  if (same) {
    return { legs: legs.map(l => (l !== same ? l
      : isStockLeg(l) ? { ...l, quantity: l.quantity + (leg as StockLeg).quantity }
      : { ...l, lots: Math.min(MAX_LOTS, l.lots + (leg as BasketLeg).lots) })) };
  }
  if (legs.length >= maxLegs) return { reason: `A basket holds up to ${maxLegs} different legs.` };
  return { legs: [...legs, { ...leg, id: uid() } as BasketItem] };
}

export const useFnoBasket = create<BasketState>((set, get) => ({
  legs: [],
  setLegs: legs => set({ legs }),
  addLeg: (leg, maxLegs = QUICK_LEGS) => {
    const result = addToLegs(get().legs, leg, maxLegs);
    if ('reason' in result) return { ok: false, reason: result.reason };
    set({ legs: result.legs });
    return { ok: true };
  },
}));

/** One lot at the market price, from a B or S button. */
export function addQuickLeg(leg: Pick<BasketLeg, 'symbol' | 'expiry' | 'kind' | 'optionType' | 'strike' | 'side' | 'snapPrice'>, maxLegs?: number) {
  return useFnoBasket.getState().addLeg({ ...leg, lots: 1, orderType: 'market', validity: 'DAY' }, maxLegs);
}

/** The other side of a leg. When that side is in the basket already, the two would only cancel out. */
export function flipLeg(legs: BasketItem[], id: string): BasketItem[] | null {
  const leg = legs.find(l => l.id === id);
  if (!leg) return null;
  const flipped = { ...leg, side: leg.side === 'buy' ? 'sell' : 'buy' } as BasketItem;
  return findLeg(legs, flipped) ? null : legs.map(l => (l.id === id ? flipped : l));
}

/** True once the contract has stopped trading for good. Such a leg can only be removed. */
export function legExpired(l: BasketItem, now = Date.now()): boolean {
  if (isStockLeg(l)) return false;
  const today = istDate(now);
  return l.expiry < today || (l.expiry === today && sessionCloseMs(findInstrument(l.symbol), today, today) <= now);
}

export const legPrice = (l: BasketItem) => (!isStockLeg(l) && l.orderType === 'limit' ? l.limitPrice ?? 0 : l.snapPrice);
export const legUnits = (l: BasketLeg): number | null => {
  const inst = findInstrument(l.symbol);
  return inst ? l.lots * instrumentForExpiry(inst, l.expiry).lotSize : null;
};
/** Bought options cost their premium; everything else blocks margin. */
export const needsMargin = (l: BasketLeg) => l.kind === 'future' || l.side === 'sell';

/** Lots of a leg that open or add to a position; the rest closes what is held on the other side. */
export function openingLots(l: BasketLeg, account: FnoAccount | null | undefined): number {
  const inst = findInstrument(l.symbol);
  if (!account || !inst) return l.lots;
  return l.lots - Math.min(l.lots, closableLots(account, { instrument: l.symbol, expiry: l.expiry, lotSize: instrumentForExpiry(inst, l.expiry).lotSize }, l));
}

/** Cash the whole basket needs. Legs are placed one by one, so they are added up with no spread
 *  benefit, and lots that only close a holding need nothing. Null when a leg cannot be estimated:
 *  never shown as zero. */
export function basketRequired(legs: BasketItem[], margins: Map<string, number>, marketOf: (symbol: string) => MarketInputs | null, account?: FnoAccount | null): number | null {
  let sum = 0;
  for (const l of legs) {
    if (isStockLeg(l)) {
      // Shares are paid in full; selling needs none, because only held shares can be sold.
      if (!(l.snapPrice > 0)) return null;
      if (l.side === 'buy') sum += l.snapPrice * l.quantity;
      continue;
    }
    const units = legUnits(l);
    const price = legPrice(l);
    if (units === null || !(price > 0)) return null;
    const opening = openingLots(l, account);
    if (!opening) continue;
    const share = opening / l.lots;
    if (!needsMargin(l)) { sum += price * units * share; continue; }
    const quoted = (margins.get(l.id) ?? 0) * share;
    if (quoted > 0) { sum += quoted; continue; }
    const market = marketOf(l.symbol);
    if (!market) return null;
    sum += requiredMargin([{ ...l, lots: opening, entryPrice: price }], units / l.lots, l.expiry, market);
  }
  return sum;
}
