import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { calls, db, grants, inDays, loadFunction, post, reply, requests, resetBackend, setRoutes } from './fakeBackend';

vi.mock('https://esm.sh/@supabase/supabase-js@2.49.1', async () => (await import('./fakeBackend')).supabaseModule);
vi.mock('https://esm.sh/@supabase/supabase-js@2.45.4', async () => (await import('./fakeBackend')).supabaseModule);

const ME = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const auth = /oauth2\.googleapis\.com/;
const subscription = (state: string, days: number, extra = {}) => ({
  subscriptionState: `SUBSCRIPTION_STATE_${state}`, startTime: inDays(-1).toISOString(), latestOrderId: 'GPA.1',
  lineItems: [{ productId: 'algo_99', expiryTime: inDays(days).toISOString(), autoRenewingPlan: {} }], ...extra,
});

let verify: (req: Request) => Promise<Response>;
let webhook: (req: Request) => Promise<Response>;
beforeAll(async () => {
  verify = await loadFunction('verify-payment');
  webhook = await loadFunction('payment-webhook');
});
beforeEach(() => {
  resetBackend();
  db.user = { id: ME };
  db.tables.profiles = [{ id: ME }, { id: OTHER }];
  // The retry pauses are real seconds; the test needs only their order.
  vi.stubGlobal('setTimeout', (run: () => void) => { queueMicrotask(run); return 0; });
});

/** Google's answers: sign-in works, `purchase` is what the token lookup returns. */
const google = (purchase: () => Response) => setRoutes([
  [auth, reply({ access_token: 'token' })],
  [/:acknowledge/, reply({})],
  [/androidpublisher/, purchase],
]);
const buy = async (productId: string, productType: 'subs' | 'inapp', purchaseToken = 'token-0001') => {
  const res = await verify(post({ productId, productType, purchaseToken }, { Authorization: 'Bearer session' }));
  return { status: res.status, body: await res.json() };
};

describe('Google Play purchase, checked by verify-payment', () => {
  it('gives the plan Google confirms, not the one the app names, and acknowledges it', async () => {
    google(reply(subscription('ACTIVE', 30)));
    const { body } = await buy('algo_499', 'subs');
    expect(body.success).toBe(true);
    expect(grants()).toHaveLength(1);
    expect(grants()[0]).toMatchObject({ _user_id: ME, _product_id: 'algo_99', _plan: 'starter_plus', _credits: 20 });
    expect(requests.some((url) => url.includes(':acknowledge'))).toBe(true);
  });

  it('gives a credit pack once, however often the app asks', async () => {
    google(reply({ purchaseState: 0, orderId: 'GPA.2' }));
    expect((await buy('credits_60', 'inapp')).body).toMatchObject({ success: true, credits_added: 60 });
    expect((await buy('credits_60', 'inapp')).body).toMatchObject({ success: true, credits_added: 0, alreadyProcessed: true });
  });

  it.each([
    ['a pending pack', 'credits_60', 'inapp', { purchaseState: 2 }],
    ['a pending subscription', 'algo_99', 'subs', { subscriptionState: 'SUBSCRIPTION_STATE_PENDING', lineItems: [{ productId: 'algo_99' }] }],
  ] as const)('keeps %s for later and gives nothing yet', async (_name, product, type, answer) => {
    google(reply(answer));
    expect((await buy(product, type)).body).toMatchObject({ pending: true, status: 'pending_verification' });
    expect(grants()).toHaveLength(0);
    expect(db.tables.google_play_purchases).toMatchObject([{ user_id: ME, purchase_state: 'pending_verification' }]);
  });

  it('keeps the purchase when Google cannot be reached', async () => {
    google(reply('down', 503));
    expect((await buy('algo_99', 'subs')).body).toMatchObject({ pending: true });
    expect(grants()).toHaveLength(0);
    expect(db.tables.google_play_purchases).toHaveLength(1);
  });

  it.each([
    ['a cancelled pack', 'credits_60', 'inapp', { purchaseState: 1 }],
    ['an expired subscription', 'algo_99', 'subs', subscription('EXPIRED', -1)],
    ['a subscription on hold', 'algo_99', 'subs', subscription('ON_HOLD', -1)],
  ] as const)('gives nothing for %s', async (_name, product, type, answer) => {
    google(reply(answer));
    expect((await buy(product, type)).body.success).toBe(false);
    expect(grants()).toHaveLength(0);
  });

  it('refuses a token Google does not know, for good', async () => {
    google(reply('not found', 404));
    const { status, body } = await buy('algo_99', 'subs');
    expect(status).toBe(400);
    expect(body.success).toBe(false);
    expect(grants()).toHaveLength(0);
  });

  it('credits the account that paid when another account sends the token', async () => {
    google(reply(subscription('ACTIVE', 30, { externalAccountIdentifiers: { obfuscatedExternalAccountId: OTHER } })));
    expect((await buy('algo_99', 'subs')).body).toMatchObject({ success: false, status: 'purchase_token_owned_by_other_user' });
    expect(grants().map((grant) => grant._user_id)).toEqual([OTHER]);
  });

  it('needs a signed-in user', async () => {
    db.user = null;
    expect((await buy('algo_99', 'subs')).status).toBe(401);
    expect(requests).toHaveLength(0);
  });
});

