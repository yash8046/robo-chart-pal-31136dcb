import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import fixture from '../../../supabase/functions/_shared/apple-payments.fixture.json';
import { calls, db, ENV, inDays, loadFunction, post, resetBackend } from './fakeBackend';

vi.mock('https://esm.sh/@supabase/supabase-js@2.49.1', async () => (await import('./fakeBackend')).supabaseModule);

// Only Apple can sign with its own root, so the notification tests replace the
// signature check and Apple's answers. The check itself is tested below.
const apple = vi.hoisted(() => ({ signed: true, live: null as unknown, process: vi.fn() }));
vi.mock('../../../supabase/functions/_shared/apple-payments.ts', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  verifyAppleJws: async () => apple.signed,
  lookupAppleSubscription: async () => { if (apple.live instanceof Error) throw apple.live; return apple.live; },
  verifyAndProcessApplePurchase: apple.process,
}));

const ME = '11111111-1111-4111-8111-111111111111';
const b64url = (value: Uint8Array | string) => Buffer.from(value).toString('base64url');
const jws = (payload: unknown) => `h.${b64url(JSON.stringify(payload))}.s`;

describe('App Store notifications', () => {
  let handler: (req: Request) => Promise<Response>;
  beforeAll(async () => { handler = await loadFunction('apple-notifications'); });
  beforeEach(() => {
    resetBackend();
    db.tables.profiles = [{ id: ME }];
    apple.signed = true;
    apple.live = { status: 1, autoRenew: true, transaction: { productId: 'algo_299', expiresDate: inDays(20).getTime() } };
    apple.process.mockReset().mockResolvedValue({ success: true, credits_added: 100 });
  });

  const plan = { transactionId: 'tx1', originalTransactionId: 'orig1', type: 'Auto-Renewable Subscription', productId: 'algo_299', appAccountToken: ME };
  const pack = { transactionId: 'tx2', originalTransactionId: 'tx2', type: 'Consumable', productId: 'credits_60', appAccountToken: ME };
  const notify = async (notificationType: string, transaction: unknown, bundleId = ENV.APPLE_BUNDLE_ID) =>
    (await handler(post({ signedPayload: jws({ notificationType, data: { bundleId, signedTransactionInfo: jws(transaction) } }) }))).status;

  it('refuses a message Apple did not sign, or for another app', async () => {
    expect(await notify('DID_RENEW', plan, 'com.other.app')).toBe(401);
    apple.signed = false;
    expect(await notify('DID_RENEW', plan)).toBe(401);
    expect(apple.process).not.toHaveBeenCalled();
  });

  it('credits a renewal to the account in the transaction', async () => {
    expect(await notify('DID_RENEW', plan)).toBe(200);
    expect(apple.process).toHaveBeenCalledWith({ userId: ME, transactionId: 'tx1', source: 'notification' });
  });

  it('ends a refunded plan at the time of the refund', async () => {
    const refundedAt = inDays(0).getTime();
    apple.live = { status: 1, autoRenew: true, transaction: { productId: 'algo_299', expiresDate: inDays(20).getTime(), revocationDate: refundedAt } };
    db.tables.apple_purchases = [{ transaction_id: 'tx1', purchase_state: 'verified' }];
    expect(await notify('REFUND', plan)).toBe(200);
    expect(db.tables.apple_purchases[0].purchase_state).toBe('refunded');
    expect(calls('sync_apple_subscription_state')[0]).toMatchObject({ _original_transaction_id: 'orig1', _status: 'revoked', _expires_at: new Date(refundedAt).toISOString() });
  });

  it('takes a refunded pack back', async () => {
    expect(await notify('REFUND', pack)).toBe(200);
    expect(calls('reverse_topup_purchase')).toMatchObject([{ _purchase_token: 'apple:tx2' }]);
  });

  it('keeps access during the grace period until the date Apple gives', async () => {
    const graceEnd = inDays(6).getTime();
    apple.live = { status: 4, autoRenew: true, gracePeriodExpiresDate: graceEnd, transaction: { productId: 'algo_299', expiresDate: inDays(-1).getTime() } };
    await notify('DID_FAIL_TO_RENEW', plan);
    expect(calls('sync_apple_subscription_state')[0]).toMatchObject({ _status: 'grace', _expires_at: new Date(graceEnd).toISOString() });
  });

  it.each([
    ['Apple cannot be asked', () => { apple.live = new Error('down'); }, 'EXPIRED'],
    ['the database fails', () => { db.rpc.sync_apple_subscription_state = () => ({ data: null, error: { message: 'connection lost' } }); }, 'EXPIRED'],
    ['a renewal could not be credited', () => { apple.process.mockResolvedValue({ success: false, retryable: true }); }, 'DID_RENEW'],
  ])('asks Apple to send again when %s', async (_name, fail, type) => {
    fail();
    expect(await notify(type, plan)).toBe(500);
  });
});

describe('App Store signature check', () => {
  type Module = {
    verifyAppleJws(jws: string): Promise<boolean>;
    verifyJwsAgainstRoot(jws: string, rootSpkiSha256: string): Promise<boolean>;
    parseCertificate(der: Uint8Array): { sigHash: string; spki: BufferSource };
    canonicalAppleTopUp(productId: string): string | null;
    APPLE_ROOT_G3_SPKI_SHA256: string;
  };
  let real: Module;
  beforeAll(async () => { real = await vi.importActual('../../../supabase/functions/_shared/apple-payments.ts'); });

  // The fixture is a throwaway certificate chain without real trust, plus Apple's public root.
  const sign = async (payload: unknown, x5c: string[] = fixture.x5c) => {
    const der = Buffer.from(fixture.leafPkcs8Pem.replace(/-----[A-Z ]+-----|\s/g, ''), 'base64');
    const key = await crypto.subtle.importKey('pkcs8', der, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
    const body = `${b64url(JSON.stringify({ alg: 'ES256', x5c }))}.${b64url(JSON.stringify(payload))}`;
    return `${body}.${b64url(new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(body))))}`;
  };

  it("reads Apple's real root certificate and matches the pinned key", async () => {
    const certificate = real.parseCertificate(new Uint8Array(Buffer.from(fixture.appleRootG3Der, 'base64')));
    expect(certificate.sigHash).toBe('SHA-384');
    expect(Buffer.from(await crypto.subtle.digest('SHA-256', certificate.spki)).toString('hex')).toBe(real.APPLE_ROOT_G3_SPKI_SHA256);
  });

  it('accepts a complete chain and refuses a changed payload', async () => {
    const good = await sign({ transactionId: '1', productId: 'credits_25' });
    expect(await real.verifyJwsAgainstRoot(good, fixture.rootSpkiSha256)).toBe(true);
    const [head, , signature] = good.split('.');
    expect(await real.verifyJwsAgainstRoot(`${head}.${b64url(JSON.stringify({ transactionId: '1', productId: 'credits_150' }))}.${signature}`, fixture.rootSpkiSha256)).toBe(false);
  });

  it('refuses a broken chain and any root that is not from Apple', async () => {
    const [leaf, , root] = fixture.x5c;
    expect(await real.verifyJwsAgainstRoot(await sign({ transactionId: '1' }, [leaf, root, root]), fixture.rootSpkiSha256)).toBe(false);
    expect(await real.verifyAppleJws(await sign({ transactionId: '1' }))).toBe(false);
  });

  it('knows only our credit packs', () => {
    expect(['credits_25', 'algo_credits_60', 'credits_9999'].map(real.canonicalAppleTopUp)).toEqual(['credits_25', 'credits_60', null]);
  });
});
