import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/integrations/supabase/client', () => ({ supabase: { from: vi.fn(), functions: { invoke: vi.fn() } } }));

import { currentTicker, knownCoinPrice, knownStock, rupeesPerUnit } from '@/lib/knownAsset';
import { getCachedUsdToInrRate } from '@/lib/exchangeRate';
import { setLastQuote } from '@/lib/lastPriceCache';
import { useLiveMarketStore } from '@/stores/liveMarketStore';
import { useTradingStore } from '@/stores/tradingStore';

const quote = (price: number, changePct = 1, ts = Date.now()) => ({ price, changePct, ts });

beforeEach(() => {
  localStorage.clear();
  useLiveMarketStore.setState({ stockPrices: {}, cryptoPrices: {} });
  useTradingStore.setState({ watchlist: [], positions: [] });
});

describe('what a detail page knows before the server answers', () => {
  it('shows a dash instead of a number when there is no price', () => {
    expect(knownStock('TCS', 'IN').price).toBeNull();
    expect(knownStock('TCS', 'IN').changePct).toBeNull();
    expect(knownCoinPrice('BTCUSDT')).toBeNull();
  });

  it('takes the price of the list the user came from', () => {
    useLiveMarketStore.setState({ stockPrices: { TCS: quote(2474.9, -0.4) } });
    expect(knownStock('TCS', 'IN')).toMatchObject({ price: 2474.9, changePct: -0.4, yahooSymbol: 'TCS.NS', exchange: 'NSE' });
  });

  it('turns a US price into account rupees, live or from a card', () => {
    useLiveMarketStore.setState({ stockPrices: { AAPL: quote(100) } });
    expect(knownStock('AAPL', 'IN')).toMatchObject({ price: 100 * getCachedUsdToInrRate(), yahooSymbol: 'AAPL', name: 'Apple', sure: true });
    useLiveMarketStore.setState({ stockPrices: {} });
    setLastQuote('stock:AAPL', { price: 100, change: 1, currency: 'USD' });
    expect(knownStock('AAPL', 'IN').price).toBe(100 * getCachedUsdToInrRate());
  });

  it('leaves out a US price whose currency is not known, because it could be wrong by a factor of 85', () => {
    setLastQuote('stock:AAPL', { price: 100, change: 1 });
    expect(knownStock('AAPL', 'IN').price).toBeNull();
    setLastQuote('stock:TCS', { price: 2400, change: 1 });
    expect(knownStock('TCS', 'IN').price).toBe(2400);
  });

  it('forgets old prices', () => {
    useLiveMarketStore.setState({ stockPrices: { TCS: quote(2400, 1, Date.now() - 60 * 60_000) } });
    expect(knownStock('TCS', 'IN').price).toBeNull();
    localStorage.setItem('lastQuote:v1:stock:TCS', JSON.stringify({ p: 2400, c: 1, u: 'INR', t: Date.now() - 2 * 24 * 60 * 60_000 }));
    expect(knownStock('TCS', 'IN').price).toBeNull();
  });

  it('knows ticker and name from the saved stock list, and says when a ticker is only a guess', () => {
    expect(knownStock('SMALLCO', 'IN')).toMatchObject({ yahooSymbol: 'SMALLCO.NS', name: 'SMALLCO', sure: false });
    localStorage.setItem('symbol-directory-v2', JSON.stringify({ ts: 0, map: { SMALLCO: 'SMALLCO.BO' }, names: { SMALLCO: 'Small Company' } }));
    expect(knownStock('SMALLCO', 'IN')).toMatchObject({ yahooSymbol: 'SMALLCO.BO', name: 'Small Company', exchange: 'BSE', sure: true });
  });

  it('follows renamed shares, and keeps an Indian link Indian', () => {
    expect(currentTicker('ZOMATO.NS')).toBe('ETERNAL.NS');
    expect(knownStock('TATAMOTORS', 'IN').yahooSymbol).toBe('TMPV.NS');
    expect(knownStock('M_M.NS', 'IN').yahooSymbol).toBe('M&M.NS');
    // A link that ended in .NS says that the share is Indian, whatever market is open.
    expect(knownStock('XYZ', 'US', true).yahooSymbol).toBe('XYZ.NS');
    expect(knownStock('XYZ', 'US').yahooSymbol).toBe('XYZ');
  });

  it('counts an index in points and a metal per gram', () => {
    expect(rupeesPerUnit('^NSEI')).toBe(1);
    expect(rupeesPerUnit('RELIANCE.BO')).toBe(1);
    expect(rupeesPerUnit('GC=F', 90)).toBeCloseTo(90 / 31.1034768);
  });
});
