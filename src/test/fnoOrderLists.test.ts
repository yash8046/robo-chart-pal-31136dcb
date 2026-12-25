import { describe, expect, it } from 'vitest';
import { historyText, openCount, splitOrders } from '@/lib/fno/orders';
import { executionText, exitEstimate, positionName, viewPosition } from '@/lib/fno/positions';
import { basketRequired, openingLots, type BasketLeg } from '@/lib/fno/basket';
import type { FnoOrder, GttOrder } from '@/lib/fno/api';
import { orderEventText, orderNotification, reasonText } from '../../supabase/functions/_shared/options/orderNotifications';
import { createFnoAccount, type FnoPosition } from '../../supabase/functions/_shared/options/ledger';
import { findInstrument } from '../../supabase/functions/_shared/options/instruments';

let n = 0;
const order = (patch: Partial<FnoOrder>): FnoOrder => ({
  id: `o${++n}`, instrument: 'NIFTY', expiry: '2026-12-29', kind: 'option', option_type: 'CE', strike: 25500, side: 'buy', lots: 1, lot_size: 65,
  order_category: 'limit', limit_price: 100, stop_loss_price: null, target_price: null, time_in_force: 'DAY', status: 'open', locked_amount: 0, trading_day: '2026-12-24',
  executed_price: null, executed_at: null, cancelled_at: null, cancel_reason: null, parent_order_id: null, bracket_group_id: null, position_id: null,
  created_at: '2026-12-24T05:00:00Z', metadata: {}, ...patch,
});
const gtt = (patch: Partial<GttOrder>): GttOrder => ({
  id: `g${++n}`, user_id: 'u', group_id: 'grp', gtt_type: 'single', instrument: 'NIFTY', expiry: '2026-12-29', kind: 'option', option_type: 'CE', strike: 25500, side: 'sell', lots: 1, lot_size: 65,
  trigger_price: 150, trigger_dir: 'above', limit_price: 149, order_type: 'limit', status: 'active', expires_at: '2027-12-24T00:00:00Z', created_at: '2026-12-24T05:00:00Z', triggered_at: null, last_reason: null, ...patch,
});

describe('F&O order lists', () => {
  it('puts every order in exactly one list', () => {
    const waiting = order({}), parked = order({ is_amo: true, amo_status: 'parked', status: 'pending' }), released = order({ is_amo: true, amo_status: 'released', status: 'filled', executed_price: 99 });
    const stop = order({ order_category: 'stop_loss', bracket_group_id: 'b', side: 'sell' }), target = order({ order_category: 'target', bracket_group_id: 'b', side: 'sell' });
    const lists = splitOrders([waiting, parked, released, stop, target], [gtt({}), gtt({ trigger_dir: 'below' }), gtt({ group_id: 'x', status: 'expired', last_reason: 'expired' })]);
    expect(lists.limits).toEqual([waiting]);
    expect(lists.amo).toEqual([parked]);
    expect(lists.brackets).toEqual([{ id: 'b', stop, target }]);
    expect(lists.gtt).toHaveLength(1);
    expect(lists.gtt[0]).toHaveLength(2);
    expect(lists.history.map(h => h.id)).toEqual(expect.arrayContaining([released.id]));
    expect(lists.history).toHaveLength(2);
    expect(openCount(lists)).toBe(2);
  });
  it('leaves out the half of a pair that was not needed, and sorts the newest first', () => {
    const hit = order({ order_category: 'target', status: 'filled', executed_price: 140, executed_at: '2026-12-24T08:00:00Z' });
    const spare = order({ order_category: 'stop_loss', status: 'cancelled', cancel_reason: 'oco', cancelled_at: '2026-12-24T08:00:00Z' });
    const early = order({ status: 'filled', executed_price: 100, executed_at: '2026-12-24T06:00:00Z' });
    const lists = splitOrders([early, spare, hit], [gtt({ status: 'cancelled', last_reason: 'oco_sibling_filled' })]);
    expect(lists.history.map(h => h.id)).toEqual([hit.id, early.id]);
    expect(historyText(lists.history[0])).toMatchObject({ status: 'Target', price: 140, tone: 'gain' });
  });
  it('says why an order did not fill, without internal codes', () => {
    const text = (patch: Partial<FnoOrder>) => historyText({ kind: 'order', id: 'x', at: 0, order: order(patch) });
    expect(text({ status: 'cancelled', cancel_reason: 'user' })).toMatchObject({ status: 'Cancelled', reason: 'Cancelled by you', price: null });
    expect(text({ status: 'cancelled', cancel_reason: 'day_expired' })).toMatchObject({ status: 'Not filled', reason: 'Not reached before the market closed' });
    expect(text({ status: 'cancelled', amo_status: 'rejected', cancel_reason: 'Contract expired before release.' })).toMatchObject({ status: 'Rejected', reason: 'Contract expired before release.' });
    expect(reasonText('something_new')).toBe('something new');
  });
});

