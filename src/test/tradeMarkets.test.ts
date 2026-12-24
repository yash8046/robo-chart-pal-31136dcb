import { describe, expect, it } from 'vitest';
import { countTradeMarkets } from '@/lib/tradeMarkets';

const directory = { TCS: 'TCS.NS', ITC: 'ITC.NS', AAPL: 'AAPL', RELIANCE: 'RELIANCE.BO' };
const trades = (...symbols: string[]) => symbols.map((symbol) => ({ symbol }));

describe('markets a user has traded in', () => {
  it('does not take a short Indian ticker for a US stock', () => {
    expect(countTradeMarkets(trades('TCS', 'ITC', 'RELIANCE', '^NSEI'), 0, directory)).toEqual({ usMarketTrades: 0, marketsTraded: 1 });
  });
  it('counts US stocks in any account currency, and crypto', () => {
    expect(countTradeMarkets(trades('AAPL', 'aapl', 'TCS'), 3, directory)).toEqual({ usMarketTrades: 2, marketsTraded: 3 });
  });
  it('awards nothing for unknown symbols or before the list has loaded', () => {
    expect(countTradeMarkets(trades('XYZ'), 0, directory)).toEqual({ usMarketTrades: 0, marketsTraded: 0 });
    expect(countTradeMarkets(trades('AAPL'), 0, null)).toEqual({ usMarketTrades: 0, marketsTraded: 0 });
  });
});
