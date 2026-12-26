import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/integrations/supabase/client', () => ({ supabase: { from: vi.fn() } }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: null }) }));
vi.mock('@/contexts/GamificationContext', () => ({ useGamificationContext: () => ({}) }));

import { sipErrorText } from '@/hooks/useSipData';
import { computeNextSipExecution, detectSipStockMarket, isMarketOpenNow, sipCoin } from '@/lib/sipSchedule';
import { sipMayRunNow } from '../../supabase/functions/_shared/market/sipRun';
import { targetDateToRunAt } from '../../supabase/functions/_shared/tradingCalendar';

const at = (iso: string) => new Date(iso);
const next = (sipDay: number, now: string, assetType: 'stock' | 'crypto' = 'stock', marketRegion: 'IN' | 'US' = 'IN') =>
  computeNextSipExecution({ sipDay, assetType, marketRegion, userTimeZone: 'Asia/Kolkata', now: at(now) });

beforeEach(() => {
  localStorage.setItem('symbol-directory-v2', JSON.stringify({ ts: Date.now(), map: { TCS: 'TCS.NS', AAPL: 'AAPL', SMALL: 'SMALL.BO' }, names: {} }));
});

describe('a SIP buys on its date', () => {
  const now = Date.parse('2026-12-23T11:00:00+05:30');

  it('does not buy before it, also while the market is open', () => {
    expect(sipMayRunNow({ next_run_at: '2027-01-05T04:00:00Z' }, now)).toBe(false);
    expect(sipMayRunNow({ next_run_at: at('2026-12-23T11:00:30+05:30').toISOString() }, now)).toBe(true);
    expect(sipMayRunNow({ next_run_at: null }, now)).toBe(true);
  });

  it('may repeat a buy that failed because there was no price', () => {
    expect(sipMayRunNow({ next_run_at: '2026-12-23T06:30:00Z', last_execution_status: 'market_data_unavailable' }, now)).toBe(true);
  });

  it('starts at once when today is the day and the market is open', () => {
    expect(next(23, '2026-12-23T11:00:00+05:30').runAt.getTime()).toBe(now);
    expect(next(23, '2026-12-23T23:00:00+05:30', 'crypto').runAt.getTime()).toBe(Date.parse('2026-12-23T23:00:00+05:30'));
  });

  it('knows holidays: on Christmas the exchange is closed at 11 o\'clock', () => {
    expect(isMarketOpenNow('IN', at('2026-12-24T11:00:00+05:30'))).toBe(true);
    expect(isMarketOpenNow('IN', at('2026-12-25T11:00:00+05:30'))).toBe(false);
    expect(next(25, '2026-12-25T08:00:00+05:30').runAt.toISOString()).toBe('2026-12-28T04:00:00.000Z');
  });

  it('gives the app and the server the same run time for shares', () => {
    for (const region of ['IN', 'US'] as const) {
      const run = next(26, '2026-11-02T08:00:00+05:30', 'stock', region);
      expect(run.runAt.toISOString()).toBe(targetDateToRunAt(run.targetYmd, 'stock', region));
    }
  });
});

describe('which exchange a SIP belongs to', () => {
  it('asks the stock list, because an Indian symbol without ending was taken for a US one', () => {
    expect(detectSipStockMarket('TCS')).toBe('IN');
    expect(detectSipStockMarket('SMALL', undefined, 'US')).toBe('IN');
    expect(detectSipStockMarket('AAPL')).toBe('US');
    expect(detectSipStockMarket('RELIANCE.NS', undefined, 'US')).toBe('IN');
  });

  it('writes a coin one way only', () => {
    expect(sipCoin('btc')).toBe('BTCUSDT');
    expect(sipCoin('BTCUSDT')).toBe('BTCUSDT');
    expect(sipCoin('')).toBe('');
  });
});

it('explains the limit with one message', () => {
  expect(sipErrorText('SIP plan limit reached for current plan.', 5)).toBe('Your plan allows 5 active SIPs. Stop one or choose a higher plan.');
  expect(sipErrorText('Free plan limit reached. Upgrade for unlimited SIPs.', 5)).toContain('5 active SIPs');
  expect(sipErrorText('Not authenticated', 5)).toBe('Sign in to start a SIP.');
});
