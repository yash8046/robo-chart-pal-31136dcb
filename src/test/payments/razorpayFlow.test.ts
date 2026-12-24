import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { calls, db, ENV, grants, hmac, inDays, loadFunction, post, reply, requests, resetBackend, setRoutes } from './fakeBackend';

vi.mock('https://esm.sh/@supabase/supabase-js@2.49.1', async () => (await import('./fakeBackend')).supabaseModule);
vi.mock('https://esm.sh/@supabase/supabase-js@2.45.4', async () => (await import('./fakeBackend')).supabaseModule);

const ME = '11111111-1111-4111-8111-111111111111';
const seconds = (days: number) => Math.floor(inDays(days).getTime() / 1000);
const order = { id: 'order_1', amount: 9900, status: 'paid', notes: { user_id: ME, product_id: 'credits_60' } };
const payment = { id: 'pay_1', order_id: 'order_1', amount: 9900, currency: 'INR', status: 'captured', amount_refunded: 0 };
const subscription = { id: 'sub_1', status: 'active', plan_id: 'plan_pro', paid_count: 1, current_start: seconds(-1), current_end: seconds(29), notes: { user_id: ME } };

let verify: (req: Request) => Promise<Response>;
let webhook: (req: Request) => Promise<Response>;
beforeAll(async () => {
  verify = await loadFunction('razorpay-verify-payment');
  webhook = await loadFunction('razorpay-webhook');
});
beforeEach(() => {
  resetBackend();
  db.user = { id: ME };
  db.tables.user_subscriptions = [{ user_id: ME, plan: 'starter', razorpay_subscription_id: null }];
});

const confirm = async (body: Record<string, string>, signed: string) => {
  const res = await verify(post({ ...body, razorpay_signature: hmac(ENV.RAZORPAY_KEY_SECRET, signed) }, { Authorization: 'Bearer session' }));
  return { status: res.status, body: await res.json() };
};
const packPaid = (extra = {}, orderExtra = {}) => setRoutes([[/orders\/order_1/, reply({ ...order, ...orderExtra })], [/payments\/pay_1$/, reply({ ...payment, ...extra })]]);
const confirmPack = () => confirm({ razorpay_order_id: 'order_1', razorpay_payment_id: 'pay_1' }, 'order_1|pay_1');
const confirmPlan = () => confirm({ razorpay_subscription_id: 'sub_1', razorpay_payment_id: 'pay_1' }, 'pay_1|sub_1');

describe('website checkout, checked by razorpay-verify-payment', () => {
  it('gives the pack written in the order', async () => {
    packPaid();
    expect((await confirmPack()).body).toMatchObject({ success: true, productId: 'credits_60', creditsAdded: 60 });
    expect(grants()[0]).toMatchObject({ _user_id: ME, _product_id: 'credits_60', _purchase_token: 'pay_1' });
  });

  it('asks nobody and gives nothing when the signature is wrong', async () => {
    const res = await verify(post({ razorpay_order_id: 'order_1', razorpay_payment_id: 'pay_1', razorpay_signature: 'x'.repeat(64) }, { Authorization: 'Bearer session' }));
    expect(res.status).toBe(400);
    expect([requests, grants()]).toEqual([[], []]);
  });

  it('refuses the payment of another customer', async () => {
    packPaid({}, { notes: { ...order.notes, user_id: 'someone-else' } });
    expect((await confirmPack()).status).toBe(403);
    expect(grants()).toHaveLength(0);
  });

  it('collects a payment that is only authorised', async () => {
    setRoutes([[/orders\/order_1/, reply(order)], [/pay_1\/capture/, reply(payment)], [/payments\/pay_1$/, reply({ ...payment, status: 'authorized' })]]);
    expect((await confirmPack()).body.success).toBe(true);
    expect(requests.at(-1)).toContain('/capture');
  });

  it('refuses a failed payment for good', async () => {
    packPaid({ status: 'failed' });
    expect((await confirmPack()).status).toBe(400);
    expect(grants()).toHaveLength(0);
  });

  it('starts a plan after the first charge', async () => {
    setRoutes([[/subscriptions\/sub_1/, reply(subscription)]]);
    expect((await confirmPlan()).body).toMatchObject({ success: true, plan: 'trader', creditsAdded: 100 });
    expect(db.tables.user_subscriptions[0]).toMatchObject({ razorpay_subscription_id: 'sub_1', razorpay_subscription_status: 'active' });
  });

  it('does not take a saved payment method for a payment', async () => {
    setRoutes([[/subscriptions\/sub_1/, reply({ ...subscription, status: 'authenticated', paid_count: 0 })]]);
    expect((await confirmPlan()).status).toBe(202);
    expect(grants()).toHaveLength(0);
  });

  it('can be repeated when Razorpay is down', async () => {
    setRoutes([[/razorpay/, reply('down', 503)]]);
    const { status, body } = await confirmPack();
    expect([status, body.retryable, grants()]).toEqual([502, true, []]);
    expect(JSON.stringify(body)).not.toContain('down');
  });
});

