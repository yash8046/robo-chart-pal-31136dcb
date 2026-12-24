import { describe, expect, it } from 'vitest';
import {
  GooglePlayApiError, isDefinitiveGoogleRejection, isTemporaryGoogleError, maskToken, playAccountId,
  productStanding, resolveVerifiedSubscription, subscriptionStanding, verifiedQuantity,
} from '../../../supabase/functions/_shared/payments/googlePlayPolicy';
import { oidcClaimsAccepted } from '../../../supabase/functions/_shared/auth/googleOidc';

const NOW = Date.parse('2026-12-23T12:00:00Z');
const later = '2027-01-23T12:00:00Z';
const earlier = '2026-12-01T12:00:00Z';

describe('Google Play product resolution', () => {
  it('never upgrades a cheap token to the plan the client claims', () => {
    const result = resolveVerifiedSubscription({ lineItems: [{ productId: 'algo_99', expiryTime: later }] }, 'algo_499');
    expect(result?.plan.plan).toBe('starter_plus');
  });

  it('uses the claim only to choose between items Google returned', () => {
    const verified = { lineItems: [{ productId: 'algo_499', expiryTime: later }, { productId: 'algo_299', expiryTime: earlier }] };
    expect(resolveVerifiedSubscription(verified, 'algo_299')?.productId).toBe('algo_299');
    expect(resolveVerifiedSubscription(verified, null)?.productId).toBe('algo_499');
  });

  it('grants nothing for unknown or missing products', () => {
    expect(resolveVerifiedSubscription({ lineItems: [{ productId: 'other_app' }] }, 'algo_499')).toBeNull();
    expect(resolveVerifiedSubscription({}, 'algo_499')).toBeNull();
  });

  it('reads the quantity from Google and rejects nonsense', () => {
    expect(verifiedQuantity({})).toBe(1);
    expect(verifiedQuantity({ quantity: 3 })).toBe(3);
    for (const quantity of [0, -1, 1.5, 1000, 'x']) expect(() => verifiedQuantity({ quantity })).toThrow();
  });
});

describe('Google Play states', () => {
  it.each([
    ['SUBSCRIPTION_STATE_ACTIVE', later, 'entitled'],
    ['SUBSCRIPTION_STATE_ACTIVE', earlier, 'ended'],
    ['SUBSCRIPTION_STATE_IN_GRACE_PERIOD', later, 'entitled'],
    ['SUBSCRIPTION_STATE_CANCELED', later, 'entitled'],
    ['SUBSCRIPTION_STATE_CANCELED', earlier, 'ended'],
    ['SUBSCRIPTION_STATE_EXPIRED', earlier, 'ended'],
    ['SUBSCRIPTION_STATE_ON_HOLD', later, 'waiting'],
    ['SUBSCRIPTION_STATE_PAUSED', later, 'waiting'],
    ['SUBSCRIPTION_STATE_PENDING', null, 'waiting'],
  ])('%s with expiry %s is %s', (state, expiry, standing) => {
    expect(subscriptionStanding(state, expiry, NOW)).toBe(standing);
  });

  it('separates purchased, pending and cancelled packs', () => {
    expect(productStanding({ purchaseState: 0 })).toBe('purchased');
    expect(productStanding({ purchaseState: 1 })).toBe('cancelled');
    expect(productStanding({ purchaseState: 2 })).toBe('pending');
    expect(productStanding({})).toBe('cancelled');
  });
});

describe('Google Play errors and identity', () => {
  it('retries outages but not rejected tokens', () => {
    expect(isDefinitiveGoogleRejection(new GooglePlayApiError('subscriptionsv2', 410))).toBe(true);
    expect(isDefinitiveGoogleRejection(new GooglePlayApiError('auth', 400))).toBe(false);
    expect(isTemporaryGoogleError(new GooglePlayApiError('subscriptionsv2', 503))).toBe(true);
    expect(isTemporaryGoogleError(new GooglePlayApiError('subscriptionsv2', 404))).toBe(false);
    expect(isTemporaryGoogleError(new TypeError('fetch failed'))).toBe(true);
    expect(isTemporaryGoogleError(new Error('Invalid purchase quantity'))).toBe(false);
  });

  it('accepts only a real account id from the purchase', () => {
    const id = '8D6E1C1A-1111-4222-8333-123456789ABC';
    expect(playAccountId('subs', { externalAccountIdentifiers: { obfuscatedExternalAccountId: id } })).toBe(id.toLowerCase());
    expect(playAccountId('inapp', { obfuscatedExternalAccountId: 'qty_3' })).toBeNull();
    expect(playAccountId('inapp', {})).toBeNull();
  });

  it('never logs a whole purchase token', () => {
    expect(maskToken('abcdefghijklmnop')).toBe('abcdef…(16)');
  });
});

describe('Pub/Sub sender check', () => {
  const expected = { audience: 'https://api.example/payment-webhook', email: 'push@example.iam.gserviceaccount.com' };
  const good = { iss: 'https://accounts.google.com', aud: expected.audience, email: expected.email, email_verified: true, iat: NOW / 1000 - 10, exp: NOW / 1000 + 600 };

  it('accepts a matching token', () => expect(oidcClaimsAccepted(good, expected, NOW)).toBe(true));
  it.each([
    ['another issuer', { iss: 'https://evil.example' }],
    ['another audience', { aud: 'https://other.example' }],
    ['another service account', { email: 'x@example.com' }],
    ['an unverified email', { email_verified: false }],
    ['an expired token', { exp: NOW / 1000 - 3600 }],
    ['a missing expiry', { exp: undefined }],
  ])('rejects %s', (_name, patch) => expect(oidcClaimsAccepted({ ...good, ...patch }, expected, NOW)).toBe(false));
  it('rejects everything while unconfigured', () => {
    expect(oidcClaimsAccepted({ ...good, aud: '', email: '' }, { audience: '', email: '' }, NOW)).toBe(false);
  });
});
