import { describe, expect, it } from 'vitest';
import { resolveFnoLive } from '../../supabase/functions/fno-live/result';
import type { FnoSnapshot } from '../../supabase/functions/fno-live/quotes';

describe('live F&O provider availability', () => {
  it('returns unavailable without inventing quotes when upstream fetch fails', async () => {
    const result = await resolveFnoLive(async () => { throw new TypeError('fetch failed'); });
    expect(result.status).toBe('unavailable');
    expect(result).not.toHaveProperty('snapshot');
  });
  it('preserves actual source quotes when upstream succeeds', async () => {
    const snapshot: FnoSnapshot = { source: 'NSE', sourceTimestamp: '30-Oct-2026 15:30:00', fetchedAt: '2026-10-31T18:00:00Z', underlying: 'NIFTY', kind: 'options', quotes: [{ id: 'NIFTY-CE', expiry: '03-Nov-2026', kind: 'options', strike: 25000, optionType: 'CE', price: 11.98, openInterest: null, volume: null, lotSize: null }] };
    const result = await resolveFnoLive(async () => snapshot);
    expect(result).toEqual({ status: 'available', snapshot });
  });
});