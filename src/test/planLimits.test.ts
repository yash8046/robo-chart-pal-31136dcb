import { describe, it, expect } from 'vitest';
import { PLAN_LIMITS } from '@/hooks/useSubscription';

describe('plan limits', () => {
  it('Free plan has 7-day trade history only', () => {
    expect(PLAN_LIMITS.starter.fullHistory).toBe(false);
  });
  it('paid plans have full trade history', () => {
    expect(PLAN_LIMITS.starter_plus.fullHistory).toBe(true);
    expect(PLAN_LIMITS.trader.fullHistory).toBe(true);
    expect(PLAN_LIMITS.pro.fullHistory).toBe(true);
  });
  it('SIP limits match server: Free 5, Basic 10, Pro/Elite unlimited', () => {
    expect(PLAN_LIMITS.starter.maxSips).toBe(5);
    expect(PLAN_LIMITS.starter_plus.maxSips).toBe(10);
    expect(PLAN_LIMITS.trader.maxSips).toBe(Infinity);
    expect(PLAN_LIMITS.pro.maxSips).toBe(Infinity);
  });
});
