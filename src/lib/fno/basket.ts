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

export type BasketOrderType = 'market' | 'limit';
export type BasketValidity = 'DAY' | 'IOC' | 'EXPIRY';

export interface BasketLeg extends LegSpec {
  /** Local id so React keys stay stable across edits. */
  id: string;
  symbol: string;
  expiry: string;
  orderType: BasketOrderType;
  /** Required when orderType === 'limit'. */
  limitPrice?: number;
  /** DAY orders expire at session close; EXPIRY = till expiry; IOC = cancel if not filled now. */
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
    if (legs.length >= maxLegs) return { ok: false, reason: `Free baskets are limited to ${maxLegs} legs.` };
    // Dedupe: same symbol/expiry/kind/strike/side/orderType → bump lots on existing.
    const sig = (l: BasketLeg | Omit<BasketLeg, 'id'>) =>
      [l.symbol, l.expiry, l.kind, l.optionType ?? '', l.strike ?? '', l.side, l.orderType].join('|');
    const key = sig(leg);
    const existing = legs.find((l) => sig(l) === key);
    if (existing) {
      set({ legs: legs.map((l) => (l.id === existing.id ? { ...l, lots: Math.min(50, l.lots + leg.lots) } : l)) });
      return { ok: true };
    }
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
    validity: 'EXPIRY',
  });
}
