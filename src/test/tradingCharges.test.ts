import { describe, expect, it } from 'vitest';
import {
  calculateCharges,
  calculateRealizedPnL,
  calculateUnrealizedPnL,
  estimateExitCharges,
  setExitChargeUsdInr,
} from '@/lib/tradingCharges';

describe('tradingCharges', () => {
  it('indian stock applies brokerage + exchange + GST', () => {
    const c = calculateCharges({ market: 'in_stock', notional: 10_000 });
    // brokerage 3, exchange 2, gst 0.54 → ~5.54
    expect(c.brokerage).toBeCloseTo(3, 2);
    expect(c.exchange).toBeCloseTo(2, 2);
    expect(c.gst).toBeCloseTo(0.54, 2);
    expect(c.total).toBeCloseTo(5.54, 1);
  });

  it('indian stock enforces ₹1 minimum on tiny trades', () => {
    const c = calculateCharges({ market: 'in_stock', notional: 100 });
    expect(c.total).toBeGreaterThanOrEqual(1);
  });

  it('us stock honours USD floor via INR hint', () => {
    setExitChargeUsdInr(85);
    const c = calculateCharges({ market: 'us_stock', notional: 50 });
    // 0.06% of 50 = 0.03; min should be 0.10 USD ≈ ₹8.5
    expect(c.total).toBeGreaterThanOrEqual(8);
  });

  it('crypto adds slippage on top of trading fee', () => {
    const c = calculateCharges({ market: 'crypto', notional: 10_000 });
    // 0.10% + 0.05% = ₹15
    expect(c.total).toBeCloseTo(15, 1);
    expect(c.slippage).toBeCloseTo(5, 1);
  });

  it('SIP charges are lower than regular for the same market', () => {
    const reg = calculateCharges({ market: 'in_stock', notional: 50_000 });
    const sip = calculateCharges({ market: 'in_stock', notional: 50_000, mode: 'sip' });
    expect(sip.total).toBeLessThan(reg.total);
  });

  it('realized P&L subtracts both buy and sell charges', () => {
    const pnl = calculateRealizedPnL({
      quantity: 10,
      avgBuyPrice: 100,
      sellPrice: 110,
      proRataBuyCharges: 3,
      sellCharges: 4,
    });
    // gross 100, minus 7 = 93
    expect(pnl).toBeCloseTo(93, 2);
  });

  it('unrealized P&L bakes in an estimated exit fee', () => {
    const pnl = calculateUnrealizedPnL({
      quantity: 5,
      avgBuyPrice: 1_000,
      currentPrice: 1_100,
      market: 'in_stock',
      buyCharges: 2,
    });
    // gross 500, minus buyCharges 2, minus exit fee on ₹5,500 (~₹3+)
    expect(pnl).toBeLessThan(500);
    expect(pnl).toBeGreaterThan(490);
  });

  it('estimateExitCharges is non-zero for non-zero notional', () => {
    expect(estimateExitCharges('crypto', 1_000)).toBeGreaterThan(0);
    expect(estimateExitCharges('in_stock', 0)).toBe(0);
  });
});
