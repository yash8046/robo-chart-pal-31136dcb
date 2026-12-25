// Quick Basket store (ZeroStake-style).
//
// Instead of opening an order ticket per leg, chain B/S buttons stage a leg
// in this basket. The user opens the basket sheet, tweaks lots / validity /
// order type per leg, and swipes to execute — the sheet submits one leg at a
// time through the existing `fno-paper` open path.
//
// Device-local only (no server sync). Baskets don't survive a reload —
// matches ZS which rebuilds them each session.

import { create } from 'zustand';
import type { LegSpec, Side } from '../../../supabase/functions/_shared/options/strategy';
import type { MarketInputs } from '../../../supabase/functions/_shared/options/chain';
import { findInstrument, instrumentForExpiry } from '../../../supabase/functions/_shared/options/instruments';
import { closableLots, requiredMargin, type FnoAccount } from '../../../supabase/functions/_shared/options/ledger';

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

interface BasketState {
  legs: BasketLeg[];
  /** Max free-tier basket size. Matches ZS's free limit of 3. */
  maxLegs: number;
  addLeg: (leg: Omit<BasketLeg, 'id'>) => { ok: boolean; reason?: string };
  removeLeg: (id: string) => void;
  clear: () => void;
  setLotsAll: (lots: number) => void;
  updateLeg: (id: string, patch: Partial<BasketLeg>) => void;
}

const uid = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : Math.random().toString(36).slice(2));

export const useFnoBasket = create<BasketState>((set, get) => ({
  legs: [],
  maxLegs: 3,
  addLeg: (leg) => {
    const { legs, maxLegs } = get();
    // Dedupe: same symbol/expiry/kind/strike/side/orderType → bump lots on existing.
    const sig = (l: BasketLeg | Omit<BasketLeg, 'id'>) =>
      [l.symbol, l.expiry, l.kind, l.optionType ?? '', l.strike ?? '', l.side, l.orderType].join('|');
    const key = sig(leg);
    const existing = legs.find((l) => sig(l) === key);
    if (existing) {
      set({ legs: legs.map((l) => (l.id === existing.id ? { ...l, lots: Math.min(50, l.lots + leg.lots) } : l)) });
      return { ok: true };
    }
    // Checked after the merge above: adding a lot to a leg already here needs no free slot.
    if (legs.length >= maxLegs) return { ok: false, reason: `A basket holds up to ${maxLegs} different legs.` };
    set({ legs: [...legs, { ...leg, id: uid() }] });
    return { ok: true };
  },
  removeLeg: (id) => set((s) => ({ legs: s.legs.filter((l) => l.id !== id) })),
  clear: () => set({ legs: [] }),
  setLotsAll: (lots) => set((s) => ({ legs: s.legs.map((l) => ({ ...l, lots: Math.max(1, Math.min(50, lots)) })) })),
  updateLeg: (id, patch) => set((s) => ({ legs: s.legs.map((l) => (l.id === id ? { ...l, ...patch } : l)) })),
}));

/** One-tap add for chain B/S: picks the ATM lot count = 1 and market order. */
export function addQuickLeg(args: {
  symbol: string;
  expiry: string;
  kind: 'option' | 'future';
  optionType?: 'CE' | 'PE';
  strike?: number;
  side: Side;
  snapPrice: number;
}) {
  return useFnoBasket.getState().addLeg({
    ...args,
    lots: 1,
    orderType: 'market',
    validity: 'DAY',
  });
}

export const legPrice = (l: BasketLeg) => (l.orderType === 'limit' ? l.limitPrice ?? 0 : l.snapPrice);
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
export function basketRequired(legs: BasketLeg[], margins: Map<string, number>, marketOf: (symbol: string) => MarketInputs | null, account?: FnoAccount | null): number | null {
  let sum = 0;
  for (const l of legs) {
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
