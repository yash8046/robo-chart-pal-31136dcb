import { afterEach, describe, expect, it } from 'vitest';
import { dueConditions, dueSlots, noticeText, planNotices, sessionToday, type NoticeUser } from '../../supabase/functions/_shared/notifications/marketNotices';
import { DEFAULT_MARKET_SCHEDULE } from '../../supabase/functions/_shared/notifications/timing';
import { inboxCategory, needsPaidPlan, preferenceColumn } from '../../supabase/functions/_shared/notifications/policy';
import { setIndianHolidays, setSpecialSessions, type SpecialSession } from '../../supabase/functions/_shared/tradingCalendar';

const at = (iso: string) => Date.parse(iso);
const slots = (iso: string) => dueSlots(at(iso)).map(d => `${d.market}_${d.slot}`);
const user = (id: string, markets: string[], tz = 'Asia/Kolkata', schedule: Record<string, Record<string, boolean>> = DEFAULT_MARKET_SCHEDULE): NoticeUser =>
  ({ user_id: id, user_timezone: tz, selected_notification_markets: markets, market_schedule_preferences: schedule });
const plan = (iso: string, users: NoticeUser[], facts = {}) => planNotices(at(iso), users, facts).map(n => ({ who: n.userIds, title: n.title, body: n.body }));
const india = user('a', ['IN', 'FNO', 'CRYPTO']);
const muhurat: SpecialSession[] = (['IN', 'FNO'] as const).map(segment => ({ segment, session_date: '2027-10-29', opens: '18:15', closes: '19:15', name: 'Muhurat trading' }));

afterEach(() => { setSpecialSessions(null); setIndianHolidays(null); });

describe('when a market message is due', () => {
  it('follows each market to its own opening and closing time', () => {
    expect(slots('2026-12-28T09:00:00+05:30')).toEqual(['IN_pre_open_15', 'MCX_open']);
    expect(slots('2026-12-28T09:15:00+05:30')).toEqual(['IN_open', 'FNO_open']);
    expect(slots('2026-12-28T15:30:00+05:30')).toEqual(['IN_close']);
    expect(slots('2026-12-28T15:45:00+05:30')).toEqual(['FNO_close']);
    // Commodities follow the US market: 23:55 in its winter time, 23:30 in summer time.
    expect(slots('2026-12-28T23:55:00+05:30')).toEqual(['MCX_close']);
    expect(slots('2027-07-05T23:30:00+05:30')).toEqual(['MCX_close']);
    expect(slots('2026-12-28T20:00:00+05:30')).toEqual(['US_open']);
    expect(slots('2027-07-06T19:00:00+05:30')).toEqual(['US_open']);
  });

  it('comes exactly once in the runs of a day, every 5 minutes', () => {
    const seen = new Map<string, number>();
    for (let t = at('2026-12-28T00:00:20+05:30'); t < at('2026-12-29T00:00:00+05:30'); t += 300_000) for (const d of dueSlots(t)) {
      const key = `${d.market}_${d.slot}`;
      seen.set(key, (seen.get(key) ?? 0) + 1);
    }
    expect([...seen.values()].every(n => n === 1)).toBe(true);
    for (const key of ['IN_open', 'IN_close', 'FNO_open', 'FNO_close', 'MCX_open', 'MCX_close', 'US_open', 'IN_midday', 'IN_eod_summary', 'IN_hourly_1', 'CRYPTO_eod_summary']) expect(seen.has(key), key).toBe(true);
  });

  it('is silent on weekends and holidays', () => {
    for (const day of ['2026-12-26', '2026-12-27', '2026-12-25', '2027-06-16']) {
      expect(slots(`${day}T09:15:00+05:30`), day).toEqual([]);
      expect(slots(`${day}T15:30:00+05:30`), day).toEqual([]);
    }
    expect(slots('2026-12-25T20:00:00+05:30')).toEqual([]); // Christmas in New York
    // Muharram 2027 is on 16 June (NSE circular), the day before is a normal one.
    expect(slots('2027-06-15T09:15:00+05:30')).toEqual(['IN_open', 'FNO_open']);
  });

  it('knows the half day in New York', () => {
    expect(sessionToday('US', at('2027-11-26T15:00:00Z'))?.special).toBe('Half day');
    expect(slots('2027-11-26T18:00:00Z')).toContain('US_close'); // 1 p.m. in New York
    expect(slots('2027-11-26T21:00:00Z')).toEqual([]);
    expect(plan('2027-11-26T14:30:00Z', [user('u', ['US'])])[0]).toMatchObject({ title: 'US shares are open, half day', body: 'US shares trade until 11:30 PM today, earlier than usual.' });
  });

  it('opens commodities in the evening of an NSE holiday', () => {
    expect(slots('2027-03-22T09:00:00+05:30')).toEqual([]);
    expect(slots('2027-03-22T17:00:00+05:30')).toEqual(['MCX_open']);
    expect(noticeText(['MCX'], 'open', sessionToday('MCX', at('2027-03-22T17:00:00+05:30')), at('2027-03-22T17:00:00+05:30'), 'Asia/Kolkata').title).toBe('Commodities are open for the evening');
  });
});

