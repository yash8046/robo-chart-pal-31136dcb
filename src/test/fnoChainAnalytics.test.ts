import { describe, expect, it } from 'vitest';
import { chainAnalytics } from '@/lib/fno/chainAnalytics';

const row = (strike: number, ceOi: number, peOi: number, atm = false) => ({ strike, ce: { oi: ceOi, moneyness: atm ? 'ATM' : 'OTM' }, pe: { oi: peOi, moneyness: atm ? 'ATM' : 'OTM' } }) as never;

describe('chainAnalytics', () => {
  it('computes PCR as put OI over call OI and finds the ATM strike', () => {
    const a = chainAnalytics([row(100, 10, 30), row(110, 30, 10, true)]);
    expect(a.pcr).toBe(1);
    expect(a.atm).toBe(110);
  });
  it('picks the max-pain strike that minimises writer payout', () => {
    expect(chainAnalytics([row(90, 0, 100), row(100, 50, 50), row(110, 100, 0)]).maxPain).toBe(100);
  });
  it('reports no PCR or max pain without OI', () => {
    const a = chainAnalytics([row(100, 0, 0)]);
    expect(a.pcr).toBeNull(); expect(a.maxPain).toBeNull();
  });
});