describe('F&O order messages', () => {
  const event = { orderId: 'o', type: 'filled' as const, category: 'limit' as const, label: 'NIFTY 25500 CE', price: 120 };
  it('names the closed lots and the result', () => {
    expect(orderEventText({ ...event, realized: -250.5, closedLots: 2 })).toEqual({ title: 'Order filled: NIFTY 25500 CE', body: 'Filled at ₹120.00. Booked -₹250.50 on 2 lots.' });
    expect(orderEventText({ ...event, category: 'stop_loss' }).title).toBe('Stop-loss reached: NIFTY 25500 CE');
  });
  it('explains a cancelled exit whose position is gone', () => {
    const e = { ...event, type: 'cancelled' as const, reason: 'position_closed' };
    expect(orderEventText(e).body).toBe('The position was already closed.');
    expect(orderNotification('u', e).data.url).toBe('/fno?tab=orders');
  });
});

describe('F&O position texts and estimates', () => {
  const inst = findInstrument('NIFTY')!;
  const position: FnoPosition = { id: 'p', instrument: 'NIFTY', expiry: '2026-12-29', openedAt: 1, entrySpot: 25500, lotSize: 65, margin: 0, entryCharges: 40, legs: [{ id: 'l', kind: 'option', optionType: 'CE', strike: 25500, side: 'buy', lots: 4, entryPrice: 100 }] };
  it('estimates part of an exit with its share of the entry charges', () => {
    const all = exitEstimate(position, [110]), half = exitEstimate(position, [110], 2);
    expect(all.units).toBe(260);
    expect(half.units).toBe(130);
    expect(all.result).toBeCloseTo(10 * 260 - all.charges - 40, 2);
    expect(half.result).toBeCloseTo(10 * 130 - half.charges - 20, 2);
  });
  it('shows no number without a price', () => {
    expect(viewPosition(position, undefined)).toBeNull();
    expect(positionName(position)).toBe('NIFTY 25500 CE');
    expect(inst.symbol).toBe('NIFTY');
  });
  it('says what a filled order closed and opened', () => {
    expect(executionText('sell', 3, 'NIFTY 25500 CE', undefined)).toEqual({ title: 'Sold 3 lots · NIFTY 25500 CE' });
    expect(executionText('sell', 3, 'NIFTY 25500 CE', { closedLots: 2, openedLots: 1, realized: 500, price: 110 }).description).toMatch(/^Closed 2 lots, booked \+.*500\.00 and opened 1 lot\.$/);
  });
  it('asks no money in a basket for lots that close a holding', () => {
    const account = { ...createFnoAccount(1_000_000), positions: [position] };
    const leg: BasketLeg = { id: 'b', symbol: 'NIFTY', expiry: '2026-12-29', kind: 'option', optionType: 'CE', strike: 25500, side: 'sell', lots: 4, orderType: 'market', validity: 'DAY', snapPrice: 110 };
    expect(openingLots(leg, account)).toBe(0);
    expect(basketRequired([leg], new Map(), () => null, account)).toBe(0);
    expect(basketRequired([{ ...leg, lots: 5 }], new Map([['b', 500_000]]), () => null, account)).toBe(100_000);
    expect(basketRequired([leg], new Map(), () => null)).toBeNull();
  });
});