describe('Muhurat trading', () => {
  it('is announced an hour before, at the start and at the end, with the normal switches', () => {
    expect(slots('2027-10-29T18:15:00+05:30')).toEqual([]); // not known yet: closed for the holiday
    setSpecialSessions(muhurat);
    expect(plan('2027-10-29T17:15:00+05:30', [india])).toEqual([{ who: ['a'], title: 'Muhurat trading today at 6:15 PM', body: 'Shares and F&O trade until 7:15 PM. Otherwise the exchange is closed today for Diwali Laxmi Pujan.' }]);
    expect(plan('2027-10-29T18:15:00+05:30', [india])).toEqual([{ who: ['a'], title: 'Muhurat trading has started', body: 'Shares and F&O trade until 7:15 PM.' }]);
    expect(plan('2027-10-29T19:15:00+05:30', [india])).toEqual([{ who: ['a'], title: 'Muhurat trading has ended', body: 'Opens again on Monday at 9:15 AM.' }]);
    expect(dueConditions(at('2027-10-29T17:15:00+05:30'))).toEqual([{ kind: 'stock', market: 'IN', pref: 'open' }, { kind: 'stock', market: 'FNO', pref: 'open' }]);
  });

  it('works on a Sunday and sends no usual message in the morning', () => {
    setSpecialSessions(muhurat.map(s => ({ ...s, session_date: '2027-11-07' })));
    expect(slots('2027-11-07T18:15:00+05:30')).toEqual(['IN_open', 'FNO_open']);
    expect(slots('2027-11-07T09:15:00+05:30')).toEqual([]);
    expect(slots('2027-11-07T18:45:00+05:30')).toEqual([]);
  });

  it('is not sent to somebody who switched the opening message off', () => {
    setSpecialSessions(muhurat);
    const off = user('off', ['IN', 'FNO'], 'Asia/Kolkata', { IN: { open: false, close: true }, FNO: { open: false, close: true } });
    expect(plan('2027-10-29T17:15:00+05:30', [off])).toEqual([]);
    expect(plan('2027-10-29T19:15:00+05:30', [off])).toHaveLength(1);
  });
});

describe('who gets what', () => {
  it('one message when shares and F&O open together, two when they close apart', () => {
    expect(plan('2026-12-28T09:15:00+05:30', [india])).toEqual([{ who: ['a'], title: 'The Indian markets are open', body: 'Shares trade until 3:30 PM, F&O until 3:45 PM.' }]);
    expect(plan('2026-12-28T15:30:00+05:30', [india], { IN: { index: { name: 'NIFTY 50', price: 25280.4, changePct: -0.96 } } }))
      .toEqual([{ who: ['a'], title: 'Indian shares are closed', body: 'NIFTY 50 ended at 25,280.40, -0.96%. F&O trades until 3:45 PM.' }]);
    expect(plan('2026-12-28T15:45:00+05:30', [india])).toEqual([{ who: ['a'], title: 'F&O is closed', body: 'Opens again tomorrow at 9:15 AM.' }]);
  });

  it('names index contracts that end earlier on their last day', () => {
    expect(plan('2026-12-29T09:15:00+05:30', [user('f', ['FNO'])])[0].body).toMatch(/^F&O trades until 3:45 PM\. .*NIFTY.* contracts that expire today stop at 3:30 PM\.$/);
  });

  it('writes the time of the user, and sends once to all who read the same', () => {
    const users = [user('delhi', ['US']), user('old name', ['US'], 'Asia/Calcutta'), user('ny', ['US'], 'America/New_York'), user('broken', ['US'], 'Not/AZone')];
    expect(plan('2026-12-28T20:00:00+05:30', users)).toEqual([
      { who: ['delhi', 'old name', 'broken'], title: 'US shares are open', body: 'US shares trade until 2:30 AM.' },
      { who: ['ny'], title: 'US shares are open', body: 'US shares trade until 4:00 PM.' },
    ]);
  });

  it('says "today" after midnight in India, when New York closes', () => {
    expect(plan('2026-12-29T02:30:00+05:30', [user('u', ['US'])])[0]).toMatchObject({ title: 'US shares are closed', body: 'Opens again today at 8:00 PM.' });
  });

  it('leaves out what it does not know instead of a wrong number', () => {
    expect(plan('2026-12-28T16:00:00+05:30', [user('s', ['IN'], 'Asia/Kolkata', { IN: { eod_summary: true } })])[0].body).toBe("Open the app to see today's prices.");
    const facts = { IN: { index: { name: 'NIFTY 50', price: 25000, changePct: 0.5 }, mover: { sym: 'TCS.NS', ch: 3.2 } } };
    expect(plan('2026-12-28T16:00:00+05:30', [user('s', ['IN'], 'Asia/Kolkata', { IN: { eod_summary: true } })], facts)[0].body).toBe('NIFTY 50 ended at 25,000.00, +0.50%. Biggest move: TCS +3.20%.');
  });

  it('gives a repeated run the same key, so send-push drops it', () => {
    const [first] = planNotices(at('2026-12-28T15:30:00+05:30'), [india], { IN: { index: { name: 'NIFTY 50', price: 25000, changePct: 0.5 } } });
    const [again] = planNotices(at('2026-12-28T15:31:00+05:30'), [india], { IN: { index: { name: 'NIFTY 50', price: 25001, changePct: 0.5 } } });
    expect(again.dedupeKey).toBe(first.dedupeKey);
    // Stored and looked up under the same category. It was looked up as "market_session" and never found.
    expect(inboxCategory('market_session', { preference_category: first.preference })).toBe('market_close');
    expect(preferenceColumn('market_session', { preference_category: first.preference })).toBe('market_close');
    expect(inboxCategory('price_alert', {})).toBe('price_alert');
    expect(inboxCategory(undefined, null)).toBe('announcement');
  });
});

it('only the message about moves in the own holdings belongs to the paid plans', () => {
  expect(needsPaidPlan('portfolio_update')).toBe(true);
  for (const c of ['price_alert', 'market_session', 'limit_filled', 'sip', 'education', 'announcement', undefined]) expect(needsPaidPlan(c), String(c)).toBe(false);
});
