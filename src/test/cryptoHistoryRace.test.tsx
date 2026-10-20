import { renderHook, act, waitFor, cleanup } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ fetch: vi.fn(), connect: vi.fn((_symbol: string, _interval: string, _callbacks: { onCandle: (c: unknown) => void }) => vi.fn()) }));
vi.mock('@/lib/binanceApi', () => ({ fetchKlines: mocks.fetch, connectKlineWebSocket: mocks.connect }));
import { useCryptoData } from '@/hooks/useCryptoData';
afterEach(() => { cleanup(); vi.clearAllMocks(); });
describe('crypto timeframe transitions', () => {
  it('ignores old history responses after a rapid interval change', async () => {
    let resolveOld: (value: unknown) => void = () => {};
    mocks.fetch.mockImplementationOnce(() => new Promise(resolve => { resolveOld = resolve; }))
      .mockResolvedValueOnce([{ time: 300, open: 20, high: 21, low: 19, close: 21, volume: 10 }]);
    const { result, rerender } = renderHook(({ interval }) => useCryptoData('BNBUSDT', interval), { initialProps: { interval: '1m' } });
    rerender({ interval: '5m' });
    await waitFor(() => expect(result.current.livePrice).toBe(21));
    await act(async () => resolveOld([{ time: 60, open: 1, high: 2, low: 1, close: 2, volume: 1 }]));
    expect(result.current.candles[0].time).toBe(300);
    expect(result.current.livePrice).toBe(21);
  });
  it('merges same-time socket/history data without duplicates and keeps order', async () => {
    let resolveHistory: (value: unknown) => void = () => {};
    mocks.fetch.mockImplementationOnce(() => new Promise(resolve => { resolveHistory = resolve; }));
    const { result } = renderHook(() => useCryptoData('BTCUSDT', '1m'));
    const callbacks = mocks.connect.mock.calls[0]?.[2] as unknown as { onCandle: (c: unknown) => void };
    const candle = { time: 120, open: 2, high: 4, low: 1, close: 4, volume: 10 };
    act(() => callbacks.onCandle(candle));
    await act(async () => resolveHistory([{ ...candle, time: 60 }, { ...candle, close: 3 }]));
    expect(result.current.candles.map(c => c.time)).toEqual([60, 120]);
    expect(result.current.candles[1].close).toBe(4);
  });
});