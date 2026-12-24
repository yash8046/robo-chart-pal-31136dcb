import { describe, expect, it } from 'vitest';
import { describeSchedule, isNextDay, parseSchedule, toCron } from '@/components/admin/cronSchedule';
import { fromLocalInput, toLocalInput } from '@/lib/localDateTime';
import { isBlocking, needsConfirm } from '@/components/admin/adminFlags';

const LIVE = ['0 13 * * *', '30 3 * * *', '15 4,5,6,7,8,9,14,15,16,17,18,19,20 * * 1,2,3,4,5', '30 11 * * *', '0 0 * * *', '15 0 * * *'];

describe('notification schedules', () => {
  it.each(LIVE)('keeps %s unchanged when an admin saves it without a change', (cron) => {
    expect(toCron(parseSchedule(cron)!)).toBe(cron);
  });

  it('shows Indian time', () => {
    expect(parseSchedule('0 13 * * *')).toEqual({ minute: 30, hours: [18], days: [0, 1, 2, 3, 4, 5, 6] });
    expect(parseSchedule('45 20 * * 5')).toEqual({ minute: 15, hours: [2], days: [5] });
    expect(isNextDay(2, 15)).toBe(true);
    expect(isNextDay(5, 30)).toBe(false);
  });

  it('refuses to edit jobs that do not run at one fixed minute', () => {
    for (const cron of ['*/5 3-22 * * 1-5', '0,30 4 * * *', '0 4 24 12 *', '0 25 * * *', 'nonsense']) expect(parseSchedule(cron)).toBeNull();
  });

  it('describes them', () => {
    expect(describeSchedule('*/5 3-22 * * 1-5')).toBe('Every 5 minutes, 08:30 to 04:30, Monday to Friday');
    expect(describeSchedule('15 4,5,6,7,8,9,14,15,16,17,18,19,20 * * 1-5')).toBe('09:45 to 01:45, 13 times, Monday to Friday');
    expect(describeSchedule('* * * * *')).toBe('Every minute, all day, every day');
    expect(describeSchedule('0 0 * * 0,7')).toBe('05:30, on Sunday');
    expect(describeSchedule('0 4 24 12 *')).toContain('Special schedule');
  });
});

describe('date inputs', () => {
  it('gives the same moment back', () => {
    const iso = '2026-12-23T10:15:00.000Z';
    expect(fromLocalInput(toLocalInput(iso))).toBe(iso);
    expect(toLocalInput(null)).toBe('');
    expect(fromLocalInput('')).toBeNull();
    expect(fromLocalInput('2026-')).toBeNull();
  });
});

describe('feature flag switches', () => {
  it('knows which direction stops something', () => {
    expect(needsConfirm({ key: 'ads_global_kill', is_kill_switch: true }, true)).toBe(true);
    expect(needsConfirm({ key: 'ads_global_kill', is_kill_switch: true }, false)).toBe(false);
    expect(needsConfirm({ key: 'signup_enabled', is_kill_switch: true }, false)).toBe(true);
    expect(isBlocking({ key: 'signup_enabled', enabled: true, is_kill_switch: true })).toBe(false);
    expect(isBlocking({ key: 'paper_trading_kill', enabled: true, is_kill_switch: true })).toBe(true);
  });
});
