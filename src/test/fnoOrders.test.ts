import { describe, expect, it } from 'vitest';
import { findInstrument, setFnoInstruments, activeInstruments } from '../../supabase/functions/_shared/options/instruments';
import type { MarketInputs } from '../../supabase/functions/_shared/options/chain';
import { availableCash, createFnoAccount, legCharges, priceLeg } from '../../supabase/functions/_shared/options/ledger';
import { cancelOrder, effectiveExpiryDay, exitTriggered, limitTriggered, placeBracketOrder, placeLimitOrder, runOrderBook, sessionDayFor, validateBracketLevels, type FnoOrder } from '../../supabase/functions/_shared/options/orders';
import { settleAccount } from '../../supabase/functions/_shared/options/settlement';
import { clampMarginPct, clampPollSeconds, holidayRowsToMap, settingsFromFlags } from '../../supabase/functions/_shared/options/settings';
import type { LegSpec } from '../../supabase/functions/_shared/options/strategy';

const NIFTY = findInstrument('NIFTY')!;
const inSession = Date.parse('2026-11-03T10:00:00+05:30'); // Tue, trading day
const expiry = '2026-11-17';
const mkt = (spot: number, nowMs = inSession): MarketInputs => ({ spot, prevClose: null, iv: 0.14, nowMs });
const atmCall: LegSpec = { kind: 'option', optionType: 'CE', strike: 24000, side: 'buy', lots: 1 };
const ctx = (spot: number, nowMs = inSession) => ({ nowMs, market: () => mkt(spot, nowMs), marginPct: 0.12 });

describe('F&O order triggers', () => {
  it('fills buy limits at or below the limit and sell limits at or above', () => {
    expect(limitTriggered('buy', 99.95, 100)).toBe(true);
    expect(limitTriggered('buy', 100.05, 100)).toBe(false);
    expect(limitTriggered('sell', 100, 100)).toBe(true);
    expect(limitTriggered('sell', 99.9, 100)).toBe(false);
  });
  it('inverts bracket exits for short positions', () => {
    expect(exitTriggered('stop_loss', 'buy', 80, 80)).toBe(true);
    expect(exitTriggered('target', 'buy', 150, 150)).toBe(true);
    expect(exitTriggered('stop_loss', 'sell', 120, 120)).toBe(true);
    expect(exitTriggered('target', 'sell', 60, 60)).toBe(true);
    expect(exitTriggered('stop_loss', 'sell', 90, 120)).toBe(false);
  });
  it('requires SL < premium < target for buys and the reverse for sells', () => {
    expect(validateBracketLevels('buy', 100, 80, 140)).toBeNull();
    expect(validateBracketLevels('buy', 100, 120, 140)).not.toBeNull();
    expect(validateBracketLevels('sell', 100, 130, 60)).toBeNull();
    expect(validateBracketLevels('sell', 100, 80, 60)).not.toBeNull();
  });
});

