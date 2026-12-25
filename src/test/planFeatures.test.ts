import { describe, expect, it } from 'vitest';
import { planAdds, planFeatures } from '@/lib/planFeatures';

const labels = (plan: Parameters<typeof planFeatures>[0]) => planFeatures(plan).map(f => f.label);

describe('what each plan says it includes', () => {
  it('Basic has limit orders, SIP and GTT', () => {
    expect(planFeatures('starter_plus').map(f => f.key)).toEqual(expect.arrayContaining(['limit', 'sip', 'gtt']));
    expect(labels('starter_plus')).toContain('Up to 10 SIPs');
  });
  it('the 12× faster updates stay with Pro and Elite', () => {
    for (const plan of ['starter', 'starter_plus'] as const) expect(labels(plan).join(' ')).not.toMatch(/12×|no ads|bracket/i);
    for (const plan of ['trader', 'pro'] as const) expect(labels(plan).join(' ')).toMatch(/12× faster/);
  });
  it('credits match what the server grants', () => {
    expect(labels('starter').join(' ')).not.toMatch(/credits/);
    expect([labels('starter_plus')[0], labels('trader')[0], labels('pro')[0]]).toEqual(['20 AI credits a month', '100 AI credits a month', '250 AI credits a month']);
  });
  it('a higher plan never loses a feature, and lists only what it adds', () => {
    const order = ['starter', 'starter_plus', 'trader', 'pro'] as const;
    for (let i = 1; i < order.length; i++) {
      const keys = planFeatures(order[i]).map(f => f.key);
      for (const f of planFeatures(order[i - 1])) expect(keys).toContain(f.key);
      expect(planAdds(order[i]).length).toBeGreaterThan(0);
      for (const f of planAdds(order[i])) expect(labels(order[i - 1])).not.toContain(f.label);
    }
  });
});
