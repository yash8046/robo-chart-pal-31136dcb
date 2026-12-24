import { describe, expect, it } from 'vitest';
import { bsPrice, greeks, impliedVol } from '../../supabase/functions/_shared/options/math';
import { findInstrument, isFnoMarketOpen, listExpiries } from '../../supabase/functions/_shared/options/instruments';
import { analyticalProvider, type MarketInputs } from '../../supabase/functions/_shared/options/chain';
import { analyzeStrategy, buildTemplate, type PricedLeg } from '../../supabase/functions/_shared/options/strategy';
import { availableCash, closeFnoPosition, createFnoAccount, openFnoPosition, priceLeg, requiredMargin, settlementPrices, type FnoLeg } from '../../supabase/functions/_shared/options/ledger';

const NIFTY = findInstrument('NIFTY')!;
const BANKNIFTY = findInstrument('BANKNIFTY')!;
const now = Date.parse('2026-10-27T05:00:00Z'); // Tue 10:30 IST
const market: MarketInputs = { spot: 23000, prevClose: 22900, iv: 0.15, nowMs: now };

describe('Black-Scholes core', () => {
  it('satisfies put-call parity', () => {
    const S = 23000, K = 23200, T = 30 / 365, r = 0.065, v = 0.18;
    expect(bsPrice('CE', S, K, T, r, v) - bsPrice('PE', S, K, T, r, v)).toBeCloseTo(S - K * Math.exp(-r * T), 3);
  });
  it('recovers implied volatility from a price', () => {
    const p = bsPrice('PE', 23000, 22800, 0.05, 0.065, 0.21);
    expect(impliedVol('PE', p, 23000, 22800, 0.05, 0.065)).toBeCloseTo(0.21, 4);
  });
  it('gives call delta between 0 and 1 and put delta = call delta − 1', () => {
    const c = greeks('CE', 23000, 23000, 0.05, 0.065, 0.15), p = greeks('PE', 23000, 23000, 0.05, 0.065, 0.15);
    expect(c.delta).toBeGreaterThan(0.5); expect(c.delta).toBeLessThan(0.6);
    expect(p.delta).toBeCloseTo(c.delta - 1, 6);
    expect(c.theta).toBeLessThan(0);
  });
});

describe('expiry calendar', () => {
  it('lists NIFTY weekly Tuesdays and BANKNIFTY monthly last Tuesdays only (holidays move earlier)', () => {
    // 10 Nov 2026 (Diwali Balipratipada) → Mon 9 Nov; 24 Nov 2026 (Guru Nanak Jayanti) → Mon 23 Nov.
    expect(listExpiries(NIFTY, now).slice(0, 3)).toEqual(['2026-10-27', '2026-11-03', '2026-11-09']);
    expect(listExpiries(BANKNIFTY, now)).toEqual(['2026-10-27', '2026-11-23', '2026-12-29']);
  });
  it('drops an expiry after 15:30 IST on expiry day', () => {
    expect(listExpiries(NIFTY, Date.parse('2026-10-27T10:05:00Z'))[0]).toBe('2026-11-03');
  });
  it('moves a holiday expiry to the previous trading day (31 Mar 2026 Mahavir Jayanti)', () => {
    expect(listExpiries(BANKNIFTY, Date.parse('2026-03-10T05:00:00Z'))[0]).toBe('2026-03-30');
  });
  it('treats derivatives session as 09:15–15:30 IST on trading days', () => {
    expect(isFnoMarketOpen(Date.parse('2026-10-27T03:44:00Z'))).toBe(false);
    expect(isFnoMarketOpen(Date.parse('2026-10-27T03:45:00Z'))).toBe(true);
    expect(isFnoMarketOpen(Date.parse('2026-10-31T05:00:00Z'))).toBe(false); // Saturday
  });
});

describe('analytical chain', () => {
  it('marks ATM and ITM sides correctly', () => {
    const rows = analyticalProvider.computeChain(NIFTY, '2026-11-03', market, 3);
    expect(rows.map(r => r.strike)).toEqual([22850, 22900, 22950, 23000, 23050, 23100, 23150]);
    const atm = rows.find(r => r.strike === 23000)!;
    expect(atm.ce.moneyness).toBe('ATM');
    expect(rows[0].ce.moneyness).toBe('ITM');
    expect(rows[0].pe.moneyness).toBe('OTM');
  });
});

