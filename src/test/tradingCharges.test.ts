import { describe, expect, it } from 'vitest';
import {
  calculateCharges,
  calculateRealizedPnL,
  calculateUnrealizedPnL,
  estimateExitCharges,
  setExitChargeUsdInr,
} from '@/lib/tradingCharges';
import { calculateCharges as serverCharges, setExitChargeUsdInr as setServerUsdInr } from '../../supabase/functions/_shared/tradingCharges';

describe('tradingCharges', () => {
  it('indian delivery buy follows the contract note', () => {
    const c = calculateCharges({ market: 'in_stock', notional: 10_000 });
    expect(c.brokerage).toBeCloseTo(3, 2);
    // STT 10 + exchange 0.30 + SEBI 0.01 + stamp duty 1.50
    expect(c.exchange).toBeCloseTo(11.81, 2);
    expect(c.gst).toBeCloseTo(0.6, 2);
    expect(c.total).toBeCloseTo(15.41, 2);
  });

  it('intraday pays STT on the sell side only', () => {
    const order = { market: 'in_stock', notional: 10_000, product: 'intraday' } as const;
    expect(calculateCharges({ ...order, side: 'buy' }).exchange).toBeCloseTo(0.61, 2);
    expect(calculateCharges({ ...order, side: 'sell' }).exchange).toBeCloseTo(2.81, 2);
  });

  it('app and server charge the same', () => {
    for (const market of ['in_stock', 'us_stock', 'crypto'] as const) for (const mode of ['regular', 'sip'] as const)
      for (const side of ['buy', 'sell'] as const) for (const product of ['delivery', 'intraday'] as const)
        for (const notional of [0, 50, 1_467, 250_000]) {
          const order = { market, mode, side, product, notional };
          expect(calculateCharges(order), JSON.stringify(order)).toEqual(serverCharges(order));
        }
  });

  it('indian stock enforces ₹1 minimum on tiny trades', () => {
    const c = calculateCharges({ market: 'in_stock', notional: 100 });
    expect(c.total).toBeGreaterThanOrEqual(1);
  });

  it('us stock honours USD floor via INR hint', () => {
    setExitChargeUsdInr(85);
    setServerUsdInr(85);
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
    expect(pnl).toBeCloseTo(500 - 2 - estimateExitCharges('in_stock', 5_500), 2);
    expect(estimateExitCharges('in_stock', 5_500)).toBeGreaterThan(5);
  });

  it('estimateExitCharges is non-zero for non-zero notional', () => {
    expect(estimateExitCharges('crypto', 1_000)).toBeGreaterThan(0);
    expect(estimateExitCharges('in_stock', 0)).toBe(0);
  });
});
