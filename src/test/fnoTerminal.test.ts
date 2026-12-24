import { describe, expect, it } from 'vitest';
import { amoMarketLimit, compactVolume, perBarVolume, secondsToBarClose, VOLUME_UP } from '@/lib/fno/terminalFormat';
import { findInstrument } from '../../supabase/functions/_shared/options/instruments';
import type { MarketInputs } from '../../supabase/functions/_shared/options/chain';
import { availableCash, createFnoAccount, priceLeg } from '../../supabase/functions/_shared/options/ledger';
import { modifyLimitOrder, placeLimitOrder, runOrderBook } from '../../supabase/functions/_shared/options/orders';
import type { LegSpec } from '../../supabase/functions/_shared/options/strategy';

const NIFTY = findInstrument('NIFTY')!;
const expiry = '2026-11-17';
const inSession = Date.parse('2026-11-03T10:00:00+05:30');
const evening = Date.parse('2026-11-03T18:00:00+05:30');
const nextOpen = Date.parse('2026-11-04T09:16:00+05:30');
const mkt = (spot: number, nowMs: number): MarketInputs => ({ spot, prevClose: null, iv: 0.14, nowMs });
const ctx = (spot: number, nowMs: number) => ({ nowMs, market: () => mkt(spot, nowMs), marginPct: 0.12 });
const call: LegSpec = { kind: 'option', optionType: 'CE', strike: 24000, side: 'buy', lots: 1 };

describe('terminal volume', () => {
  it('reads as a count, never money', () => {
    expect(compactVolume(22750)).toBe('22.75 K');
    expect(compactVolume(26000)).toBe('26 K');
    expect(compactVolume(123456)).toBe('1.23 L');
    expect(compactVolume(null)).toBe('—');
  });
  it('turns the running day total into per-candle volume and resets each session', () => {
    expect(perBarVolume([{ volume: 100 }, { volume: 250 }, { volume: 40 }, { volume: 90 }])).toEqual([100, 150, 40, 50]);
  });
  it('uses a colour format the chart library can parse', () => {
    expect(VOLUME_UP).toMatch(/^rgba\(/);
  });
  it('counts down inside the current candle', () => {
    expect(secondsToBarClose(1000, 300, 1000)).toBe(300);
    expect(secondsToBarClose(1000, 300, 1193)).toBe(107);
    expect(secondsToBarClose(1000, 300, 1693)).toBe(207);
  });
});

describe('after-hours market orders', () => {
  for (const [name, leg, spotAtOpen] of [
    ['futures buy after a gap up', { kind: 'future', side: 'buy', lots: 1 }, 24500],
    ['futures sell after a gap down', { kind: 'future', side: 'sell', lots: 1 }, 23500],
    ['option buy after a rise', { ...call }, 24060],
    ['option sell after a fall', { ...call, side: 'sell' }, 23600],
  ] as Array<[string, LegSpec, number]>) {
    it(`fill at the opening price: ${name}`, () => {
      const ltp = priceLeg(leg, NIFTY, expiry, mkt(24000, evening));
      const limitPrice = amoMarketLimit(leg.side, leg.kind, ltp, NIFTY.tickSize);
      const placed = placeLimitOrder(createFnoAccount(5_000_000), [], { id: 'a', inst: NIFTY, expiry, leg, limitPrice, timeInForce: 'DAY', market: mkt(24000, evening) }, ctx(24000, evening));
      expect(placed.orders[0].status).toBe('pending');
      const open = runOrderBook(placed.account, placed.orders, ctx(spotAtOpen, nextOpen));
      expect(open.orders[0].status).toBe('filled');
      expect(open.orders[0].executed_price).toBe(priceLeg(leg, NIFTY, expiry, mkt(spotAtOpen, nextOpen)));
      expect(open.orders[0].locked_amount).toBe(0);
      expect(open.account.positions).toHaveLength(1);
    });
  }
});

describe('moving a limit order', () => {
  const start = () => placeLimitOrder(createFnoAccount(1_000_000), [], { id: 'a', inst: NIFTY, expiry, leg: call, limitPrice: 50, timeInForce: 'DAY', market: mkt(24000, inSession) }, ctx(24000, inSession));
  it('re-locks funds for the new price', () => {
    const p = start();
    const moved = modifyLimitOrder(p.account, p.orders, 'a', 60, NIFTY, mkt(24000, inSession), ctx(24000, inSession));
    expect(moved.orders[0]).toMatchObject({ limit_price: 60, status: 'open' });
    expect(moved.account.blocked).toBe(moved.orders[0].locked_amount);
    expect(moved.account.blocked).toBeGreaterThan(p.account.blocked);
  });
  it('fills straight away when the new price is marketable', () => {
    const p = start();
    const moved = modifyLimitOrder(p.account, p.orders, 'a', 5000, NIFTY, mkt(24000, inSession), ctx(24000, inSession));
    expect(moved.orders[0].status).toBe('filled');
    expect(moved.orders[0].locked_amount).toBe(0);
    expect(moved.account.positions).toHaveLength(1);
  });
  it('refuses closed orders and prices the account cannot cover', () => {
    const p = start();
    expect(() => modifyLimitOrder(p.account, [{ ...p.orders[0], status: 'cancelled' }], 'a', 60, NIFTY, mkt(24000, inSession), ctx(24000, inSession))).toThrow(/no longer open/);
    expect(() => modifyLimitOrder(p.account, p.orders, 'a', 900_000, NIFTY, mkt(24000, inSession), ctx(24000, inSession))).toThrow(/Not enough/);
    expect(availableCash(p.account)).toBeGreaterThan(0);
  });
});