describe('Google Play notifications', () => {
  const notify = (message: Record<string, unknown>, token = 'google-hook') =>
    webhook(post({ message: { data: btoa(JSON.stringify({ packageName: 'com.algo.insight', ...message })) } }, { 'x-google-play-webhook-token': token }));
  const subscriptionEvent = (notificationType: number) => ({ subscriptionNotification: { notificationType, purchaseToken: 'token-0001' } });
  const known = (extra = {}) => { db.tables.google_play_purchases = [{ user_id: ME, product_id: 'algo_99', product_type: 'subs', purchase_token: 'token-0001', purchase_state: 'credits_granted', expires_at: inDays(-1).toISOString(), ...extra }]; };

  it('refuses a caller without proof', async () => {
    expect((await notify(subscriptionEvent(2), 'wrong')).status).toBe(401);
    expect(db.calls).toHaveLength(0);
  });

  it('applies a renewal although Google sends no product', async () => {
    known();
    google(reply(subscription('ACTIVE', 30)));
    expect((await notify(subscriptionEvent(2))).status).toBe(200);
    expect(grants()[0]).toMatchObject({ _user_id: ME, _plan: 'starter_plus' });
    expect(calls('mark_google_play_entitlement_state').at(-1)).toMatchObject({ _google_state: 'SUBSCRIPTION_STATE_ACTIVE' });
  });

  it('asks Google to send it again when the state cannot be read', async () => {
    known();
    google(reply('down', 503));
    expect((await notify(subscriptionEvent(2))).status).toBe(503);
    expect(calls('mark_google_play_entitlement_state')).toHaveLength(0);
  });

  it('ends a refunded subscription', async () => {
    known();
    google(reply(subscription('EXPIRED', -1)));
    expect((await notify({ voidedPurchaseNotification: { purchaseToken: 'token-0001' } })).status).toBe(200);
    expect(calls('mark_google_play_entitlement_state')[0]).toMatchObject({ _user_id: ME, _google_state: 'SUBSCRIPTION_STATE_REVOKED' });
  });

  it('takes a refunded pack back, and only once', async () => {
    known({ product_id: 'credits_60', product_type: 'inapp' });
    await notify({ voidedPurchaseNotification: { purchaseToken: 'token-0001' } });
    db.tables.google_play_purchases[0].purchase_state = 'voided';
    await notify({ voidedPurchaseNotification: { purchaseToken: 'token-0001' } });
    expect(calls('reverse_topup_purchase')).toHaveLength(1);
  });

  it('finds the buyer of a purchase the app never reported', async () => {
    google(reply(subscription('ACTIVE', 30, { externalAccountIdentifiers: { obfuscatedExternalAccountId: OTHER } })));
    expect((await notify(subscriptionEvent(4))).status).toBe(200);
    expect(grants().map((grant) => grant._user_id)).toEqual([OTHER]);
  });

  it('stores a purchase nobody can be found for', async () => {
    google(reply(subscription('ACTIVE', 30)));
    expect((await notify(subscriptionEvent(4))).status).toBe(202);
    expect(grants()).toHaveLength(0);
    expect(calls('record_orphan_play_purchase')).toHaveLength(1);
  });

  it('answers the test message', async () => {
    expect(await (await notify({ testNotification: { version: '1.0' } })).json()).toMatchObject({ success: true, test: true });
  });
});