describe('website webhook', () => {
  const send = async (event: string, entities: Record<string, unknown>, id = 'evt_1', secret = ENV.RAZORPAY_WEBHOOK_SECRET) => {
    const raw = JSON.stringify({ event, payload: Object.fromEntries(Object.entries(entities).map(([name, entity]) => [name, { entity }])) });
    const res = await webhook(post(raw, { 'x-razorpay-signature': hmac(secret, raw), 'x-razorpay-event-id': id }));
    return { status: res.status, body: await res.json() };
  };
  const inbox = () => db.tables.billing_provider_events ?? [];

  it('stores nothing without a valid signature', async () => {
    expect((await send('order.paid', { order, payment }, 'evt_1', 'guess')).status).toBe(401);
    expect(inbox()).toHaveLength(0);
  });

  it('gives a pack when the tab was closed after paying', async () => {
    expect((await send('order.paid', { order, payment })).body).toMatchObject({ processed: true });
    expect(grants()).toHaveLength(1);
    expect(inbox()[0].status).toBe('processed');
  });

  it('ignores the same event sent twice', async () => {
    await send('order.paid', { order, payment });
    expect((await send('order.paid', { order, payment })).body).toMatchObject({ duplicate: true });
    expect(grants()).toHaveLength(1);
  });

  it('adds nothing after the checkout already gave the pack', async () => {
    packPaid();
    await confirmPack();
    expect((await send('order.paid', { order, payment })).status).toBe(200);
    expect(new Set(grants().map((grant) => grant._purchase_token))).toEqual(new Set(['pay_1']));
  });

  it('uses one key for a billing period and a new one for the renewal', async () => {
    await send('subscription.charged', { subscription, payment }, 'evt_1');
    await send('subscription.charged', { subscription, payment }, 'evt_2');
    await send('subscription.charged', { subscription: { ...subscription, paid_count: 2, current_start: seconds(29), current_end: seconds(59) }, payment: { ...payment, id: 'pay_2' } }, 'evt_3');
    const keys = grants().map((grant) => grant._purchase_token);
    expect(keys[0]).toBe(keys[1]);
    expect(keys[2]).not.toBe(keys[0]);
  });

  it('keeps a paid event for a plan that is not set up yet', async () => {
    expect((await send('subscription.charged', { subscription: { ...subscription, plan_id: 'plan_unknown' }, payment })).status).toBe(200);
    expect(grants()).toHaveLength(0);
    expect(inbox()[0]).toMatchObject({ status: 'retry_pending', last_error_category: 'mapping_pending' });
  });

  it('repeats later when the database fails', async () => {
    db.rpc.process_google_play_payment = () => ({ data: null, error: { message: 'connection lost' } });
    expect((await send('order.paid', { order, payment })).body).toMatchObject({ parked: true });
    expect(inbox()[0].status).toBe('retry_pending');
  });

  it('asks Razorpay to send again when the event could not be stored', async () => {
    db.broken.add('billing_provider_events');
    expect((await send('order.paid', { order, payment })).status).toBe(500);
    expect(grants()).toHaveLength(0);
  });

  it('takes a refunded pack back, but not for a partial refund', async () => {
    await send('refund.processed', { refund: { id: 'rfnd_1' }, payment: { ...payment, amount_refunded: 100, refund_status: 'partial' } }, 'evt_1');
    expect(calls('reverse_topup_purchase')).toHaveLength(0);
    await send('refund.processed', { refund: { id: 'rfnd_2' }, payment: { ...payment, amount_refunded: 9900, refund_status: 'full' } }, 'evt_2');
    expect(calls('reverse_topup_purchase')).toMatchObject([{ _purchase_token: 'pay_1' }]);
  });

  it('ends the plan of a refunded charge, but not a plan from another store', async () => {
    db.tables.purchases = [{ type: 'subscription', user_id: ME, purchase_token: 'razorpay:sub_1:x', raw_response: { razorpay_payment_id: 'pay_1' } }];
    db.tables.user_entitlements = [{ user_id: ME, source: 'google_play', purchase_token: 'gp', status: 'active' }, { user_id: ME, source: 'razorpay', purchase_token: 'razorpay:sub_1:x', status: 'active' }];
    await send('refund.processed', { refund: { id: 'rfnd_1' }, payment: { ...payment, status: 'refunded', amount_refunded: 9900, refund_status: 'full' } });
    expect(db.tables.user_entitlements.map((row) => row.status)).toEqual(['active', 'expired']);
  });

  it('notes a cancelled renewal and leaves the plan alone', async () => {
    db.tables.user_subscriptions[0] = { user_id: ME, plan: 'trader', razorpay_subscription_id: 'sub_1' };
    await send('subscription.cancelled', { subscription: { ...subscription, status: 'cancelled' } });
    expect(db.tables.user_subscriptions[0]).toMatchObject({ plan: 'trader', razorpay_subscription_status: 'cancelled', subscription_cancel_at_cycle_end: true });
  });
});
