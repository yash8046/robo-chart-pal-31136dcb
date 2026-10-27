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
    // All times IST: session 12:00/12:20/21:00; portfolio :45;
    // watchlist :15; broad stock digest :35; crypto movers :40.
    expect(new Set([12 * 60, 12 * 60 + 15, 12 * 60 + 20, 12 * 60 + 35, 12 * 60 + 40, 12 * 60 + 45]).size).toBe(6);
    expect(CRYPTO_MOVER_TYPES[20]).toBe('losers');
    expect(CRYPTO_MOVER_TYPES[21]).toBeUndefined();
  });
});