import { describe, expect, it } from 'vitest';
import { calculateAvailableCash, freeCash } from '@/lib/portfolioMath';
import { heldPosition, keepNewerPrice, positionPnl, positionTotals, positionValue, shortCover, unitPnl, withoutReservedShares } from '@/lib/positionValue';
import { calculateTradingProfit } from '@/lib/tradingProfit';

const long = { symbol: 'TCS', side: 'long', entryPrice: 100, currentPrice: 110, quantity: 10 };
const short = { symbol: 'TCS', side: 'short', entryPrice: 100, currentPrice: 90, quantity: 10, collateral: 250 };

describe('value of a position', () => {
  it('a long gains when the price rises, a short when it falls', () => {
    expect([unitPnl(long), positionPnl(long), positionValue(long)]).toEqual([10, 100, 1_100]);
    expect([unitPnl(short), positionPnl(short), positionValue(short)]).toEqual([10, 100, 1_100]);
    expect(positionPnl({ ...short, currentPrice: 130 })).toBe(-300);
  });
  it('adds both up, and value minus invested is always the profit', () => {
    expect(positionTotals([long, short, { ...short, currentPrice: 130 }])).toEqual({ invested: 3_000, pnl: -100, value: 2_900 });
    expect(positionTotals([])).toEqual({ invested: 0, pnl: 0, value: 0 });
  });
  it('a position without a side is a long (crypto)', () => {
    expect(positionPnl({ entryPrice: 5, currentPrice: 7, quantity: 2 })).toBe(4);
  });
  it('finds the shares that can be sold, never the short', () => {
    expect(heldPosition([short, long], 'TCS')).toBe(long);
    expect(heldPosition([short], 'TCS')).toBeUndefined();
  });
  it('a buy closes the short first and frees its margin in proportion', () => {
    expect(shortCover([long, short], 'TCS', 4, 90)).toEqual({ qty: 4, pnl: 40, margin: 100 });
    expect(shortCover([long, short], 'TCS', 25, 120)).toEqual({ qty: 10, pnl: -200, margin: 250 });
    expect(shortCover([long], 'TCS', 25, 120)).toEqual({ qty: 0, pnl: 0, margin: 0 });
    expect(shortCover([short], 'INFY', 25, 120)).toEqual({ qty: 0, pnl: 0, margin: 0 });
  });
});

describe('shares held by waiting sell orders', () => {
  const order = { symbol: 'TCS', side: 'sell', status: 'pending', quantity: 12 };
  it('are taken off once, also when the shares were bought in two steps', () => {
    const rows = withoutReservedShares([long, { ...long, quantity: 5 }], [order, { ...order, status: 'filled' }, { ...order, side: 'buy' }]);
    expect(rows.map((r) => [r.displayQuantity, r.reservedQuantity])).toEqual([[3, 2]]);
  });
  it('are never taken off a short', () => {
    expect(withoutReservedShares([short], [order]).map((r) => r.displayQuantity)).toEqual([10]);
  });
});

describe('price of a position when the account is loaded again', () => {
  const stored: { id: string; currentPrice: number; priceAt?: number } = { id: 'a', currentPrice: 1_000 };
  const at = '2026-12-24T06:00:00.000Z';
  it('keeps a newer price that is already on screen', () => {
    expect(keepNewerPrice(stored, at, [{ id: 'a', currentPrice: 1_091, priceAt: Date.parse(at) + 1 }]).currentPrice).toBe(1_091);
  });
  it('takes the stored price after a trade, for another position and when nothing was read yet', () => {
    expect(keepNewerPrice(stored, at, [{ id: 'a', currentPrice: 1_091, priceAt: Date.parse(at) - 1 }])).toBe(stored);
    expect(keepNewerPrice(stored, at, [{ id: 'b', currentPrice: 5, priceAt: Date.parse(at) + 1 }])).toBe(stored);
    expect(keepNewerPrice(stored, at, [{ id: 'a', currentPrice: 5 }])).toBe(stored);
  });
});

describe('cash that can be spent', () => {
  it('leaves out reserved cash and never goes below zero', () => {
    expect(freeCash(1_000, 300)).toBe(700);
    expect(freeCash(1_000, 1_200)).toBe(0);
    expect(calculateAvailableCash(10_000, 1_000, [], 0, 300)).toBe(700);
  });
  it('a negative balance means nothing is available, not "unknown"', () => {
    expect(calculateAvailableCash(10_000, -500, [{ side: 'buy', total: 100 }], 100, 0)).toBe(0);
  });
  it('works it out from the trades only when no balance is known', () => {
    expect(calculateAvailableCash(10_000, NaN, [{ side: 'buy', total: 100 }], 100, 0)).toBe(9_900);
  });
});

describe('profit for achievements', () => {
  it('counts a closed short (a buy with a profit) and an open short', () => {
    const trades = [{ side: 'sell', price: 100, quantity: 10, pnl: null }, { side: 'buy', price: 90, quantity: 10, pnl: 100 }, { side: 'sell', price: 50, quantity: 1, pnl: -20 }];
    expect(calculateTradingProfit(trades, [short])).toEqual({ realizedProfit: 80, unrealizedProfit: 100, totalProfit: 180 });
  });
  it('still rebuilds the profit of old trades that carry none', () => {
    const trades = [{ side: 'buy', price: 10, quantity: 4, timestamp: 1 }, { side: 'sell', price: 15, quantity: 3, timestamp: 2 }];
    expect(calculateTradingProfit(trades, []).realizedProfit).toBe(15);
  });
});
