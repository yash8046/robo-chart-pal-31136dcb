// An exchange account has one net side per contract. These tests hold every order path to that:
// market orders, waiting limits, exits, strategies and accounts from before orders were matched.
import { describe, expect, it } from 'vitest';
import { findInstrument } from '../../supabase/functions/_shared/options/instruments';
import type { MarketInputs } from '../../supabase/functions/_shared/options/chain';
import {
  availableCash, closableLots, closeFnoLots, closeFnoPosition, createFnoAccount, executeFnoOrder, legCharges, matchOpenPairs,
  openFnoPosition, openingLegs, positionMtm, priceLeg, unmatchedPairs, validateLegs, type FnoAccount, type FnoLeg,
} from '../../supabase/functions/_shared/options/ledger';
import { afterPositionsClosed, cancelOrder, placeBracketOrder, placeLimitOrder, runOrderBook } from '../../supabase/functions/_shared/options/orders';
import type { LegSpec, Side } from '../../supabase/functions/_shared/options/strategy';

const NIFTY = findInstrument('NIFTY')!;
const LOT = NIFTY.lotSize;
const expiry = '2026-11-17';
const start = Date.parse('2026-11-03T10:00:00+05:30');
const mkt = (spot = 24000, nowMs = start): MarketInputs => ({ spot, prevClose: null, iv: 0.14, nowMs });
const ctx = (spot = 24000, nowMs = start) => ({ nowMs, market: () => mkt(spot, nowMs), marginPct: 0.12 });
const ref = { instrument: 'NIFTY', expiry, lotSize: LOT };

const call = (side: Side, lots: number, strike = 24000): LegSpec => ({ kind: 'option', optionType: 'CE', strike, side, lots });
const future = (side: Side, lots: number): LegSpec => ({ kind: 'future', side, lots });
const at = (leg: LegSpec, entryPrice: number): FnoLeg => ({ ...leg, id: crypto.randomUUID(), entryPrice });
const trade = (account: FnoAccount, legs: FnoLeg | FnoLeg[], minute = 0, strategyName?: string) => executeFnoOrder(account, {
  id: crypto.randomUUID(), inst: NIFTY, expiry, legs: Array.isArray(legs) ? legs : [legs], market: mkt(24000, start + minute * 60_000), marginPct: 0.12, strategyName,
});
const fresh = (cash = 10_000_000) => createFnoAccount(cash);
const fee = (leg: LegSpec, price: number) => legCharges(leg.kind, leg.side, price, leg.lots * LOT);
const only = (a: FnoAccount) => { expect(a.positions).toHaveLength(1); return a.positions[0]; };

