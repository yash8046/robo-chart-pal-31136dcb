import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/** A server that never answers: whatever is on screen comes from the device. */
const { never } = vi.hoisted(() => ({ never: () => new Promise<never>(() => {}) }));
const nothing = vi.hoisted(() => () => ({ default: () => null }));

vi.mock('@/integrations/supabase/client', () => {
  const query: Record<string, unknown> = { then: () => {} };
  for (const name of ['select', 'in', 'eq', 'limit', 'maybeSingle']) query[name] = () => query;
  return { supabase: { from: () => query, functions: { invoke: never }, storage: { from: () => ({ getPublicUrl: () => ({ data: { publicUrl: 'logo.png' } }) }) } } };
});
vi.mock('@/lib/yahooFinance', async original => ({ ...(await original<object>()), fetchYahooFinanceData: vi.fn(never) }));
vi.mock('@/lib/exchangeRate', async original => ({ ...(await original<object>()), getUsdToInrRate: never }));
vi.mock('@/lib/stocks/stocksApi', async original => ({ ...(await original<object>()), getStockQuote: never, getCompanyProfile: never }));
vi.mock('@/hooks/useCryptoData', () => ({ useCryptoData: () => ({ candles: [], livePrice: 0, loading: true, error: null, reload: () => {} }) }));
vi.mock('@/lib/binanceApi', async original => ({ ...(await original<object>()), fetchKlines: never }));
vi.mock('@/hooks/use-mobile', () => ({ useIsMobile: () => true }));
vi.mock('@/hooks/useWatchlist', () => ({ useWatchlist: () => ({ has: () => false, toggle: vi.fn() }) }));
vi.mock('@/hooks/useSipData', () => ({ useSipHoldings: () => ({ data: [] }), useSipPlans: () => ({ data: [] }) }));
vi.mock('@/hooks/useSipLivePrices', () => ({ useSipHoldingsLive: () => ({ holdings: [] }) }));
vi.mock('@/hooks/useLiveCadence', () => ({ useLiveCadence: () => ({ detail: 5000, list: 30000 }) }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: null }) }));
vi.mock('@/contexts/GamificationContext', () => ({ useGamificationContext: () => ({ awardXP: async () => {}, unlockAchievement: async () => {}, trackFeatureUse: async () => {} }) }));
vi.mock('@/lib/adService', () => ({ syncNativeAppOpenSuppression: async () => {}, trackStockDetailOpenForAd: () => {} }));
vi.mock('@/components/DetailPriceChart', () => ({ default: ({ loading }: { loading: boolean }) => <div data-testid="chart">{loading ? 'chart loading' : 'chart idle'}</div> }));
vi.mock('@/components/TradeBottomSheet', () => ({ default: ({ open, price }: { open: boolean; price: number }) => open ? <div data-testid="order">{price}</div> : null }));
vi.mock('@/components/CryptoTradeBottomSheet', () => ({ default: ({ open, priceUsd }: { open: boolean; priceUsd: number }) => open ? <div data-testid="order">{priceUsd}</div> : null }));
vi.mock('@/components/SipCreateModal', nothing);
vi.mock('@/components/ads/BannerAdSlot', nothing);
vi.mock('@/components/ads/NativeAdSlot', nothing);
vi.mock('@/components/AISignals', nothing);
vi.mock('@/components/CryptoAISignals', nothing);
vi.mock('@/components/DiscoverMore', () => ({ DiscoverMoreStocks: () => null, DiscoverMoreCrypto: () => null }));

import CryptoDetailPage from '@/pages/CryptoDetailPage';
import StockDetailPage from '@/pages/StockDetailPage';
import { useLiveMarketStore } from '@/stores/liveMarketStore';

const open = (path: string) => render(
  <MemoryRouter initialEntries={[path]}>
    <Routes>
      <Route path="/stock/:symbol" element={<StockDetailPage />} />
      <Route path="/crypto/:pair" element={<CryptoDetailPage />} />
    </Routes>
  </MemoryRouter>,
);

beforeEach(() => {
  Element.prototype.scrollIntoView = () => {};
  localStorage.clear();
  localStorage.setItem('symbol-directory-v2', JSON.stringify({ ts: Date.now(), map: { TCS: 'TCS.NS' }, names: { TCS: 'Tata Consultancy Services' } }));
  useLiveMarketStore.setState({ stockPrices: {}, cryptoPrices: {}, stockSubs: {}, cryptoSubs: {} });
});

describe('first paint of a detail page while the server has not answered', () => {
  it('stock: name, price of the list, change and all three buttons are there', () => {
    useLiveMarketStore.setState({ stockPrices: { TCS: { price: 2474.9, changePct: -1, ts: Date.now() } } });
    open('/stock/TCS');
    expect(screen.getByRole('heading', { name: 'Tata Consultancy Services' })).toBeTruthy();
    expect(screen.getByText('₹2,474.90')).toBeTruthy();
    expect(screen.getByText('-1.00%')).toBeTruthy();
    for (const name of ['SIP', 'Sell', 'Buy']) expect(screen.getByRole('button', { name })).toBeTruthy();
    expect(screen.getByTestId('chart').textContent).toBe('chart loading');
  });

  it('stock: an unknown price is a dash, never zero, and an order waits for the real one', () => {
    const { container } = open('/stock/TCS');
    expect(container.textContent).not.toMatch(/₹\s?0/);
    expect(container.querySelector('.text-\\[32px\\]')?.textContent).toBe('—');
    fireEvent.click(screen.getByRole('button', { name: 'Buy' }));
    expect(screen.getByTestId('order').textContent).toBe('0');
  });

  it('stock: the shown list price is not handed to the order sheet', () => {
    useLiveMarketStore.setState({ stockPrices: { TCS: { price: 2474.9, changePct: -1, ts: Date.now() } } });
    open('/stock/TCS');
    fireEvent.click(screen.getByRole('button', { name: 'Buy' }));
    expect(screen.getByTestId('order').textContent).toBe('0');
  });

  it('an index has no order buttons, also before the server answers', () => {
    open(`/stock/${encodeURIComponent('^NSEI')}`);
    expect(screen.getByRole('heading', { name: 'NIFTY 50' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Buy' })).toBeNull();
  });

  it('coin: a dash first, then the first price without counting up from zero', () => {
    const { container } = open('/crypto/BTCUSDT');
    const price = () => container.querySelector('.text-\\[32px\\]')?.textContent;
    expect(price()).toBe('—');
    for (const name of ['SIP', 'Sell', 'Buy']) expect(screen.getByRole('button', { name })).toBeTruthy();
    act(() => useLiveMarketStore.getState().setCryptoPrice('BTCUSDT', { price: 50_000, changePct: 1, ts: Date.now() }));
    const first = price();
    expect(first).toMatch(/[1-9]/);
    act(() => useLiveMarketStore.getState().setCryptoPrice('BTCUSDT', { price: 50_000, changePct: 1.1, ts: Date.now() }));
    expect(price()).toBe(first);
  });
});
