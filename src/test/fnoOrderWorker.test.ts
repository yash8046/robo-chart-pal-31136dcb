import { describe, expect, it } from 'vitest';
import { canCheckFnoOrders, fnoFillOrder, isOrderMaintenanceMinute, quoteIsFresh } from '../../supabase/functions/_shared/options/orderWorker';
import { DEFAULT_FNO_SETTINGS } from '../../supabase/functions/_shared/options/settings';
import { findInstrument } from '../../supabase/functions/_shared/options/instruments';
import { createFnoAccount, priceLeg } from '../../supabase/functions/_shared/options/ledger';
import { placeLimitOrder, placeBracketOrder } from '../../supabase/functions/_shared/options/orders';
import { orderNotification } from '../../supabase/functions/_shared/options/orderNotifications';
import type { LegSpec } from '../../supabase/functions/_shared/options/strategy';

const inst = findInstrument('NIFTY');
if (!inst) throw new Error('NIFTY missing');
const now = Date.parse('2026-11-03T10:00:00+05:30');
const expiry = '2026-11-17';
const leg: LegSpec = { kind: 'option', optionType: 'CE', strike: 24000, side: 'buy', lots: 1 };
const market = (spot: number, nowMs = now) => ({ spot, iv: 0.14, prevClose: null, nowMs });
const settings = DEFAULT_FNO_SETTINGS;
const ctx = (spot: number, nowMs = now) => ({ nowMs, market: () => market(spot, nowMs) });
const resting = () => placeLimitOrder(createFnoAccount(1_000_000), [], {
  id: crypto.randomUUID(), inst, expiry, leg,
  limitPrice: Math.floor(priceLeg(leg, inst, expiry, market(24000)) * 0.7),
  timeInForce: 'DAY', market: market(24000),
}, ctx(24000));

describe('closed-app F&O scheduler rules', () => {
  it('runs from the commodity open to the commodity close', () => {
    for (const [time, allowed] of [['08:59', false], ['09:00', true], ['15:30', true], ['23:54', true], ['23:55', false]] as const)
      expect(canCheckFnoOrders(Date.parse(`2026-11-03T${time}:00+05:30`), settings)).toBe(allowed);
    for (const [time, end] of [['15:40', true], ['15:41', false], ['23:55', true], ['23:56', false]] as const)
      expect(isOrderMaintenanceMinute(Date.parse(`2026-11-03T${time}:00+05:30`))).toBe(end);
  });
  it('never fills an index order outside its session, and ends it at the close (15:40 in November 2026)', async () => {
    const p = resting();
    const at = (time: string) => { const ms = Date.parse(`2026-11-03T${time}:00+05:30`); return fnoFillOrder({ state: p.account, version: 1 }, p.orders, settings, ms, () => market(23000, ms), { commit: async () => 2 }); };
    expect((await at('09:10')).result.orders[0].status).toBe('open');
    expect((await at('15:39')).result.orders[0].status).toBe('filled');
    expect((await at('15:40')).result.orders[0]).toMatchObject({ status: 'cancelled', cancel_reason: 'day_expired' });
  });
  it('skips weekends and the trading holiday November 10', () => {
    expect(canCheckFnoOrders(Date.parse('2026-11-01T10:00:00+05:30'), settings)).toBe(false);
    expect(canCheckFnoOrders(Date.parse('2026-11-10T10:00:00+05:30'), settings)).toBe(false);
    expect(isOrderMaintenanceMinute(Date.parse('2026-11-01T15:40:00+05:30'))).toBe(false);
  });
  it('never fills with an absent/stale quote', async () => {
    expect(quoteIsFresh(now - 120_001, now)).toBe(false);
    expect(quoteIsFresh(now - 120_000, now)).toBe(true);
    expect(quoteIsFresh(now + 6_000, now)).toBe(false);
    const p = resting();
    const r = await fnoFillOrder({ state: p.account, version: 1 }, p.orders, settings, now, () => null, {
      commit: async () => { throw new Error('Should not commit'); },
    });
    expect(r.result.account.positions).toHaveLength(0);
    expect(r.result.account.blocked).toBe(p.account.blocked);
  });
  it('fills at the shared server premium and reconciles locks without an app', async () => {
    const p = resting();
    const later = now + 60_000;
    const r = await fnoFillOrder({ state: p.account, version: 1 }, p.orders, settings, later, () => market(23700, later), { commit: async () => 2 });
    expect(r.result.orders[0].executed_price).toBe(priceLeg(leg, inst, expiry, market(23700, later)));
    expect(r.result.orders[0].status).toBe('filled');
    expect(r.result.account.positions).toHaveLength(1);
    expect(r.result.account.blocked).toBe(0);
  });
  it('concurrent app and scheduler commits admit only one fill and event', async () => {
    const p = resting();
    let version = 1, commits = 0;
    const repository = { commit: async (expected: number) => {
      if (expected !== version) return null;
      commits++; return ++version;
    } };
    const execute = () => fnoFillOrder({ state: p.account, version: 1 }, p.orders, settings, now + 60_000, () => market(23700, now + 60_000), repository);
    const result = await Promise.all([execute(), execute()]);
    expect(commits).toBe(1);
    expect(result.filter(r => r.conflict)).toHaveLength(1);
  });
  it('kill switch pauses bracket exits too', async () => {
    const premium = priceLeg(leg, inst, expiry, market(24000));
    const p = placeBracketOrder(createFnoAccount(1_000_000), [], { entryOrderId: crypto.randomUUID(), positionId: crypto.randomUUID(), inst, expiry, leg, stopLoss: premium * 0.8, target: premium * 1.5, market: market(24000) }, ctx(24000));
    const r = await fnoFillOrder({ state: p.account, version: 1 }, p.orders, { ...settings, tradingKill: true }, now + 60_000, () => market(23500, now + 60_000), { commit: async () => { throw new Error('No fills'); } });
    expect(r.result.account.positions).toHaveLength(1);
    expect(r.result.trades).toHaveLength(0);
  });
  it('bracket SL exits once, cancels sibling, releases margin and creates stable push key', async () => {
    const premium = priceLeg(leg, inst, expiry, market(24000));
    const p = placeBracketOrder(createFnoAccount(1_000_000), [], { entryOrderId: crypto.randomUUID(), positionId: crypto.randomUUID(), inst, expiry, leg, stopLoss: premium * 0.8, target: premium * 1.5, market: market(24000) }, ctx(24000));
    const r = await fnoFillOrder({ state: p.account, version: 1 }, p.orders, settings, now + 60_000, () => market(23500, now + 60_000), { commit: async () => 2 });
    expect(r.result.account.positions).toHaveLength(0);
    expect(r.result.account.blocked).toBe(0);
    expect(r.result.trades).toHaveLength(1);
    expect(r.result.orders.find(o => o.order_category === 'target')?.status).toBe('cancelled');
    const event = r.result.events[0];
    expect(orderNotification('test', event).data.dedupe_key).toBe(`fno_filled:${event.orderId}`);
    expect(orderNotification('test', event).server_track).toBe(true);
    const again = await fnoFillOrder({ state: r.result.account, version: 2 }, r.result.orders, settings, now + 120_000, () => market(23500), { commit: async () => { throw new Error('No repeat'); } });
    expect(again.result.events).toHaveLength(0);
  });
});