describe('buy and sell orders match', () => {
  it('1. buy 10, sell 10: closed, margin free, profit booked', () => {
    const bought = trade(fresh(), at(call('buy', 10), 100));
    const sold = trade(bought.account, at(call('sell', 10), 120), 1);
    expect(sold.account.positions).toHaveLength(0);
    expect(sold.account.blocked).toBe(0);
    expect(sold).toMatchObject({ closedLots: 10, openedLots: 0, positionId: null });
    const net = 20 * 10 * LOT - fee(call('buy', 10), 100) - fee(call('sell', 10), 120);
    expect(sold.realized).toBeCloseTo(net, 1);
    expect(sold.account.cash - 10_000_000).toBeCloseTo(net, 1);
  });

  it('2. buy 10, sell 5: five stay open at the same average', () => {
    const bought = trade(fresh(), at(call('buy', 10), 100));
    const sold = trade(bought.account, at(call('sell', 5), 120), 1);
    const rest = only(sold.account);
    expect(rest.legs[0]).toMatchObject({ side: 'buy', lots: 5, entryPrice: 100 });
    expect(rest.id).toBe(bought.positionId);
    expect(sold.account.history[0].legs[0].lots).toBe(5);
    expect(sold.account.history[0].id).not.toBe(rest.id); // stored once per id, the last part keeps it
    expect(rest.entryCharges + sold.account.history[0].entryCharges).toBeCloseTo(fee(call('buy', 10), 100), 2);
  });

  it('3. buy 10, buy 10: one position of 20 at the average price', () => {
    const first = trade(fresh(), at(call('buy', 10), 100));
    const second = trade(first.account, at(call('buy', 10), 130), 1);
    const p = only(second.account);
    expect(p.legs[0]).toMatchObject({ lots: 20, entryPrice: 115 });
    expect(positionMtm(p, [115])).toBe(0);
    expect(positionMtm(p, [120])).toBe(5 * 20 * LOT);
    expect(second.realized).toBeNull();
  });

  it('4. buy 10, sell 15: closes ten and leaves a short of five', () => {
    const bought = trade(fresh(), at(future('buy', 10), 24000));
    const sold = trade(bought.account, at(future('sell', 15), 24100), 1);
    expect(sold).toMatchObject({ closedLots: 10, openedLots: 5 });
    expect(only(sold.account).legs[0]).toMatchObject({ side: 'sell', lots: 5, entryPrice: 24100 });
    // One order pays one set of charges, shared by its two parts.
    const charges = sold.account.history[0].exitCharges + only(sold.account).entryCharges;
    expect(charges).toBeCloseTo(fee(future('sell', 15), 24100), 1);
  });

  it('5. sell 10, buy 10: the short is closed and its margin released', () => {
    const sold = trade(fresh(), at(call('sell', 10), 150));
    expect(sold.account.blocked).toBeGreaterThan(0);
    const back = trade(sold.account, at(call('buy', 10), 90), 1);
    expect(back.account.positions).toHaveLength(0);
    expect(back.account.blocked).toBe(0);
    expect(back.realized).toBeCloseTo(60 * 10 * LOT - fee(call('sell', 10), 150) - fee(call('buy', 10), 90), 1);
  });

  it('6 and 7. many partial trades at different prices add up to the cash that moved', () => {
    let a = fresh();
    const steps: [Side, number, number][] = [['buy', 3, 100], ['buy', 2, 110], ['sell', 1, 125], ['sell', 6, 90], ['buy', 1, 80], ['sell', 2, 95], ['buy', 3, 70]];
    steps.forEach(([side, lots, price], i) => { a = trade(a, at(call(side, lots), price), i).account; });
    expect(a.positions).toHaveLength(0);
    expect(a.blocked).toBe(0);
    expect(a.history.reduce((s, h) => s + h.realized, 0)).toBeCloseTo(a.cash - 10_000_000, 0);
    expect(new Set(a.history.map(h => h.id)).size).toBe(a.history.length);
  });

  it('8. a repeated sell closes once and then needs its own margin', () => {
    const poor = trade(fresh(60_000), at(call('buy', 1), 100)).account;
    const sold = trade(poor, at(call('sell', 1), 100), 1).account;
    expect(sold.positions).toHaveLength(0);
    expect(() => trade(sold, at(call('sell', 1), 100), 2)).toThrow(/Not enough virtual funds/);
  });

  it('9 and 10. the account reads the same after it was stored and loaded', () => {
    const a = trade(trade(fresh(), at(call('buy', 4), 100)).account, at(call('sell', 1), 110), 1).account;
    const loaded = JSON.parse(JSON.stringify(a)) as FnoAccount;
    expect(loaded).toEqual(a);
    expect(only(trade(loaded, at(call('sell', 1), 110), 2).account).legs[0].lots).toBe(2);
  });
});

