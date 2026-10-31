import { describe, it, expect } from 'vitest';
import { sipEligibility, sipPriceRetryAt } from '../../supabase/functions/_shared/sipExecution';
describe('server SIP scheduling', () => {
  it('does not invest a future monthly cycle early', () => {
    expect(sipEligibility({status:'active',next_run_at:'2026-11-24T04:00:00Z'}, Date.parse('2026-11-01T00:00:00Z'))).toBe('scheduled');
    expect(sipEligibility({status:'active',next_run_at:'2026-10-24T04:00:00Z'}, Date.parse('2026-11-01T00:00:00Z'))).toBe('due');
  });
  it('does not execute paused SIPs', () => {
    expect(sipEligibility({status:'paused',next_run_at:'2026-10-24T04:00:00Z'}, Date.parse('2026-11-01T00:00:00Z'))).toBe('inactive');
  });
  it('retries an intraday provider outage ten minutes later, not at a past opening', () => {
    expect(sipPriceRetryAt(Date.parse('2026-11-02T06:00:00Z'),'stock','IN')).toBe('2026-11-02T06:10:00.000Z');
  });
  it('defers closed Indian markets to Monday 9:30 IST', () => {
    expect(sipPriceRetryAt(Date.parse('2026-10-31T22:00:00Z'),'stock','IN')).toBe('2026-11-02T04:00:00.000Z');
  });
  it('retries crypto one hour later even on weekends', () => {
    expect(sipPriceRetryAt(Date.parse('2026-10-31T22:00:00Z'),'crypto','IN')).toBe('2026-10-31T23:00:00.000Z');
  });
});