import { QueryClient } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { knownPrices } from '@/lib/fno/contractPrices';

const put = { kind: 'option' as const, strike: 25300, optionType: 'PE' as const, expiry: '2026-12-29' };
const call = { ...put, optionType: 'CE' as const };
const future = { kind: 'future' as const, expiry: '2026-12-29' };
const price = (ltp: number) => ({ ltp, previousClose: 58.9, changePercent: 1 });
const row = (over: object) => ({ kind: 'options', strike: 25300, optionType: 'PE', expiry: '2026-12-29', ltp: 121.2, previousClose: 58.9, changePercent: 105.77, ...over });

afterEach(() => vi.useRealTimers());

// The first order sheet of a contract said "Loading price" for over three seconds although Explore showed the price.
describe('prices the app already has', () => {
  it('finds a contract in the chain, the futures and the lists of other screens', () => {
    const client = new QueryClient();
    client.setQueryData(['fno-live-chain', 'NIFTY', '2026-12-29'], { status: 'available', snapshot: { contracts: [row({}), row({ optionType: 'CE', ltp: null })] } });
    client.setQueryData(['fno-live-futures', 'NIFTY'], { status: 'available', snapshot: { contracts: [row({ kind: 'futures', strike: null, optionType: null, ltp: 25277 })] } });
    const known = knownPrices(client, 'NIFTY', [put, call, future], 10_000);
    expect(known['2026-12-29:25300:PE'].ltp).toBe(121.2);
    expect(known['2026-12-29:FUT'].ltp).toBe(25277);
    // Without a trade there is no price, and none is made up.
    expect(known['2026-12-29:25300:CE']).toBeUndefined();
  });

  it('takes the newest price, ignores old ones and never one of another instrument', () => {
    vi.useFakeTimers();
    const client = new QueryClient();
    client.setQueryData(['fno-contract-prices', 'NIFTY', 'a'], { status: 'available', prices: { '2026-12-29:25300:PE': price(100) } });
    vi.advanceTimersByTime(5_000);
    client.setQueryData(['fno-contract-prices', 'NIFTY', 'b'], { status: 'available', prices: { '2026-12-29:25300:PE': price(121.2) } });
    client.setQueryData(['fno-contract-prices', 'BANKNIFTY', 'c'], { status: 'available', prices: { '2026-12-29:25300:PE': price(1) } });
    client.setQueryData(['fno-contract-prices', 'NIFTY', 'd'], { status: 'unavailable', retryAfterSeconds: 5 });
    expect(knownPrices(client, 'NIFTY', [put], 10_000)).toEqual({ '2026-12-29:25300:PE': price(121.2) });
    vi.advanceTimersByTime(10_001);
    expect(knownPrices(client, 'NIFTY', [put], 10_000)).toEqual({});
  });
});
