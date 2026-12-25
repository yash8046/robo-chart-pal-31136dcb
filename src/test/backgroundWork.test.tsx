import { act, cleanup, render, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mock = vi.hoisted(() => ({ close: vi.fn(), connect: vi.fn(), tickers: vi.fn(), yahoo: vi.fn() }));
vi.mock('@/lib/binanceApi', async original => ({ ...await original<object>(), connectAllMiniTickerWebSocket: mock.connect, fetchAllTickers: mock.tickers }));
vi.mock('@/lib/yahooFinance', async original => ({ ...await original<object>(), fetchYahooFinanceData: mock.yahoo }));
vi.mock('@/hooks/useSupabaseAccessToken', () => ({ useSupabaseAccessToken: () => null }));
vi.mock('@/lib/fno/liveClient', () => ({ fnoStreamUrl: () => 'wss://example.test/stream' }));

import { MarketTicker } from '@/components/MarketIndices';
import { useFnoBatchTicks } from '@/lib/fno/batchStream';
import { startLiveMarket, stopLiveMarket } from '@/lib/liveMarketBootstrap';
import { useLiveMarketStore } from '@/stores/liveMarketStore';

let hidden = false;
const setHidden = (value: boolean) => act(() => { hidden = value; document.dispatchEvent(new Event('visibilitychange')); });

beforeEach(() => {
  hidden = false;
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
  mock.connect.mockImplementation(() => mock.close);
  mock.tickers.mockResolvedValue(new Map());
});
afterEach(() => { cleanup(); stopLiveMarket(); useLiveMarketStore.setState({ cryptoSubs: {}, cryptoPrices: {} }); vi.useRealTimers(); vi.unstubAllGlobals(); vi.clearAllMocks(); });

describe('work the app does when nobody is looking', () => {
  it('keeps the all-coins feed closed unless a coin is on screen and the app is open', () => {
    vi.useFakeTimers();
    startLiveMarket();
    expect(mock.connect).not.toHaveBeenCalled();
    const subs = { BTCUSDT: {} } as never;
    useLiveMarketStore.setState({ cryptoSubs: subs });
    expect(mock.connect).toHaveBeenCalledTimes(1);
    const accept = mock.connect.mock.calls[0][2] as (s: string) => boolean;
    expect([accept('BTCUSDT'), accept('ETHUSDT')]).toEqual([true, false]);
    // Moving between crypto pages keeps the connection.
    useLiveMarketStore.setState({ cryptoSubs: {} });
    vi.advanceTimersByTime(5_000);
    useLiveMarketStore.setState({ cryptoSubs: subs });
    vi.advanceTimersByTime(60_000);
    expect(mock.close).not.toHaveBeenCalled();
    setHidden(true);
    expect(mock.close).toHaveBeenCalledTimes(1);
    setHidden(false);
    expect(mock.connect).toHaveBeenCalledTimes(2);
    useLiveMarketStore.setState({ cryptoSubs: {} });
    vi.advanceTimersByTime(16_000);
    expect(mock.close).toHaveBeenCalledTimes(2);
  });

  // The feed names a coin only when it trades again; DOT stayed without a price for 18 seconds.
  it('asks once for the price of coins the feed has not named yet and never replaces a newer one', async () => {
    vi.useFakeTimers();
    const ticker = (symbol: string, lastPrice: string) => ({ symbol, lastPrice, openPrice: '0.50', highPrice: '0.60', lowPrice: '0.40', volume: '10', quoteVolume: '5' });
    let answer: (map: Map<string, unknown>) => void = () => {};
    mock.tickers.mockImplementation(() => new Promise(resolve => { answer = resolve; }));
    startLiveMarket();
    const { subscribeCrypto, setCryptoPrice } = useLiveMarketStore.getState();
    const stops = ['DOTUSDT', 'LINKUSDT'].map(pair => subscribeCrypto(pair));
    await vi.advanceTimersByTimeAsync(250);
    expect(mock.tickers.mock.calls).toEqual([[['DOTUSDT', 'LINKUSDT']]]);
    setCryptoPrice('LINKUSDT', { price: 8, changePct: 1, ts: Date.now() });
    answer(new Map([['DOTUSDT', ticker('DOTUSDT', '0.55')], ['LINKUSDT', ticker('LINKUSDT', '7')]]));
    await vi.advanceTimersByTimeAsync(0);
    const { cryptoPrices } = useLiveMarketStore.getState();
    expect(cryptoPrices.DOTUSDT.price).toBe(0.55);
    expect(cryptoPrices.DOTUSDT.changePct).toBeCloseTo(10);
    expect(cryptoPrices.LINKUSDT.price).toBe(8);
    // Everything on screen has a price now.
    stops.push(subscribeCrypto('DOTUSDT'));
    await vi.advanceTimersByTimeAsync(20_000);
    expect(mock.tickers).toHaveBeenCalledTimes(1);
    stops.forEach(stop => stop());
  });

  it('retries a stock that has no price yet every ten seconds, not every second', async () => {
    vi.useFakeTimers();
    mock.yahoo.mockRejectedValue(new Error('unknown symbol'));
    startLiveMarket();
    const stop = useLiveMarketStore.getState().subscribeStock('NOPE', { region: 'US', refreshMs: 1_000 });
    await vi.advanceTimersByTimeAsync(30_500);
    expect(mock.yahoo.mock.calls.length).toBeGreaterThanOrEqual(3);
    expect(mock.yahoo.mock.calls.length).toBeLessThanOrEqual(4);
    stop();
  });

  it('closes the contract price stream in the background and keeps the last price', () => {
    vi.useFakeTimers();
    const sockets: { onmessage?: (e: { data: string }) => void; close: ReturnType<typeof vi.fn> }[] = [];
    vi.stubGlobal('WebSocket', class {
      static OPEN = 1; static CONNECTING = 0; readyState = 1; close = vi.fn(); send = vi.fn(); addEventListener = vi.fn();
      constructor() { sockets.push(this as never); }
    });
    const { result } = renderHook(() => useFnoBatchTicks({ contractIds: ['A'], cadenceMs: 400, enabled: true }));
    act(() => { vi.advanceTimersByTime(400); });
    act(() => { sockets[0].onmessage?.({ data: JSON.stringify({ type: 'batch', ticks: { A: { ltp: 101 } } }) }); });
    setHidden(true);
    expect(sockets[0].close).toHaveBeenCalled();
    expect(result.current?.A.ltp).toBe(101);
    act(() => { vi.advanceTimersByTime(60_000); });
    expect(sockets).toHaveLength(1);
    setHidden(false);
    act(() => { vi.advanceTimersByTime(400); });
    expect(sockets).toHaveLength(2);
  });

  it('stops moving the ticker strip once it is scrolled out of view', () => {
    let report: (e: { isIntersecting: boolean }[]) => void = () => {};
    vi.stubGlobal('IntersectionObserver', class { constructor(cb: typeof report) { report = cb; } observe = vi.fn(); disconnect = vi.fn(); });
    const raf = vi.fn(() => 7), cancel = vi.fn();
    vi.stubGlobal('requestAnimationFrame', raf); vi.stubGlobal('cancelAnimationFrame', cancel);
    render(<MarketTicker items={[]} speedSeconds={30} />);
    expect(raf).not.toHaveBeenCalled();
    report([{ isIntersecting: true }]);
    expect(raf).toHaveBeenCalledTimes(1);
    report([{ isIntersecting: false }]);
    expect(cancel).toHaveBeenCalledWith(7);
  });
});
