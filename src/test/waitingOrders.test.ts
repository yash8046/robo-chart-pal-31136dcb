import { afterEach, describe, expect, it } from 'vitest';
import { nextSessionClose, orderEndsAt, type OrderTiming } from '../../supabase/functions/_shared/market/orderLifetime';
import { providerSymbol, renamedSymbol } from '../../supabase/functions/_shared/market/symbols';
import { setIndianHolidays } from '../../supabase/functions/_shared/tradingCalendar';

const ist = (local: string) => Date.parse(`${local}:00+05:30`);
const order = (values: Partial<OrderTiming>): OrderTiming => ({
  created_at: new Date(ist('2026-12-21T11:00')).toISOString(), expires_at: null, timeout_at: null, time_in_force: 'DAY',
  order_kind: 'limit', order_category: 'limit', allow_market_fallback: false, ...values,
});
const iso = (local: string) => new Date(ist(local)).toISOString();

describe('end of a waiting stock order', () => {
  afterEach(() => setIndianHolidays(null));

  it('ends an order without an end after one session', () => {
    expect(orderEndsAt(order({}), 'IN')).toBe(ist('2026-12-21T15:30'));
    expect(orderEndsAt(order({ created_at: iso('2026-12-21T18:00') }), 'IN')).toBe(ist('2026-12-22T15:30'));
  });

  it('gives an order queued on a weekend the whole Monday', () => {
    expect(orderEndsAt(order({ created_at: iso('2026-12-19T10:00') }), 'IN')).toBe(ist('2026-12-21T15:30'));
  });

  it('skips exchange holidays, also those added in the admin panel', () => {
    // 25 December 2026 is a Friday.
    expect(orderEndsAt(order({ created_at: iso('2026-12-24T18:00') }), 'IN')).toBe(ist('2026-12-28T15:30'));
    setIndianHolidays({ '2026-12-22': 'Special closure' });
    expect(orderEndsAt(order({ created_at: iso('2026-12-21T18:00') }), 'IN')).toBe(ist('2026-12-23T15:30'));
  });

  it('keeps the end the app set, unless that day has no session', () => {
    expect(orderEndsAt(order({ expires_at: iso('2026-12-22T15:31') }), 'IN')).toBe(ist('2026-12-22T15:31'));
    expect(orderEndsAt(order({ expires_at: iso('2026-12-25T15:31') }), 'IN')).toBe(ist('2026-12-28T15:30'));
  });

  it('uses New York hours for US shares, in summer and winter time', () => {
    expect(nextSessionClose(Date.parse('2026-12-21T15:00:00Z'), 'US')).toBe(Date.parse('2026-12-21T21:00:00Z'));
    expect(nextSessionClose(Date.parse('2026-07-06T15:00:00Z'), 'US')).toBe(Date.parse('2026-07-06T20:00:00Z'));
  });

  it('never ends stop-loss, target and SIP sales by itself', () => {
    expect(orderEndsAt(order({ order_category: 'stop_loss' }), 'IN')).toBeNull();
    expect(orderEndsAt(order({ order_category: 'target' }), 'IN')).toBeNull();
    expect(orderEndsAt(order({ order_kind: 'sip_sell', time_in_force: 'GTC' }), 'IN')).toBeNull();
  });

  it('gives old orders with a market fill but no time for it one more session', () => {
    const old = order({ expires_at: iso('2026-12-21T15:31'), allow_market_fallback: true });
    expect(orderEndsAt(old, 'IN')).toBe(ist('2026-12-22T15:30'));
    expect(orderEndsAt({ ...old, timeout_at: iso('2026-12-21T15:21') }, 'IN')).toBe(ist('2026-12-21T15:31'));
  });
});

describe('renamed shares', () => {
  it('asks the price provider for the current symbol', () => {
    expect(providerSymbol('TATAMOTORS.NS')).toBe('TMPV.NS');
    expect(providerSymbol('TATAMOTORS')).toBe('TMPV.NS');
    expect(providerSymbol('M%26M.NS')).toBe('M&M.NS');
    expect(providerSymbol('BRK.B')).toBe('BRK-B');
  });
  it('leaves other symbols alone', () => {
    expect(renamedSymbol('TCS.NS')).toBeUndefined();
    expect(providerSymbol('aapl')).toBe('AAPL');
  });
});
