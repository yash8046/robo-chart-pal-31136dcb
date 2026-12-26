import { afterEach, describe, expect, it } from 'vitest';
import { closedMarket, countdown, openingText, shortWait } from '@/lib/closedMarket';
import { nextSessionOpenMs } from '../../supabase/functions/_shared/options/instruments';
import { nextStockSessionOpen, setIndianHolidays } from '../../supabase/functions/_shared/tradingCalendar';

const at = (iso: string) => Date.parse(iso);
afterEach(() => setIndianHolidays(null));

describe('closed-market card', () => {
  it('on Christmas both tabs count down to Monday, and MCX opens 15 minutes earlier', () => {
    const now = at('2026-12-25T13:07:40+05:30');
    for (const tab of ['stocks', 'fno'] as const) {
      const closed = closedMarket(tab, 'IN', now)!;
      expect(closed.opensAt).toBe(at('2026-12-28T09:15:00+05:30'));
      expect(closed.holiday).toBe('Christmas');
      expect(closed.others).toEqual([expect.objectContaining({ key: 'mcx', open: false, at: at('2026-12-28T09:00:00+05:30') })]);
    }
    expect(countdown(closedMarket('fno', 'IN', now)!.opensAt! - now).map(p => p.value)).toEqual([2, 20, 7, 20]);
  });

  it('says that MCX is still open in the evening, until its winter closing time', () => {
    const closed = closedMarket('fno', 'IN', at('2026-12-23T18:00:00+05:30'))!;
    expect(closed.opensAt).toBe(at('2026-12-24T09:15:00+05:30'));
    expect(closed.holiday).toBeNull();
    expect(closed.others).toEqual([expect.objectContaining({ key: 'mcx', open: true, at: at('2026-12-23T23:55:00+05:30') })]);
  });

  it('shows nothing during trading hours, and F&O as open in the 15 minutes after stocks close', () => {
    expect(closedMarket('stocks', 'IN', at('2026-12-23T11:00:00+05:30'))).toBeNull();
    expect(closedMarket('fno', 'IN', at('2026-12-23T15:40:00+05:30'))).toBeNull();
    expect(closedMarket('stocks', 'IN', at('2026-12-23T15:40:00+05:30'))!.others.map(o => [o.key, o.open])).toEqual([['fno', true], ['mcx', true]]);
  });

  it('counts to the same morning before the opening, and follows an edited holiday', () => {
    expect(nextSessionOpenMs('NSE', at('2026-12-28T08:00:00+05:30'))).toBe(at('2026-12-28T09:15:00+05:30'));
    setIndianHolidays({ '2026-12-28': 'Special holiday' });
    expect(nextSessionOpenMs('NSE', at('2026-12-28T08:00:00+05:30'))).toBe(at('2026-12-29T09:15:00+05:30'));
    expect(nextStockSessionOpen(at('2026-12-28T08:00:00+05:30'), 'IN')).toBe(at('2026-12-29T09:15:00+05:30'));
  });

  it('uses New York hours for accounts of the US market', () => {
    const closed = closedMarket('stocks', 'US', at('2026-12-25T12:00:00Z'))!;
    expect(closed.opensAt).toBe(at('2026-12-28T09:30:00-05:00'));
    expect(closed.others).toEqual([]);
    expect(openingText(closed.opensAt!, 'US')).toMatch(/Monday.*28 Dec.*9:30\sAM New York time/);
  });

  it('writes short waits without seconds', () => {
    expect([shortWait(30_000), shortWait(90 * 60_000), shortWait(68 * 3_600_000)]).toEqual(['1m', '1h 30m', '2d 20h']);
  });
});
