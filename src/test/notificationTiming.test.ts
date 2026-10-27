import { describe, expect, it } from 'vitest';
import { getStockMarketSlots } from '@/lib/marketHours';
import { stockMiddayMinute, DIGEST_CRON, CRYPTO_MOVER_TYPES } from '../../supabase/functions/_shared/notifications/timing';

describe('requested notification timing', () => {
  it('sets India midday to 12:20 instead of the 12:22 midpoint', () => {
    expect(stockMiddayMinute('IN', 555, 930)).toBe(740);
    const slot = getStockMarketSlots('IN', 'Asia/Kolkata', Date.parse('2026-10-27T03:00:00Z')).find(s => s.id === 'midday');
    expect(slot?.utcMs).toBe(Date.parse('2026-10-27T06:50:00Z'));
  });
  it('preserves the US local midpoint', () => {
    expect(stockMiddayMinute('US', 570, 960)).toBe(765);
  });
  it('separates noon and 9pm digests without increasing job frequency', () => {
    expect(DIGEST_CRON.stocks).toBe('5 7,16 * * 1-5');
    expect(DIGEST_CRON.cryptoMovers).toBe('10 3,7,11,15 * * *');
    // Existing session summaries stay at 12:00/21:00 IST, so neither
    // changed digest shares their UTC minute (:30).
    expect(DIGEST_CRON.stocks.split(' ')[0]).not.toBe('30');
    expect(DIGEST_CRON.cryptoMovers.split(' ')[0]).not.toBe('30');
    expect(CRYPTO_MOVER_TYPES[20]).toBe('losers');
    expect(CRYPTO_MOVER_TYPES[21]).toBeUndefined();
  });
});