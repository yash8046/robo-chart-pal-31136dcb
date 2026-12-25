import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { QueryClient } from '@tanstack/react-query';
import { Breather, withinTime } from '../../supabase/functions/_shared/withinTime';
import { fetchWithin, requestLimit, worthAnotherTry } from '@/lib/requestLimits';
import { isTransient } from '@/lib/yahooFinance';
import { useAutoRetry } from '@/hooks/useAutoRetry';
import { saveExpiries, savedNearExpiry } from '@/lib/fno/nearExpiry';

const loadFnoQuote = vi.hoisted(() => vi.fn());
const fetchFullChain = vi.hoisted(() => vi.fn());
const fetchFutures = vi.hoisted(() => vi.fn());
vi.mock('@/lib/fno/api', () => ({ loadFnoQuote }));
vi.mock('@/lib/fno/liveChain', () => ({ fetchFullChain, fetchFutures }));

const FN = 'https://x.supabase.co/functions/v1';
const never = () => new Promise<never>(() => {});

beforeEach(() => { vi.useFakeTimers(); localStorage.clear(); });
afterEach(() => { vi.useRealTimers(); });

describe('how long the app waits', () => {
  it('limits prices, tables and the session', () => {
    expect(requestLimit(`${FN}/market-data`, 'POST')).toBe(10_000);
    expect(requestLimit('https://api.algoinsight.in/fn/yahoo-finance', 'POST')).toBe(15_000);
    expect(requestLimit('https://x.supabase.co/rest/v1/stocks?select=*')).toBe(12_000);
    expect(requestLimit('https://x.supabase.co/auth/v1/token?grant_type=refresh_token', 'POST')).toBe(15_000);
    expect(requestLimit(`${FN}/fno-paper`, 'POST', '{"action":"quote"}')).toBe(12_000);
  });
  it('never gives up on orders, payments, AI answers or writes', () => {
    for (const name of ['paper-trade', 'verify-google-purchase', 'razorpay-create-order', 'manage-credits', 'explain-chart', 'fno-ai-insight', 'delete-account']) {
      expect(requestLimit(`${FN}/${name}`, 'POST'), name).toBeNull();
    }
    expect(requestLimit(`${FN}/fno-paper`, 'POST', '{"action":"open"}')).toBeNull();
    expect(requestLimit('https://x.supabase.co/rest/v1/rpc/place_limit_order', 'POST')).toBeNull();
    expect(requestLimit('https://x.supabase.co/rest/v1/profiles', 'PATCH')).toBeNull();
  });
  it('ends a dead request with an error that is worth another try', async () => {
    const dead = ((_: unknown, init: RequestInit) => new Promise((_ok, fail) => init.signal!.addEventListener('abort', () => fail(init.signal!.reason)))) as unknown as typeof fetch;
    const result = fetchWithin(dead, `${FN}/market-data`, {}, 10_000).catch((e: Error) => e);
    await vi.advanceTimersByTimeAsync(10_000);
    const error = await result as Error;
    expect(error.message).toMatch(/timeout/i);
    expect(isTransient(error.message)).toBe(true);
  });
  it('passes on that a screen was left', async () => {
    const leave = new AbortController();
    const dead = ((_: unknown, init: RequestInit) => new Promise((_ok, fail) => init.signal!.addEventListener('abort', () => fail(new DOMException('left', 'AbortError'))))) as unknown as typeof fetch;
    const result = fetchWithin(dead, 'x', { signal: leave.signal }, 10_000).catch((e: Error) => e);
    leave.abort();
    expect((await result as Error).name).toBe('AbortError');
  });
  it('tries again after no answer or a server fault, not after a refusal', () => {
    expect([0, 500, 503, 504].every(worthAnotherTry)).toBe(true);
    expect([400, 401, 404, 429].some(worthAnotherTry)).toBe(false);
  });
});