describe('F&O limit orders', () => {
  const account = createFnoAccount(1_000_000);

  it('locks premium × lot size × lots plus charges for a resting buy limit', () => {
    const premium = priceLeg(atmCall, NIFTY, expiry, mkt(24000));
    const limit = Math.floor(premium * 0.5);
    const r = placeLimitOrder(account, [], { id: crypto.randomUUID(), inst: NIFTY, expiry, leg: atmCall, limitPrice: limit, timeInForce: 'DAY', market: mkt(24000) }, ctx(24000));
    const order = r.orders[0];
    expect(order.status).toBe('open');
    expect(order.locked_amount).toBeCloseTo(limit * 65 + legCharges('option', 'buy', limit, 65), 2);
    expect(r.account.blocked).toBeCloseTo(order.locked_amount, 2);
    expect(r.account.positions).toHaveLength(0);
  });

  it('fills when the server premium reaches the limit and releases the lock', () => {
    const premium = priceLeg(atmCall, NIFTY, expiry, mkt(24000));
    const limit = Math.round(premium * 0.7);
    const placed = placeLimitOrder(account, [], { id: crypto.randomUUID(), inst: NIFTY, expiry, leg: atmCall, limitPrice: limit, timeInForce: 'DAY', market: mkt(24000) }, ctx(24000));
    const notYet = runOrderBook(placed.account, placed.orders, ctx(24000, inSession + 60_000));
    expect(notYet.orders[0].status).toBe('open');
    const later = inSession + 120_000;
    const filled = runOrderBook(placed.account, placed.orders, ctx(23700, later));
    const o = filled.orders[0];
    expect(o.status).toBe('filled');
    expect(o.executed_price!).toBeLessThanOrEqual(limit);
    expect(o.executed_price).toBe(priceLeg(atmCall, NIFTY, expiry, mkt(23700, later)));
    expect(filled.account.positions).toHaveLength(1);
    expect(filled.account.blocked).toBe(0);
  });

  it('cancels IOC orders that are not immediately marketable', () => {
    const premium = priceLeg(atmCall, NIFTY, expiry, mkt(24000));
    const r = placeLimitOrder(account, [], { id: crypto.randomUUID(), inst: NIFTY, expiry, leg: atmCall, limitPrice: premium * 0.5, timeInForce: 'IOC', market: mkt(24000) }, ctx(24000));
    expect(r.orders[0].status).toBe('cancelled');
    expect(r.orders[0].cancel_reason).toBe('ioc_not_triggered');
    expect(r.account.blocked).toBe(0);
  });

  it('releases the full lock when a pending order is cancelled', () => {
    const placed = placeLimitOrder(account, [], { id: crypto.randomUUID(), inst: NIFTY, expiry, leg: atmCall, limitPrice: 10, timeInForce: 'DAY', market: mkt(24000) }, ctx(24000));
    const r = cancelOrder(placed.account, placed.orders, placed.orders[0].id, inSession + 1000);
    expect(r.orders[0].status).toBe('cancelled');
    expect(availableCash(r.account)).toBe(1_000_000);
  });

  it('expires DAY orders at the session close and releases the lock', () => {
    const placed = placeLimitOrder(account, [], { id: crypto.randomUUID(), inst: NIFTY, expiry, leg: atmCall, limitPrice: 10, timeInForce: 'DAY', market: mkt(24000) }, ctx(24000));
    const afterClose = Date.parse('2026-11-03T15:41:00+05:30'); // 15:40 until the closing auction of December
    const r = runOrderBook(placed.account, placed.orders, ctx(24000, afterClose));
    expect(r.orders[0].status).toBe('cancelled');
    expect(r.orders[0].cancel_reason).toBe('day_expired');
    expect(r.account.blocked).toBe(0);
  });
});

describe('F&O bracket orders', () => {
  it('squares off at the stop-loss and cancels the target (OCO)', () => {
    const premium = priceLeg(atmCall, NIFTY, expiry, mkt(24000));
    const r = placeBracketOrder(createFnoAccount(1_000_000), [], { entryOrderId: crypto.randomUUID(), positionId: crypto.randomUUID(), inst: NIFTY, expiry, leg: atmCall, stopLoss: premium * 0.8, target: premium * 1.5, market: mkt(24000) }, ctx(24000));
    expect(r.account.positions).toHaveLength(1);
    expect(r.orders.filter(o => o.status === 'open').map(o => o.order_category).sort()).toEqual(['stop_loss', 'target']);
    const hit = runOrderBook(r.account, r.orders, ctx(23500, inSession + 60_000));
    expect(hit.account.positions).toHaveLength(0);
    expect(hit.account.history[0].reason).toBe('stop_loss');
    expect(hit.orders.find(o => o.order_category === 'stop_loss')!.status).toBe('filled');
    expect(hit.orders.find(o => o.order_category === 'target')!.status).toBe('cancelled');
    expect(hit.trades[0].reason).toBe('stop_loss');
  });
});

