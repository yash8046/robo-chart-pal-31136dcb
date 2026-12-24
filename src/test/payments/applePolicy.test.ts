import { describe, expect, it } from 'vitest';
import { appleNotificationAction, appleStanding, findAppleSubscription, mapAppleStatus } from '../../../supabase/functions/_shared/payments/applePolicy';

const SUB = 'Auto-Renewable Subscription';
const ends = Date.parse('2027-01-23T12:00:00Z');

describe('App Store notifications', () => {
  it.each([
    ['SUBSCRIBED', 'INITIAL_BUY', SUB, 'credit'],
    ['DID_RENEW', undefined, SUB, 'credit'],
    ['ONE_TIME_CHARGE', undefined, 'Consumable', 'credit'],
    ['DID_CHANGE_RENEWAL_PREF', 'UPGRADE', SUB, 'credit'],
    ['DID_CHANGE_RENEWAL_PREF', 'DOWNGRADE', SUB, 'ignore'],
    ['REFUND', undefined, SUB, 'refund_subscription'],
    ['REFUND', undefined, 'Consumable', 'refund_pack'],
    ['REFUND_REVERSED', undefined, SUB, 'unrefund_subscription'],
    ['REFUND_REVERSED', undefined, 'Consumable', 'ignore'],
    ['EXPIRED', 'VOLUNTARY', SUB, 'sync'],
    ['DID_FAIL_TO_RENEW', 'GRACE_PERIOD', SUB, 'sync'],
    ['TEST', undefined, undefined, 'ignore'],
    ['SOMETHING_NEW', undefined, SUB, 'ignore'],
  ])('%s/%s for %s means %s', (type, subtype, product, action) => {
    expect(appleNotificationAction(type, subtype, product)).toBe(action);
  });
});

describe('App Store standing', () => {
  it('maps every status code and treats unknown ones as expired', () => {
    expect([1, 2, 3, 4, 5, 99].map(mapAppleStatus)).toEqual(['active', 'expired', 'billing_retry', 'grace', 'revoked', 'expired']);
  });

  it('a refund ends access even while the status still says active', () => {
    const revoked = Date.parse('2026-12-23T10:00:00Z');
    expect(appleStanding({ status: 1, transaction: { expiresDate: ends, revocationDate: revoked } }))
      .toEqual({ state: 'revoked', expiresAt: new Date(revoked).toISOString() });
  });

  it('grace access runs to the grace end, not the paid period end', () => {
    const grace = ends + 16 * 86_400_000;
    expect(appleStanding({ status: 4, transaction: { expiresDate: ends }, gracePeriodExpiresDate: grace }).expiresAt).toBe(new Date(grace).toISOString());
    expect(appleStanding({ status: 4, transaction: { expiresDate: ends } }).expiresAt).toBe(new Date(ends).toISOString());
  });

  it('finds the asked subscription among several groups', () => {
    const response = { data: [{ lastTransactions: [{ originalTransactionId: 'a', status: 2 }] }, { lastTransactions: [{ originalTransactionId: 'b', status: 1 }] }] };
    expect(findAppleSubscription(response, 'b')?.status).toBe(1);
    expect(findAppleSubscription(response, 'missing')).toBeNull();
    expect(findAppleSubscription(null, 'b')).toBeNull();
  });
});
