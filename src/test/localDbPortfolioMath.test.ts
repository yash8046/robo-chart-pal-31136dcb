// Parity test for the on-device portfolioMath port. Runs deterministic
// order sequences through applyMarketBuy / applyMarketSell and asserts
// the balance + positions + charges land where the server RPCs would
// put them. Numbers come from the same formula so any drift between
// local and server breaks here before it breaks a live upgrade sync.

import { describe, expect, it } from 'vitest';
import type { LocalPaperPosition, LocalPortfolioBalance } from '@/lib/localDb/schema';
import { applyMarketBuy, applyMarketSell } from '@/lib/localDb/portfolioMath';

const starterBalance = (cash = 100_000): LocalPortfolioBalance => ({
  user_id: 'test',
  market: 'stock',
  balance: cash,
  locked_balance: 0,
  initial_balance: cash,
  updated_at: new Date(0).toISOString(),
});

describe('on-device portfolioMath — parity with pt_market_buy_v2 / pt_market_sell_v2', () => {
  it('delivery buy locks full cash and opens a long position', () => {
    const res = applyMarketBuy({
      user_id: 'test',
      market: 'stock',
      symbol: 'AXISBANK',
      price: 1_000,
      quantity: 10,
      currency: 'INR',
      product: 'delivery',
      trade_id: 't1',
      position_id: 'p1',
      balance: starterBalance(100_000),
      positions: [],
    });
    expect(res.total).toBe(10_000);
    // Charges for a ₹10k delivery buy per calculateCharges' in_stock
    // branch: brokerage 3 + STT 10 (delivery both sides) + exch 0.30 +
    // sebi 0.01 + stamp 1.50 + GST 0.60 ≈ ₹15.41.
    expect(res.charges).toBeGreaterThan(15);
    expect(res.charges).toBeLessThan(16);
    expect(res.balance.balance).toBeCloseTo(100_000 - 10_000 - res.charges, 2);
    expect(res.mutations.positions_upsert).toHaveLength(1);
    const pos = res.mutations.positions_upsert[0];
    expect(pos.side).toBe('long');
    expect(pos.quantity).toBe(10);
    expect(pos.borrowed_notional).toBe(0);
    expect(pos.collateral).toBe(10_000);
  });

  it('intraday buy blocks 20 % and tracks the other 80 % as borrowed_notional', () => {
    const res = applyMarketBuy({
      user_id: 'test',
      market: 'stock',
      symbol: 'AXISBANK',
      price: 1_000,
      quantity: 10,
      currency: 'INR',
      product: 'intraday',
      trade_id: 't1',
      position_id: 'p1',
      balance: starterBalance(100_000),
      positions: [],
    });
    expect(res.total).toBe(10_000);
    // Intraday: 10k / 5 = 2k debit + charges.
    expect(res.balance.balance).toBeCloseTo(100_000 - 2_000 - res.charges, 2);
    const pos = res.mutations.positions_upsert[0];
    expect(pos.borrowed_notional).toBe(8_000);
    expect(pos.collateral).toBe(2_000);
    expect(pos.margin_settings).toEqual({ stock_leverage: 5, opened_as: 'intraday' });
  });

  it('delivery sell of a held long realises P&L and credits net', () => {
    const openedAt = new Date('2026-01-01').toISOString();
    const held: LocalPaperPosition = {
      id: 'p1',
      user_id: 'test',
      market: 'stock',
      symbol: 'AXISBANK',
      side: 'long',
      entry_price: 1_000,
      quantity: 10,
      current_price: 1_000,
      total_buy_charges: 5,
      currency: 'INR',
      collateral: 10_000,
      borrowed_notional: 0,
      margin_settings: null,
      unpledge_remaining: 0,
      created_at: openedAt,
      updated_at: openedAt,
    };
    const res = applyMarketSell({
      user_id: 'test',
      market: 'stock',
      symbol: 'AXISBANK',
      price: 1_200,
      quantity: 10,
      currency: 'INR',
      product: 'delivery',
      trade_id: 't2',
      position_id: 'p1',
      balance: starterBalance(100_000),
      positions: [held],
    });
    // Realised P&L: (1200 − 1000) × 10 − entry 5 − sell charges
    expect(res.pnl).not.toBeNull();
    expect(res.pnl!).toBeGreaterThan(1_900);
    expect(res.pnl!).toBeLessThan(2_000);
    // Credit = total − charges
    expect(res.net_amount).toBeCloseTo(12_000 - res.charges, 2);
    // Balance went up by the net credit (no short component)
    expect(res.balance.balance).toBeCloseTo(100_000 + res.net_amount, 2);
    expect(res.mutations.positions_delete).toEqual(['p1']);
  });

  it('intraday sell with no holding opens a short at 25 % margin', () => {
    const res = applyMarketSell({
      user_id: 'test',
      market: 'stock',
      symbol: 'AXISBANK',
      price: 1_000,
      quantity: 10,
      currency: 'INR',
      product: 'intraday',
      trade_id: 't3',
      position_id: null,
      balance: starterBalance(100_000),
      positions: [],
    });
    // Short opens: 10 × 1000 × 0.25 = 2500 locked
    expect(res.short_qty).toBe(10);
    expect(res.short_margin).toBe(2_500);
    expect(res.balance.locked_balance).toBe(2_500);
    // Short doesn't credit the proceeds — only debits charges
    expect(res.balance.balance).toBeCloseTo(100_000 - res.charges, 2);
    const shortRow = res.mutations.positions_upsert.find((p) => p.side === 'short');
    expect(shortRow).toBeDefined();
    expect(shortRow!.quantity).toBe(10);
    expect(shortRow!.collateral).toBe(2_500);
  });

  it('delivery sell with insufficient qty throws insufficient_quantity', () => {
    expect(() => applyMarketSell({
      user_id: 'test',
      market: 'stock',
      symbol: 'AXISBANK',
      price: 1_000,
      quantity: 10,
      currency: 'INR',
      product: 'delivery',
      trade_id: 't',
      position_id: null,
      balance: starterBalance(100_000),
      positions: [],
    })).toThrow('insufficient_quantity');
  });

  it('buy covers an open short FIFO, releases collateral + realises P&L', () => {
    const openedAt = new Date('2026-01-01').toISOString();
    const existingShort: LocalPaperPosition = {
      id: 's1',
      user_id: 'test',
      market: 'stock',
      symbol: 'AXISBANK',
      side: 'short',
      entry_price: 1_000,     // shorted at ₹1,000
      quantity: 10,
      current_price: 1_000,
      total_buy_charges: 0,
      currency: 'INR',
      collateral: 2_500,      // 25 % of ₹10,000 notional
      borrowed_notional: 0,
      margin_settings: { opened_as: 'short' },
      unpledge_remaining: 0,
      created_at: openedAt,
      updated_at: openedAt,
    };
    const res = applyMarketBuy({
      user_id: 'test',
      market: 'stock',
      symbol: 'AXISBANK',
      price: 900,              // buy to cover at ₹900 → +₹100 × 10 = ₹1,000 profit
      quantity: 10,
      currency: 'INR',
      product: 'delivery',
      trade_id: 't4',
      position_id: 'ignored',  // all covered → no new long opens
      balance: {
        user_id: 'test', market: 'stock', balance: 100_000, locked_balance: 2_500,
        initial_balance: 100_000, updated_at: new Date(0).toISOString(),
      },
      positions: [existingShort],
    });
    expect(res.cover_qty).toBe(10);
    expect(res.cover_pnl).toBe(1_000);
    expect(res.cover_margin_released).toBe(2_500);
    // Short fully covered → deleted, no new long upserted
    expect(res.mutations.positions_delete).toContain('s1');
    expect(res.mutations.positions_upsert.find((p) => p.side === 'long')).toBeUndefined();
    // Opening the short credited no money, so closing it costs none: only profit and charges move cash.
    expect(res.balance.locked_balance).toBe(0);
    expect(res.balance.balance).toBeCloseTo(100_000 + 1_000 - res.charges, 2);
    expect(res.net_amount).toBeCloseTo(9_000 + res.charges, 2);
  });

  describe('cash after a whole round trip', () => {
    type Order = { side: 'buy' | 'sell'; price: number; quantity: number; product: 'delivery' | 'intraday' };
    const run = (orders: Order[], cash = 100_000, locked = 0) => {
      let balance = { ...starterBalance(cash), locked_balance: locked };
      let positions: LocalPaperPosition[] = [];
      const results = orders.map(({ side, ...o }, i) => {
        const base = { user_id: 'test', market: 'stock' as const, symbol: 'AXISBANK', currency: 'INR' as const, trade_id: `t${i}`, balance, positions, ...o };
        const res = side === 'buy' ? applyMarketBuy({ ...base, position_id: `p${i}` }) : applyMarketSell({ ...base, position_id: null });
        const { positions_upsert, positions_delete } = res.mutations;
        balance = res.balance;
        positions = [...positions.filter((p) => !positions_delete.includes(p.id) && !positions_upsert.some((u) => u.id === p.id)), ...positions_upsert];
        return res;
      });
      return { balance, positions, results, charges: results.reduce((sum, r) => sum + r.charges, 0) };
    };

    it.each([['at a profit', 900, 1_000], ['at a loss', 1_100, -1_000], ['at the same price', 1_000, 0]])('short and cover %s', (_name, price, profit) => {
      const r = run([{ side: 'sell', price: 1_000, quantity: 10, product: 'intraday' }, { side: 'buy', price, quantity: 10, product: 'intraday' }]);
      expect(r.positions).toEqual([]);
      expect(r.balance.locked_balance).toBe(0);
      expect(r.balance.balance).toBeCloseTo(100_000 + profit - r.charges, 1);
    });

    it('covers half of a short and keeps the margin of the rest', () => {
      const r = run([{ side: 'sell', price: 1_000, quantity: 10, product: 'intraday' }, { side: 'buy', price: 900, quantity: 5, product: 'delivery' }]);
      expect(r.positions).toHaveLength(1);
      expect(r.positions[0]).toMatchObject({ side: 'short', quantity: 5, collateral: 1_250 });
      expect(r.balance.locked_balance).toBe(1_250);
      expect(r.balance.balance).toBeCloseTo(100_000 + 500 - r.charges, 1);
    });

    it.each([['delivery' as const, 1], ['intraday' as const, 5]])('covers a short and buys more (%s): only the new shares cost money', (product, leverage) => {
      const r = run([{ side: 'sell', price: 1_000, quantity: 10, product: 'intraday' }, { side: 'buy', price: 900, quantity: 30, product }]);
      const cost = 20 * 900;
      expect(r.positions).toHaveLength(1);
      expect(r.positions[0]).toMatchObject({ side: 'long', quantity: 20, collateral: cost / leverage, borrowed_notional: cost - cost / leverage });
      expect(r.balance.locked_balance).toBe(0);
      expect(r.balance.balance).toBeCloseTo(100_000 + 1_000 - cost / leverage - r.charges, 1);
    });

    it('can always close a short, even when the cash is reserved or a loss uses it up', () => {
      const reserved = run([{ side: 'sell', price: 1_000, quantity: 10, product: 'intraday' }, { side: 'buy', price: 1_000, quantity: 10, product: 'delivery' }], 12_600, 10_000);
      expect(reserved.balance.locked_balance).toBe(10_000);
      expect(reserved.balance.balance).toBeCloseTo(12_600 - reserved.charges, 1);
      const loss = run([{ side: 'sell', price: 1_000, quantity: 10, product: 'intraday' }, { side: 'buy', price: 1_400, quantity: 10, product: 'delivery' }], 2_600);
      expect(loss.positions).toEqual([]);
      expect(loss.balance.balance).toBeCloseTo(2_600 - 4_000 - loss.charges, 1);
    });

    it('new shares still need free cash; released margin and profit count, a loss does not', () => {
      const short: Order = { side: 'sell', price: 1_000, quantity: 10, product: 'intraday' };
      expect(() => run([short, { side: 'buy', price: 900, quantity: 14, product: 'delivery' }], 2_700)).not.toThrow(); // 4 × 900 out of 2,700 + 1,000
      expect(() => run([short, { side: 'buy', price: 900, quantity: 15, product: 'delivery' }], 2_700)).toThrow('insufficient_balance');
      expect(() => run([short, { side: 'buy', price: 1_100, quantity: 12, product: 'delivery' }], 2_700)).toThrow('insufficient_balance');
    });

    it.each([['at the same price', 1_000, 0], ['at a profit', 1_100, 1_000], ['at a loss', 900, -1_000]])('buys on 5× margin and sells %s: the borrowed part is paid back', (_name, price, profit) => {
      const r = run([{ side: 'buy', price: 1_000, quantity: 10, product: 'intraday' }, { side: 'sell', price, quantity: 10, product: 'intraday' }]);
      expect(r.positions).toEqual([]);
      expect(r.balance.balance).toBeCloseTo(100_000 + profit - r.charges, 1);
      expect(r.results[1].net_amount).toBeCloseTo(price * 10 - r.results[1].charges - 8_000, 2);
    });

    it('sells a margin position in two parts, the second also opens a short', () => {
      const r = run([
        { side: 'buy', price: 1_000, quantity: 10, product: 'intraday' },
        { side: 'sell', price: 1_100, quantity: 4, product: 'intraday' },
        { side: 'sell', price: 1_100, quantity: 10, product: 'intraday' },
      ]);
      expect(r.positions).toHaveLength(1);
      expect(r.positions[0]).toMatchObject({ side: 'short', quantity: 4, collateral: 1_100 });
      expect(r.balance.locked_balance).toBe(1_100);
      expect(r.balance.balance).toBeCloseTo(100_000 + 1_000 - r.charges, 1);
    });
  });

  it('throws insufficient_balance when the margin lock would overflow', () => {
    expect(() => applyMarketBuy({
      user_id: 'test',
      market: 'stock',
      symbol: 'AXISBANK',
      price: 1_000_000,
      quantity: 10,
      currency: 'INR',
      product: 'delivery',
      trade_id: 't',
      position_id: 'p',
      balance: starterBalance(100_000),
      positions: [],
    })).toThrow('insufficient_balance');
  });
});
