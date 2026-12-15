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
    // Lock released, balance credited the cover P&L minus charges
    expect(res.balance.locked_balance).toBe(0);
    expect(res.balance.balance).toBeCloseTo(100_000 - 9_000 - res.charges + 2_500 + 1_000, 2);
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