describe('what does not match', () => {
  it('keeps other strikes, types, expiries and instruments apart', () => {
    let a = trade(fresh(), at(call('buy', 1), 100)).account;
    a = trade(a, at(call('sell', 1, 24100), 80), 1).account;
    a = trade(a, at({ kind: 'option', optionType: 'PE', strike: 24000, side: 'sell', lots: 1 }, 90), 2).account;
    a = trade(a, at(future('sell', 1), 24000), 3).account;
    a = executeFnoOrder(a, { id: crypto.randomUUID(), inst: NIFTY, expiry: '2026-11-10', legs: [at(call('sell', 1), 60)], market: mkt(), marginPct: 0.12 }).account;
    expect(a.positions).toHaveLength(5);
  });
  it('refuses an order that buys and sells one contract', () => {
    expect(() => validateLegs([call('buy', 1), call('sell', 1)], NIFTY)).toThrow(/same contract/);
    expect(() => validateLegs([call('buy', 1), call('sell', 1, 24100)], NIFTY)).not.toThrow();
  });
});

describe('strategies', () => {
  const spread = () => trade(fresh(), [at(call('buy', 2), 150), at(call('sell', 2, 24200), 80)], 0, 'Bull Call Spread');

  it('stay one position, and a second entry stays its own', () => {
    const again = trade(spread().account, [at(call('buy', 2), 150), at(call('sell', 2, 24200), 80)], 1, 'Bull Call Spread');
    expect(again.account.positions).toHaveLength(2);
    expect(again.account.positions.every(p => p.strategyName === 'Bull Call Spread' && p.legs.length === 2)).toBe(true);
  });

  it('an opposite order closes the leg, and margin follows what is left', () => {
    const before = spread().account;
    const cover = trade(before, at(call('buy', 2, 24200), 60), 1);
    const left = only(cover.account);
    expect(left.legs).toHaveLength(1);
    expect(left.strategyName).toBeUndefined();
    expect(left.margin).toBe(0); // only a paid-for bought call is left
    const uncovered = trade(before, at(call('sell', 2), 150), 1);
    expect(only(uncovered.account).margin).toBeGreaterThan(only(before).margin); // a naked short needs more
  });

  it('does not let a closing order uncover a short the account cannot carry', () => {
    const small = trade(fresh(80_000), [at(call('buy', 1), 150), at(call('sell', 1, 24200), 80)], 0, 'Bull Call Spread').account;
    expect(() => trade(small, at(call('sell', 1), 150), 1)).toThrow(/without cover/);
  });

  it('a new strategy closes what it offsets first', () => {
    const short = trade(fresh(), at(call('sell', 1), 150)).account;
    const mixed = trade(short, [at(call('buy', 1), 140), at(call('sell', 1, 24200), 80)], 1, 'Bull Call Spread');
    expect(mixed).toMatchObject({ closedLots: 1, openedLots: 1 });
    expect(only(mixed.account).legs).toMatchObject([{ side: 'sell', strike: 24200 }]);
    expect(only(mixed.account).strategyName).toBeUndefined();
  });
});