describe('a database that does not answer', () => {
  it('does not hold up the price', async () => {
    const answer = withinTime(never(), 2_000, 'guest');
    await vi.advanceTimersByTimeAsync(2_000);
    expect(await answer).toBe('guest');
    expect(await withinTime(Promise.reject(new Error('down')), 2_000, 'guest')).toBe('guest');
    expect(await withinTime(Promise.resolve('user'), 2_000, 'guest')).toBe('user');
  });
  it('is left alone for a while after one late answer', async () => {
    const lookups = new Breather(20_000);
    const slow = lookups.ask(never, 2_000, null);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(await slow).toBeNull();
    const work = vi.fn(async () => 'user');
    expect(await lookups.ask(work, 2_000, null)).toBeNull();
    expect(work).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(await lookups.ask(work, 2_000, null)).toBe('user');
  });
  it('is not left alone because of a quick error', async () => {
    const lookups = new Breather(20_000);
    expect(await lookups.ask(async () => { throw new Error('bad'); }, 2_000, null)).toBeNull();
    expect(lookups.resting).toBe(false);
  });
});

describe('a screen that could not load', () => {
  it('tries twice by itself, then again when the connection is back', () => {
    const retry = vi.fn();
    const { rerender } = renderHook(({ state }) => useAutoRetry(state, retry), { initialProps: { state: 'failed' as 'failed' | 'loading' | 'done' } });
    const failAgain = () => { rerender({ state: 'loading' }); rerender({ state: 'failed' }); };
    act(() => { vi.advanceTimersByTime(3_000); });
    expect(retry).toHaveBeenCalledTimes(1);
    failAgain();
    act(() => { vi.advanceTimersByTime(8_000); });
    expect(retry).toHaveBeenCalledTimes(2);
    failAgain();
    act(() => { vi.advanceTimersByTime(60_000); });
    expect(retry).toHaveBeenCalledTimes(2);
    act(() => { window.dispatchEvent(new Event('online')); });
    expect(retry).toHaveBeenCalledTimes(3);
    rerender({ state: 'done' });
    act(() => { window.dispatchEvent(new Event('online')); vi.advanceTimersByTime(60_000); });
    expect(retry).toHaveBeenCalledTimes(3);
  });
});

describe('F&O behind the splash', () => {
  const noon = Date.parse('2026-12-28T12:00:00+05:30');
  it('remembers the nearest expiry until it has passed', () => {
    saveExpiries('NIFTY', ['2026-12-29', '2027-01-05']);
    expect(savedNearExpiry('NIFTY', noon)).toBe('2026-12-29');
    expect(savedNearExpiry('NIFTY', noon + 2 * 86_400_000)).toBe('2027-01-05');
    expect(savedNearExpiry('NIFTY', noon + 30 * 86_400_000)).toBe('');
    expect(savedNearExpiry('BANKNIFTY', noon)).toBe('');
  });
  it('loads quote, chain and futures under the keys of the screen, and corrects an old expiry', async () => {
    vi.setSystemTime(noon);
    saveExpiries('NIFTY', ['2026-12-28']);
    loadFnoQuote.mockResolvedValue({ status: 'available', quote: { expiries: ['2026-12-29', '2027-01-05'] } });
    fetchFullChain.mockImplementation(async (_: string, expiry: string) => ({ expiry }));
    fetchFutures.mockResolvedValue({ futures: true });
    const { warmFno } = await import('@/lib/fno/warmup');
    const client = new QueryClient();
    await warmFno(client);
    expect(client.getQueryData(['fno-live-chain', 'NIFTY', '2026-12-29'])).toEqual({ expiry: '2026-12-29' });
    expect(client.getQueryData(['fno-live-futures', 'NIFTY'])).toEqual({ futures: true });
    expect(savedNearExpiry('NIFTY', noon)).toBe('2026-12-29');
    client.clear();
  });
  it('does not fail the start when the server is away', async () => {
    vi.useRealTimers();
    loadFnoQuote.mockRejectedValue(new Error('down'));
    fetchFutures.mockRejectedValue(new Error('down'));
    const { warmFno } = await import('@/lib/fno/warmup');
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await expect(warmFno(client)).resolves.toBeUndefined();
    client.clear();
  });
});
