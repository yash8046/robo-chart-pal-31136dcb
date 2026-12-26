import { describe, expect, it } from 'vitest';
import { getStockMarketSlots, getCryptoScheduledSlots } from '@/lib/marketHours';
import { stockMiddayMinute, JOB_CRON, DEFAULT_MARKET_SCHEDULE, defaultNotificationMarkets } from '../../supabase/functions/_shared/notifications/timing';
import { syncsAchievements } from '@/lib/deviceAchievements';

describe('requested notification timing', () => {
  it('sets India midday to 12:20 instead of the 12:22 midpoint', () => {
    expect(stockMiddayMinute('IN', 555, 930)).toBe(740);
    const slot = getStockMarketSlots('IN', 'Asia/Kolkata', Date.parse('2026-10-27T03:00:00Z')).find(s => s.id === 'midday');
    expect(slot?.utcMs).toBe(Date.parse('2026-10-27T06:50:00Z'));
  });
  it('preserves the US local midpoint', () => {
    expect(stockMiddayMinute('US', 570, 960)).toBe(765);
  });
  it('runs portfolio movers once an hour, only in market hours', () => {
    const [minute, hours] = JOB_CRON.portfolioMovers.split(' ');
    expect(minute).toBe('15'); // a single run per hour
    expect(hours.split(',').map(Number)).toEqual([4, 5, 6, 7, 8, 9, 14, 15, 16, 17, 18, 19, 20]);
    expect(JOB_CRON.portfolioMovers.endsWith('1-5')).toBe(true);
  });
  it('sends milestones at 17:00 IST, not 03:00 IST', () => {
    expect(JOB_CRON.milestones).toBe('30 11 * * *');
  });
});

describe('default notification structure', () => {
  it('a new account hears when its markets open and close, and once a day about crypto', () => {
    const on = (m: keyof typeof DEFAULT_MARKET_SCHEDULE) => Object.entries(DEFAULT_MARKET_SCHEDULE[m]).filter(([, v]) => v).map(([k]) => k);
    expect(on('IN')).toEqual(['open', 'close']);
    expect(on('FNO')).toEqual(['open', 'close']);
    expect(on('MCX')).toEqual([]);
    expect(on('US')).toEqual(['open', 'close']);
    expect(on('CRYPTO')).toEqual(['eod_summary']);
  });
  it('picks markets from the account region', () => {
    expect(defaultNotificationMarkets('INDIA')).toEqual(['IN', 'FNO', 'CRYPTO']);
    expect(defaultNotificationMarkets('GLOBAL')).toEqual(['US', 'CRYPTO']);
  });
  it('shows the crypto 9 PM IST slot at the matching local time', () => {
    const slot = getCryptoScheduledSlots('America/New_York', Date.parse('2026-11-13T10:00:00Z')).find(s => s.id === 'eod_summary');
    expect(slot?.utcMs).toBe(Date.parse('2026-11-13T15:30:00Z'));
  });
});

describe('achievement sync', () => {
  it('syncs only paid plans, including Basic ₹99', () => {
    expect(syncsAchievements('starter')).toBe(false);
    expect(syncsAchievements('starter_plus')).toBe(true);
    expect(syncsAchievements('trader')).toBe(true);
    expect(syncsAchievements('pro')).toBe(true);
  });
});
