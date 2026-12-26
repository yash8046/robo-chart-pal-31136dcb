import { afterEach, describe, expect, it, vi } from 'vitest';
import { isStockMarketOpen, getMarketSession } from '@/lib/tradePriceSafety';
import { closedMarket } from '@/lib/closedMarket';
import { nextLiveBar } from '@/lib/detailTimeframes';
import { findInstrument, isFnoMarketOpen, isMcxMarketOpen, nextSessionOpenMs, sessionCloseMs } from '../../supabase/functions/_shared/options/instruments';
import { amoDayFor, effectiveExpiryDay, sessionDayFor } from '../../supabase/functions/_shared/options/orders';
import { isOrderMaintenanceMinute } from '../../supabase/functions/_shared/options/orderWorker';
import { nextSessionClose, orderEndsAt } from '../../supabase/functions/_shared/market/orderLifetime';
import { isStockSessionOpen, isTradingDay, nextStockSessionOpen, setSpecialSessions, targetDateToRunAt } from '../../supabase/functions/_shared/tradingCalendar';

const at = (iso: string) => Date.parse(iso);
const DAY = '2027-10-29';
const muhurat = (['IN', 'FNO', 'MCX'] as const).map(segment => ({ segment, session_date: DAY, opens: '18:15:00', closes: '19:15:00', name: 'Muhurat trading' }));
const during = at(`${DAY}T18:30:00+05:30`);

afterEach(() => { setSpecialSessions(null); vi.useRealTimers(); });

describe('a special session', () => {
  it('opens every market of the list, on a holiday, for its hour only', () => {
    expect([isStockSessionOpen(during, 'IN'), isFnoMarketOpen(during), isMcxMarketOpen(during)]).toEqual([false, false, false]);
    setSpecialSessions(muhurat);
    expect([isStockSessionOpen(during, 'IN'), isFnoMarketOpen(during), isMcxMarketOpen(during)]).toEqual([true, true, true]);
    for (const t of ['11:00', '18:14', '19:17']) expect([isStockSessionOpen(at(`${DAY}T${t}:00+05:30`), 'IN'), isFnoMarketOpen(at(`${DAY}T${t}:00+05:30`))], t).toEqual([false, false]);
    expect(isStockSessionOpen(at(`${DAY}T20:00:00+05:30`), 'US')).toBe(true); // New York trades as on any Friday
  });

  it('is the same for the app: orders, chart bars and the countdown', () => {
    setSpecialSessions(muhurat);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(during);
    expect(isStockMarketOpen('TCS.NS')).toBe(true);
    expect(getMarketSession('TCS.NS')).toMatchObject({ isOpen: true, nextClose: at(`${DAY}T19:15:00+05:30`) });
    const last = { time: at(`${DAY}T18:15:00+05:30`) / 1000, open: 10, high: 11, low: 9, close: 10, volume: 1 };
    expect(nextLiveBar(last, 12, 300, during / 1000, 'IN')?.time).toBe(at(`${DAY}T18:30:00+05:30`) / 1000);
    const morning = at(`${DAY}T10:00:00+05:30`);
    expect(closedMarket('stocks', 'IN', morning)).toMatchObject({ opensAt: at(`${DAY}T18:15:00+05:30`), holiday: 'Muhurat trading' });
    expect(closedMarket('fno', 'IN', morning)).toMatchObject({ opensAt: at(`${DAY}T18:15:00+05:30`), holiday: 'Muhurat trading' });
    expect(closedMarket('fno', 'IN', during)).toBeNull();
  });

  it('ends its orders with it and leaves dates of contracts alone', () => {
    setSpecialSessions(muhurat);
    const nifty = findInstrument('NIFTY')!;
    expect(isTradingDay(during, 'IN')).toBe(false);
    expect(effectiveExpiryDay(DAY)).toBe('2027-10-28');
    expect(sessionDayFor(during, nifty)).toBe(DAY);
    expect(sessionCloseMs(nifty, DAY)).toBe(at(`${DAY}T19:15:00+05:30`));
    expect(isOrderMaintenanceMinute(at(`${DAY}T19:15:20+05:30`))).toBe(true);
    expect(nextSessionClose(during, 'IN')).toBe(at(`${DAY}T19:15:00+05:30`));
    // After-market orders are placed at 9:12, so they wait for the next full day; SIPs too.
    expect(amoDayFor(at('2027-10-28T18:00:00+05:30'), nifty)).toBe('2027-11-01');
    expect(targetDateToRunAt(DAY, 'stock', 'IN')).toBe('2027-11-01T04:00:00.000Z');
  });

  it('is found as the next opening from the evening before', () => {
    setSpecialSessions(muhurat);
    const before = at('2027-10-28T20:00:00+05:30');
    expect(nextStockSessionOpen(before, 'IN')).toBe(at(`${DAY}T18:15:00+05:30`));
    expect(nextSessionOpenMs('NSE', before)).toBe(at(`${DAY}T18:15:00+05:30`));
  });

  it('ignores rows that cannot be right', () => {
    setSpecialSessions([{ ...muhurat[0], opens: '19:15', closes: '18:15' }, { ...muhurat[1], opens: 'soon' }]);
    expect(isStockSessionOpen(during, 'IN')).toBe(false);
    expect(isFnoMarketOpen(during)).toBe(false);
  });
});

it('a day order in New York ends at 1 p.m. on a half day', () => {
  const order = { created_at: '2027-11-26T15:00:00Z', expires_at: null, timeout_at: null, time_in_force: 'DAY', order_kind: null, order_category: null, allow_market_fallback: false };
  expect(orderEndsAt(order, 'US')).toBe(at('2027-11-26T18:00:00Z'));
  expect(isStockSessionOpen(at('2027-11-26T19:00:00Z'), 'US')).toBe(false);
});
