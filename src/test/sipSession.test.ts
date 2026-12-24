import { afterEach, describe, expect, it } from 'vitest';
import { isStockSessionOpen, setIndianHolidays } from '../../supabase/functions/_shared/tradingCalendar';

const open = (iso: string, region: 'IN' | 'US') => isStockSessionOpen(Date.parse(iso), region);

describe('SIPs buy shares only while the exchange trades', () => {
  afterEach(() => setIndianHolidays(null));

  it('follows Indian hours to the minute', () => {
    expect(open('2026-12-24T09:14:00+05:30', 'IN')).toBe(false);
    expect(open('2026-12-24T09:15:00+05:30', 'IN')).toBe(true);
    expect(open('2026-12-24T15:30:00+05:30', 'IN')).toBe(true);
    expect(open('2026-12-24T15:31:00+05:30', 'IN')).toBe(false);
  });

  it('follows New York hours in winter and summer time', () => {
    expect(open('2026-12-23T14:29:00Z', 'US')).toBe(false);
    expect(open('2026-12-23T14:30:00Z', 'US')).toBe(true);
    expect(open('2026-07-06T13:30:00Z', 'US')).toBe(true);
    expect(open('2026-07-06T20:01:00Z', 'US')).toBe(false);
  });

  it('is closed on weekends and exchange holidays, also those added in the admin panel', () => {
    expect(open('2026-12-26T11:00:00+05:30', 'IN')).toBe(false);
    expect(open('2026-12-25T11:00:00+05:30', 'IN')).toBe(false);
    expect(open('2026-12-25T16:00:00Z', 'US')).toBe(false);
    setIndianHolidays({ '2026-12-22': 'Special closure' });
    expect(open('2026-12-22T11:00:00+05:30', 'IN')).toBe(false);
  });
});
