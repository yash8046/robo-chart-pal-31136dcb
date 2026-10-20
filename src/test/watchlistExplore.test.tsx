import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { create } from 'zustand';

const mocks = vi.hoisted(() => ({ quotes: {} as Record<string, { price: number; prevClose: number }>, off: vi.fn(), load: vi.fn(), entries: vi.fn() }));
const store = create<{ watchlist: Array<{ symbol: string; yahooSymbol: string; price: number; changePercent: number; type: string }>; watchlistLoaded: boolean; loadUserWatchlist: typeof mocks.load; updatePrice: (symbol: string, price: number, prev: number) => void }>((set) => ({
  watchlist: [], watchlistLoaded: false, loadUserWatchlist: mocks.load,
  updatePrice: (symbol, price, prev) => set(s => {
    const item = s.watchlist.find(w => w.symbol === symbol);
    const pct = (price - prev) / prev * 100;
    if (item?.price === price && item.changePercent === pct) return s;
    return { watchlist: s.watchlist.map(w => w.symbol === symbol ? { ...w, price, changePercent: pct } : w) };
  }),
}));
vi.mock('@/stores/tradingStore', () => ({ useTradingStore: (selector: Parameters<typeof store>[0]) => store(selector) }));
vi.mock('@/hooks/useLivePrice', async () => {
  const { useEffect } = await import('react');
  return { useLiveStockPrices: (entries: unknown[]) => {
    mocks.entries(entries);
    useEffect(() => mocks.off, [JSON.stringify(entries)]);
    return mocks.quotes;
  } };
});
vi.mock('@/hooks/useActiveCurrency', () => ({ useActiveCurrency: vi.fn() }));
vi.mock('@/components/ads/BannerAdSlot', () => ({ default: () => null }));
vi.mock('@/components/StockGridSection', () => ({ StockCard: ({ stock }: { stock: { symbol: string; change: number } }) => <span>{stock.symbol}: {stock.change}</span> }));
import { MemoryRouter } from 'react-router-dom';
import { useWatchlistQuotes } from '@/hooks/useWatchlistQuotes';
import TopPerformers from '@/components/TopPerformers';
function Explore() { useWatchlistQuotes(); return <MemoryRouter><TopPerformers /></MemoryRouter>; }
const item = (symbol: string) => ({ symbol, yahooSymbol: `${symbol}.NS`, price: 0, changePercent: 0, type: 'stock' });
beforeEach(() => { localStorage.clear(); mocks.quotes = {}; vi.clearAllMocks(); store.setState({ watchlist: [], watchlistLoaded: false }); });
afterEach(cleanup);

it('loads membership on cold Explore and renders both movers without mounting Watchlist', () => {
  mocks.load.mockImplementation(() => store.setState({ watchlistLoaded: true, watchlist: [item('UP'), item('DOWN')] }));
  const view = render(<Explore />);
  expect(mocks.load).toHaveBeenCalledTimes(1);
  mocks.quotes = { UP: { price: 110, prevClose: 100 }, DOWN: { price: 90, prevClose: 100 } };
  view.rerender(<Explore />);
  expect(screen.getByText('UP: 10')).toBeInTheDocument();
  expect(screen.getByText('DOWN: -10')).toBeInTheDocument();
  act(() => store.setState({ watchlist: [item('UP'), item('DOWN')] }));
  expect(screen.getByText('UP: 10')).toBeInTheDocument();
  view.unmount();
  expect(mocks.off).toHaveBeenCalled();
});

it('hydrates valid same-day cached quotes before a live quote arrives', () => {
  store.setState({ watchlistLoaded: true, watchlist: [item('UP')] });
  const date = new Date(Date.now() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
  localStorage.setItem('watchlist_price_cache', JSON.stringify({ UP: { price: 110, prevClose: 100, date } }));
  render(<Explore />);
  expect(screen.getByText('UP: 10')).toBeInTheDocument();
  expect(mocks.load).not.toHaveBeenCalled();
});

it('rejects yesterday cache entries rather than displaying false movers', () => {
  store.setState({ watchlistLoaded: true, watchlist: [item('UP')] });
  localStorage.setItem('watchlist_price_cache', JSON.stringify({ UP: { price: 110, prevClose: 100, date: '2000-01-01' } }));
  render(<Explore />);
  expect(store.getState().watchlist[0].price).toBe(0);
  expect(JSON.parse(localStorage.getItem('watchlist_price_cache') || '{}')).toEqual({});
});