describe('waiting orders', () => {
  const premium = priceLeg(call('sell', 1), NIFTY, expiry, mkt());
  const held = (lots: number) => trade(fresh(), at(call('buy', lots), premium)).account;
  const limit = (a: FnoAccount, orders: Parameters<typeof runOrderBook>[1], leg: LegSpec, price: number) =>
    placeLimitOrder(a, orders, { id: crypto.randomUUID(), inst: NIFTY, expiry, leg, limitPrice: price, timeInForce: 'DAY', market: mkt() }, ctx());

  it('a limit that closes locks charges only, not margin', () => {
    const r = limit(held(2), [], call('sell', 2), premium * 1.3);
    expect(r.orders[0].metadata).toMatchObject({ closingLots: 2, exitOnly: true });
    expect(r.orders[0].locked_amount).toBeLessThan(200);
    // A second one cannot use the same lots again: it is a new short and needs margin.
    const second = limit(r.account, r.orders, call('sell', 2), premium * 1.4);
    expect(second.orders[1].metadata).toMatchObject({ closingLots: 0, exitOnly: false });
    expect(second.orders[1].locked_amount).toBeGreaterThan(100_000);
  });

  it('fills against the holding and books the trade', () => {
    const r = limit(held(3), [], call('sell', 2), premium * 0.99);
    expect(r.orders[0]).toMatchObject({ status: 'filled', lots: 2 });
    expect(only(r.account).legs[0].lots).toBe(1);
    expect(r.trades).toHaveLength(1);
    expect(r.events[0]).toMatchObject({ type: 'filled', closedLots: 2, openedLots: 0 });
    expect(r.events[0].realized).toBeDefined();
  });

  it('an exit limit never opens a short after the holding is gone', () => {
    const waiting = limit(held(1), [], call('sell', 1), premium * 1.2);
    const gone = closeFnoPosition(waiting.account, only(waiting.account).id, [premium], 'square_off', start);
    const after = afterPositionsClosed(gone, waiting.orders, [gone.history[0]], start);
    expect(after.orders[0]).toMatchObject({ status: 'cancelled', cancel_reason: 'position_closed' });
    expect(after.account).toMatchObject({ blocked: 0, positions: [] });
    // Even when only the fill run notices it.
    const later = runOrderBook(gone, waiting.orders, ctx(24600, start + 60_000));
    expect(later.account.positions).toHaveLength(0);
    expect(later.orders[0].status).toBe('cancelled');
  });

  it('an exit limit closes only what is still held', () => {
    const waiting = limit(held(3), [], call('sell', 3), premium * 1.05);
    const less = closeFnoLots(waiting.account, only(waiting.account).id, 2, premium, start);
    const done = runOrderBook(less, waiting.orders, ctx(24400, start + 60_000));
    expect(done.account.positions).toHaveLength(0);
    expect(done.orders[0]).toMatchObject({ status: 'filled', lots: 1 });
    expect(done.account.blocked).toBe(0);
  });

  it('cancelling gives the lock back in full', () => {
    const base = held(2);
    const r = limit(base, [], call('sell', 2), premium * 1.3);
    expect(cancelOrder(r.account, r.orders, r.orders[0].id, start).account.blocked).toBe(base.blocked);
  });

  it('bracket: stays its own position, shrinks with a sale, and its exit closes the rest', () => {
    const plain = held(1);
    const b = placeBracketOrder(plain, [], { entryOrderId: crypto.randomUUID(), positionId: crypto.randomUUID(), inst: NIFTY, expiry, leg: call('buy', 2), stopLoss: premium * 0.5, target: premium * 1.5, market: mkt() }, ctx());
    expect(b.account.positions).toHaveLength(2);
    // The plain lot goes first, then one lot of the bracket.
    const sold = trade(b.account, at(call('sell', 2), premium), 1);
    expect(only(sold.account)).toMatchObject({ strategyName: 'Bracket', legs: [{ lots: 1 }] });
    const target = runOrderBook(sold.account, b.orders, ctx(24900, start + 120_000));
    expect(target.account.positions).toHaveLength(0);
    expect(target.orders.find(o => o.order_category === 'target')).toMatchObject({ status: 'filled', lots: 1 });
    expect(target.orders.find(o => o.order_category === 'stop_loss')?.status).toBe('cancelled');
    expect(target.account.blocked).toBe(0);
  });

  it('refuses a bracket against a holding', () => {
    expect(() => placeBracketOrder(held(1), [], { entryOrderId: crypto.randomUUID(), positionId: crypto.randomUUID(), inst: NIFTY, expiry, leg: call('sell', 1), stopLoss: premium * 1.5, target: premium * 0.5, market: mkt() }, ctx())).toThrow(/other side of this contract/);
  });
});

describe('partial square-off', () => {
  it('closes the chosen lots at the given price', () => {
    const a = trade(fresh(), at(future('sell', 4), 24000)).account;
    const p = only(a);
    const next = closeFnoLots(a, p.id, 1, 23900, start);
    expect(only(next)).toMatchObject({ legs: [{ lots: 3, entryPrice: 24000 }] });
    expect(only(next).margin).toBeCloseTo(p.margin * 3 / 4, 1);
    expect(next.history[0].realized).toBeCloseTo(100 * LOT - p.entryCharges / 4 - fee(future('buy', 1), 23900), 1);
    expect(() => closeFnoLots(a, p.id, 5, 23900, start)).toThrow(/1–4 lots/);
  });
});