describe('F&O sessions and holidays', () => {
  it('queues after-close orders to the next trading day, skipping Diwali Balipratipada', () => {
    expect(sessionDayFor(Date.parse('2026-11-09T16:00:00+05:30'))).toBe('2026-11-11');
    expect(sessionDayFor(inSession)).toBe('2026-11-03');
  });
  it('resolves a holiday expiry to the previous trading day', () => {
    expect(effectiveExpiryDay('2026-11-10')).toBe('2026-11-09');
  });
});

describe('F&O expiry settlement', () => {
  it('settles calls at intrinsic value at the expiry close and is idempotent', async () => {
    const day = '2026-11-03';
    const placed = placeBracketOrder(createFnoAccount(1_000_000), [], { entryOrderId: crypto.randomUUID(), positionId: crypto.randomUUID(), inst: NIFTY, expiry: day, leg: atmCall, stopLoss: 1, target: 5000, market: mkt(24000, Date.parse('2026-11-03T09:30:00+05:30')) }, ctx(24000, Date.parse('2026-11-03T09:30:00+05:30')));
    const after = Date.parse('2026-11-03T15:50:00+05:30');
    const first = await settleAccount(placed.account, placed.orders, after, async () => 24150);
    expect(first.settled).toHaveLength(1);
    expect(first.account.history[0].exitPrices[0]).toBe(150);
    expect(first.account.blocked).toBe(0);
    expect(first.trades[0].reason).toBe('expiry_settlement');
    expect(first.changed.filter(o => o.order_category !== 'bracket_entry').every(o => o.status === 'cancelled')).toBe(true);
    const second = await settleAccount(first.account, first.orders.filter((o: FnoOrder) => o.status === 'open' || o.status === 'pending'), after + 3600_000, async () => 24150);
    expect(second.changedAny).toBe(false);
  });
});

describe('F&O admin settings', () => {
  it('clamps poll seconds and margin %', () => {
    expect(clampPollSeconds(0.4)).toBe(0.4);
    expect(clampPollSeconds(0)).toBe(0.1);
    expect(clampPollSeconds(600)).toBe(120);
    expect(clampPollSeconds('30')).toBe(30);
    expect(clampMarginPct(12)).toBeCloseTo(0.12);
    expect(clampMarginPct(90)).toBeCloseTo(0.5);
  });
  it('reads the kill switch and values from flags', () => {
    const s = settingsFromFlags([{ key: 'fno_trading_kill', enabled: true, value: null }, { key: 'fno_margin_pct', enabled: true, value: 15 }]);
    expect(s.tradingKill).toBe(true);
    expect(s.marginPct).toBeCloseTo(0.15);
    expect(s.enabled).toBe(true);
  });
  it('maps NSE full-day holidays only', () => {
    expect(holidayRowsToMap([{ holiday_date: '2026-11-10', exchange: 'NSE', name: 'Diwali', is_full_day: true }, { holiday_date: '2026-11-11', exchange: 'BSE', name: 'x', is_full_day: true }])).toEqual({ '2026-11-10': 'Diwali' });
  });
  it('applies admin lot sizes and hides inactive instruments from new orders', () => {
    setFnoInstruments([{ symbol: 'NIFTY', name: 'Nifty 50', kind: 'index', exchange: 'NSE', underlying_yahoo: '^NSEI', lot_size: 75, strike_step: 50, tick_size: 0.05, expiry_weekday: 2, weekly_expiry: true, iv_factor: 1, fallback_iv: 0.14, is_active: true }, { symbol: 'SENSEX', name: 'BSE Sensex', kind: 'index', exchange: 'BSE', underlying_yahoo: '^BSESN', lot_size: 20, strike_step: 100, tick_size: 0.05, expiry_weekday: 4, weekly_expiry: true, iv_factor: 1, fallback_iv: 0.14, is_active: false }]);
    expect(findInstrument('NIFTY')!.lotSize).toBe(75);
    // Database rows are laid over the built-in list; symbols without a row stay available.
    const active = activeInstruments().map(i => i.symbol);
    expect(active).toContain('NIFTY');
    expect(active).not.toContain('SENSEX');
    setFnoInstruments(null);
    expect(findInstrument('NIFTY')!.lotSize).toBe(65);
  });
});
