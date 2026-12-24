import { beforeEach, expect, it } from 'vitest';
import { chartStockLabel } from '@/lib/displaySymbols';
import { getRecentlyViewedStocks, trackStockView } from '@/lib/recentlyViewedStocks';

beforeEach(() => localStorage.clear());

it('adds the exchange ending to a chart name once', () => {
  expect(chartStockLabel('TCS', 'IN')).toBe('TCS.NS');
  expect(chartStockLabel('TCS.NS', 'IN')).toBe('TCS.NS');
  expect(chartStockLabel('TCS.BO', 'IN')).toBe('TCS.BO');
  expect(chartStockLabel('AAPL', 'US')).toBe('AAPL');
  expect(chartStockLabel('^NSEI', 'IN')).toBe('NIFTY 50');
});

it('lists a stock once even when an older version stored it under two names', () => {
  const item = (symbol: string, lastViewed: number) => ({ symbol, name: symbol, price: 10, changePercent: 1, sector: 'IT', lastViewed, viewCount: 1 });
  localStorage.setItem('algoinsight-recently-viewed-stocks', JSON.stringify([item('TCS.NS', Date.now()), item('INFY', Date.now()), item('TCS', Date.now() - 1000)]));
  expect(getRecentlyViewedStocks().map(s => s.symbol).sort()).toEqual(['INFY', 'TCS']);
  trackStockView({ symbol: 'TCS', name: 'Tata Consultancy Services', price: 11 });
  expect(getRecentlyViewedStocks().filter(s => s.symbol === 'TCS')).toHaveLength(1);
});