describe('accounts from before orders were matched', () => {
  const open = (a: FnoAccount, leg: FnoLeg, minute: number) => openFnoPosition(a, { id: crypto.randomUUID(), inst: NIFTY, expiry, legs: [leg], market: mkt(24000, start + minute * 60_000), marginPct: 0.12 });

  it.each([
    ['option, bought first', at(call('buy', 2), 100), at(call('sell', 2), 130), 30],
    ['option, sold first', at(call('sell', 2), 130), at(call('buy', 2), 100), 30],
    ['future, bought first', at(future('buy', 2), 24000), at(future('sell', 2), 23900), -100],
    ['future, sold first', at(future('sell', 2), 23900), at(future('buy', 2), 24000), -100],
  ])('matches a pair without a market price: %s', (_name, first, second, points) => {
    const both = open(open(fresh(), first, 0), second, 1);
    expect(unmatchedPairs(both)).toHaveLength(1);
    const { account, closed } = matchOpenPairs(both, start);
    expect(account).toMatchObject({ positions: [], blocked: 0 });
    expect(closed).toHaveLength(1);
    expect(closed[0].realized).toBeCloseTo(points * 2 * LOT - fee(first, first.entryPrice) - fee(second, second.entryPrice), 1);
    expect(account.cash - 10_000_000).toBeCloseTo(closed[0].realized, 1);
  });

  it('leaves the larger side open', () => {
    const both = open(open(fresh(), at(call('buy', 5), 100), 0), at(call('sell', 2), 130), 1);
    const { account } = matchOpenPairs(both, start);
    expect(only(account).legs[0]).toMatchObject({ side: 'buy', lots: 3, entryPrice: 100 });
    expect(account.blocked).toBe(0);
  });
});

describe('any order of trades', () => {
  // Small deterministic generator, so a failure can be repeated.
  const random = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };

  it('never holds both sides, blocks exactly the margin of what is open, and loses no money', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const next = random(seed);
      let a = fresh(50_000_000), cash = 50_000_000;
      const net = new Map<string, number>();
      for (let i = 0; i < 40; i++) {
        const side: Side = next() < 0.5 ? 'buy' : 'sell', lots = 1 + Math.floor(next() * 6);
        const strike = 24000 + 100 * Math.floor(next() * 3);
        const isFuture = next() < 0.3;
        const leg = isFuture ? future(side, lots) : call(side, lots, strike);
        const price = isFuture ? 23500 + Math.round(next() * 1000) : 50 + Math.round(next() * 200);
        const key = isFuture ? 'F' : String(strike), sign = side === 'buy' ? 1 : -1;
        expect(openingLegs(a, ref, [leg]).reduce((s, l) => s + l.lots, 0)).toBe(lots - Math.min(lots, closableLots(a, ref, leg)));
        a = trade(a, at(leg, price), i).account;
        net.set(key, (net.get(key) ?? 0) + sign * lots);
        cash -= fee(leg, price) + (isFuture ? 0 : sign * price * lots * LOT);

        const sides = new Map<string, number>();
        for (const p of a.positions) { const l = p.legs[0]; const k = l.kind === 'future' ? 'F' : String(l.strike); expect(sides.has(k)).toBe(false); sides.set(k, (l.side === 'buy' ? 1 : -1) * l.lots); expect(l.lots).toBeGreaterThan(0); }
        for (const [k, lotsHeld] of net) expect(sides.get(k) ?? 0).toBe(lotsHeld);
        expect(a.blocked).toBeCloseTo(a.positions.reduce((s, p) => s + p.margin, 0), 0);
      }
      const futuresProfit = a.history.filter(h => h.legs[0].kind === 'future').reduce((s, h) => s + h.realized + h.entryCharges + h.exitCharges, 0);
      expect(a.cash).toBeCloseTo(cash + futuresProfit, -1);
      expect(availableCash(a)).toBeGreaterThan(0);
    }
  });
});
