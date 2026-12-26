import { beforeEach, describe, expect, it } from 'vitest';
import { addToLegs, basketRequired, flipLeg, legExpired, type BasketItem, type BasketLeg, type StockLeg } from '@/lib/fno/basket';
import { basketLegLimit, maySaveBaskets } from '@/lib/fno/basketPolicy';
import { createBasket, deleteBasket, readBaskets, SAVED_BASKETS_KEY, updateBasket } from '@/lib/fno/savedBaskets';

const option = (patch: Partial<BasketLeg> = {}): BasketLeg => ({ id: 'o', symbol: 'NIFTY', expiry: '2026-12-29', kind: 'option', optionType: 'CE', strike: 25300, side: 'buy', lots: 1, orderType: 'market', validity: 'DAY', snapPrice: 100, ...patch });
const share = (patch: Partial<StockLeg> = {}): StockLeg => ({ id: 's', kind: 'stock', symbol: 'SBIN', yahooSymbol: 'SBIN.NS', name: 'State Bank of India', side: 'buy', quantity: 10, snapPrice: 800, ...patch });
beforeEach(() => localStorage.clear());

describe('basket legs', () => {
  it('mixes shares and contracts and adds up what both need', () => {
    expect(basketRequired([option(), share()], new Map(), () => null)).toBe(100 * 65 + 8000);
    // Selling held shares needs no money, and a missing price is never counted as zero.
    expect(basketRequired([share({ side: 'sell' })], new Map(), () => null)).toBe(0);
    expect(basketRequired([option(), share({ snapPrice: 0 })], new Map(), () => null)).toBeNull();
  });
  it('the same contract on the same side grows, another one needs a free place', () => {
    const legs: BasketItem[] = [option(), share()];
    expect(addToLegs(legs, option({ lots: 2 }), 2)).toMatchObject({ legs: [{ lots: 3 }, { quantity: 10 }] });
    expect(addToLegs(legs, share({ quantity: 5 }), 2)).toMatchObject({ legs: [{ lots: 1 }, { quantity: 15 }] });
    expect(addToLegs(legs, option({ side: 'sell' }), 2)).toHaveProperty('reason');
    expect(addToLegs(legs, option({ side: 'sell' }), 3)).toMatchObject({ legs: [{}, {}, { side: 'sell' }] });
  });
  it('flips a side, but never onto a leg that is there already', () => {
    expect(flipLeg([option()], 'o')).toMatchObject([{ side: 'sell' }]);
    expect(flipLeg([option(), option({ id: 'p', side: 'sell' })], 'o')).toBeNull();
  });
  it('knows expired contracts to the minute; shares never expire', () => {
    expect(legExpired(option(), Date.parse('2026-12-29T15:29:00+05:30'))).toBe(false);
    expect(legExpired(option(), Date.parse('2026-12-29T15:30:00+05:30'))).toBe(true);
    expect(legExpired(option(), Date.parse('2026-12-30T09:00:00+05:30'))).toBe(true);
    expect(legExpired(share(), Date.parse('2030-01-01T00:00:00Z'))).toBe(false);
  });
});

describe('saved baskets', () => {
  it('are for Pro and Elite, with 10 legs; the free quick basket has 3', () => {
    expect((['starter', 'starter_plus', 'trader', 'pro'] as const).map(p => [maySaveBaskets(p), basketLegLimit(p)])).toEqual([[false, 3], [false, 3], [true, 10], [true, 10]]);
  });
  it('are created, changed and deleted, and broken data is left out', () => {
    const id = createBasket('Straddle', [option()]);
    updateBasket(id, { name: 'Expiry straddle', legs: [option(), option({ id: 'p', optionType: 'PE' })] });
    expect(readBaskets()).toMatchObject([{ id, name: 'Expiry straddle', legs: [{ id: 'o' }, { id: 'p' }] }]);
    deleteBasket(id);
    expect(readBaskets()).toEqual([]);
    localStorage.setItem(SAVED_BASKETS_KEY, JSON.stringify({ baskets: [{ id: 'x', name: 'X', legs: [null, { id: 1 }] }, 'nonsense'] }));
    expect(readBaskets()).toEqual([{ id: 'x', name: 'X', legs: [] }]);
  });
});