describe('strategy analysis', () => {
  const priced = (name: Parameters<typeof buildTemplate>[0]): PricedLeg[] => buildTemplate(name, 23000, 50).map(l => ({ ...l, entryPrice: priceLeg(l, NIFTY, '2026-11-03', market) }));
  it('iron condor max loss = wing width × units − credit, max profit = credit', () => {
    const legs = priced('Iron Condor');
    const a = analyzeStrategy(legs, 65, '2026-11-03', market);
    expect(a.netPremium).toBeGreaterThan(0);
    expect(a.maxProfit).toBeCloseTo(a.netPremium, 2);
    expect(a.maxLoss).toBeCloseTo(100 * 65 - a.netPremium, 2);
    expect(a.breakevens).toHaveLength(2);
  });
  it('flags unlimited loss for a short call and unlimited profit for a long call', () => {
    expect(analyzeStrategy(priced('Short Call'), 65, '2026-11-03', market).maxLoss).toBeNull();
    expect(analyzeStrategy(priced('Long Call'), 65, '2026-11-03', market).maxProfit).toBeNull();
  });
  it('caps defined-risk margin at the structure maximum loss', () => {
    const legs = priced('Iron Condor');
    const m = requiredMargin(legs, 65, '2026-11-03', market);
    expect(m).toBeCloseTo(analyzeStrategy(legs, 65, '2026-11-03', market).maxLoss!, 1);
    // Index default margin is 0.114 (tuned to Groww/ZS at lot 65 — see ledger.ts).
    expect(requiredMargin(priced('Short Put'), 65, '2026-11-03', market)).toBeCloseTo(23000 * 65 * 0.114, 0);
  });
});

describe('practice ledger', () => {
  const leg = (over: Partial<FnoLeg>): FnoLeg => ({ id: 'l1', kind: 'option', optionType: 'CE', strike: 23000, side: 'buy', lots: 1, entryPrice: 200, ...over });
  it('debits premium + charges on buy and realizes net P&L on square-off', () => {
    const opened = openFnoPosition(createFnoAccount(1_000_000), { id: 'p1', inst: NIFTY, expiry: '2026-11-03', legs: [leg({})], market });
    expect(opened.cash).toBeCloseTo(1_000_000 - 200 * 65 - opened.positions[0].entryCharges, 2);
    const closed = closeFnoPosition(opened, 'p1', [250], 'square_off', now + 1000);
    const h = closed.history[0];
    expect(h.realized).toBeCloseTo(50 * 65 - h.entryCharges - h.exitCharges, 2);
    expect(closed.cash).toBeCloseTo(1_000_000 + h.realized, 2);
    expect(closed.blocked).toBe(0);
  });
  it('blocks margin on a short option and rejects when funds are insufficient', () => {
    const opened = openFnoPosition(createFnoAccount(1_000_000), { id: 'p1', inst: NIFTY, expiry: '2026-11-03', legs: [leg({ side: 'sell' })], market });
    expect(opened.blocked).toBeCloseTo(23000 * 65 * 0.114, 0);
    expect(() => openFnoPosition(createFnoAccount(50_000), { id: 'p1', inst: NIFTY, expiry: '2026-11-03', legs: [leg({ side: 'sell' })], market })).toThrow(/Not enough/);
  });
  it('settles options at intrinsic value on expiry', () => {
    const opened = openFnoPosition(createFnoAccount(1_000_000), { id: 'p1', inst: NIFTY, expiry: '2026-11-03', legs: [leg({}), leg({ id: 'l2', optionType: 'PE' })], market });
    expect(settlementPrices(opened.positions[0], 23120)).toEqual([120, 0]);
    expect(availableCash(closeFnoPosition(opened, 'p1', [120, 0], 'expiry', now))).toBeLessThan(1_000_000);
  });
});
