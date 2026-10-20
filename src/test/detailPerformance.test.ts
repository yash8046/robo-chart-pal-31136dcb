import { afterEach, describe, expect, it, vi } from 'vitest';
import { isFreshDetailSnapshot } from '@/lib/detailCachePolicy';

const mocks = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { functions: { invoke: mocks.invoke } } }));
vi.mock('@/lib/symbolDirectory', () => ({ lookupYahooSymbol: vi.fn() }));
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.resetModules(); mocks.invoke.mockReset(); });

describe('public crypto history shared by guest and signed-in consumers', () => {
  it('deduplicates concurrent identical requests and reuses fresh cache with isolated candle copies', async () => {
    const fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => [[1000, '1', '2', '0.5', '1.5', '10']] });
    vi.stubGlobal('fetch', fetch);
    const { fetchKlines } = await import('@/lib/binanceApi');
    const [guest, signedIn] = await Promise.all([fetchKlines('btcusdt'), fetchKlines('BTCUSDT')]);
    expect(fetch).toHaveBeenCalledTimes(1);
    guest[0].close = 99;
    expect(signedIn[0].close).toBe(1.5);
    expect((await fetchKlines('BTCUSDT'))[0].close).toBe(1.5);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it('keeps interval, limit and symbol distinct and retries expired/failed entries', async () => {
    let now = 1000;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    const fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => [] });
    vi.stubGlobal('fetch', fetch);
    const { fetchKlines } = await import('@/lib/binanceApi');
    await Promise.all([fetchKlines('BTCUSDT'), fetchKlines('BTCUSDT', '5m'), fetchKlines('ETHUSDT'), fetchKlines('BTCUSDT', '1m', 100)]);
    expect(fetch).toHaveBeenCalledTimes(4);
    now += 15_000;
    await fetchKlines('BTCUSDT');
    expect(fetch).toHaveBeenCalledTimes(5);
    fetch.mockRejectedValueOnce(new Error('offline'));
    await expect(fetchKlines('SOLUSDT')).rejects.toThrow('offline');
    await fetchKlines('SOLUSDT');
    expect(fetch).toHaveBeenCalledTimes(7);
  });
});

describe('Yahoo history deduplication', () => {
  it('shares identical in-flight requests and keeps refresh policy keys separate', async () => {
    const data = { symbol: 'RELIANCE.NS', regularMarketPrice: 100, candles: [{ time: 1, close: 100 }] };
    mocks.invoke.mockResolvedValue({ data, error: null });
    const { fetchYahooFinanceData } = await import('@/lib/yahooFinance');
    const guest = fetchYahooFinanceData('RELIANCE.NS', 'SD_1D', false, 'IN', false, true);
    const signedIn = fetchYahooFinanceData('RELIANCE.NS', 'SD_1D', false, 'IN', false, true);
    expect(guest).toBe(signedIn);
    await Promise.all([guest, signedIn]);
    expect(mocks.invoke).toHaveBeenCalledTimes(1);
    await fetchYahooFinanceData('RELIANCE.NS', 'SD_1D', false, 'IN', false, true);
    expect(mocks.invoke).toHaveBeenCalledTimes(1);
    await Promise.all([
      fetchYahooFinanceData('RELIANCE.NS', 'SD_1D', false, 'IN', true, true),
      fetchYahooFinanceData('RELIANCE.NS', 'SD_1W', false, 'IN', false, true),
    ]);
    expect(mocks.invoke).toHaveBeenCalledTimes(3);
  });
});

describe('detail snapshot policy', () => {
  it('accepts only existing fresh timestamps and rejects expiry/future timestamps', () => {
    expect(isFreshDetailSnapshot(1000, 1001)).toBe(true);
    expect(isFreshDetailSnapshot(1000, 61_000)).toBe(false);
    expect(isFreshDetailSnapshot(2000, 1000)).toBe(false);
  });
});