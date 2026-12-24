import { afterEach, describe, expect, it, vi } from 'vitest';
import { getMarketSession } from '@/lib/tradePriceSafety';
import { getMarketStatus } from '@/lib/tradingCalendar';
import { setIndianHolidays } from '../../supabase/functions/_shared/tradingCalendar';

const at = (iso: string) => { vi.useFakeTimers(); vi.setSystemTime(new Date(iso)); };
const session = (symbol: string) => {
  const s = getMarketSession(symbol);
  return [s.isOpen, new Date(s.nextOpen).toISOString(), new Date(s.nextClose).toISOString()];
};

describe('next market session', () => {
  afterEach(() => { vi.useRealTimers(); setIndianHolidays(null); });

  it('uses today while the market is open or yet to open', () => {
    at('2026-12-23T05:00:00Z'); // Wednesday 10:30 IST
    expect(session('TCS.NS')).toEqual([true, '2026-12-23T05:00:00.000Z', '2026-12-23T10:00:00.000Z']);
    at('2026-12-23T02:00:00Z'); // 07:30 IST
    expect(session('TCS.NS')).toEqual([false, '2026-12-23T03:45:00.000Z', '2026-12-23T10:00:00.000Z']);
  });

  it('skips a holiday and the weekend behind it', () => {
    at('2026-12-24T12:00:00Z'); // Thursday evening; Friday is Christmas
    expect(session('TCS.NS')).toEqual([false, '2026-12-28T03:45:00.000Z', '2026-12-28T10:00:00.000Z']);
    at('2026-12-25T06:00:00Z'); // the holiday itself, during trading hours
    expect(session('TCS.NS')[0]).toBe(false);
  });

  it('keeps New York hours for US stocks', () => {
    at('2026-12-24T22:00:00Z'); // after the close, before Christmas
    expect(session('AAPL')).toEqual([false, '2026-12-28T14:30:00.000Z', '2026-12-28T21:00:00.000Z']);
  });

  it('follows holidays edited in the admin panel', () => {
    at('2026-12-28T06:00:00Z');
    expect(getMarketStatus('IN').open).toBe(true);
    setIndianHolidays({ '2026-12-28': 'Special holiday' });
    expect(getMarketStatus('IN')).toMatchObject({ open: false, reason: 'holiday', holidayName: 'Special holiday' });
    expect(session('TCS.NS')[1]).toBe('2026-12-29T03:45:00.000Z');
  });
});
