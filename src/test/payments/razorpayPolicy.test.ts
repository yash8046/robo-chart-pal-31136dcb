import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  classifyError, isFullRefund, RAZORPAY_PLANS, RazorpayApiError, resolvePaidPack, signatureMatches, subscriptionIsLive, subscriptionIsPaid,
} from '../../../supabase/functions/_shared/payments/razorpayPolicy';
import { PRODUCT_TO_PLAN } from '../../../supabase/functions/_shared/payments/googlePlayPolicy';

const NOW = Date.parse('2026-12-23T12:00:00Z');
const order = { id: 'order_1', amount: 4900, currency: 'INR', status: 'paid', notes: { user_id: 'user-1', product_id: 'credits_25' } };
const payment = { id: 'pay_1', order_id: 'order_1', amount: 4900, currency: 'INR', status: 'captured' };

describe('website credit packs', () => {
  it('grants what the order says to the account the order names', () => {
    expect(resolvePaidPack(order, payment)).toEqual({ ok: true, productId: 'credits_25', credits: 25, userId: 'user-1' });
  });

  it.each([
    ['a dearer pack on a cheap order', { ...order, notes: { ...order.notes, product_id: 'credits_150' } }, payment, 'order_amount_mismatch'],
    ['a payment of another order', order, { ...payment, order_id: 'order_2' }, 'payment_order_mismatch'],
    ['a different amount', order, { ...payment, amount: 100 }, 'payment_amount_mismatch'],
    ['another currency', order, { ...payment, currency: 'USD' }, 'payment_amount_mismatch'],
    ['a refunded payment', order, { ...payment, status: 'refunded' }, 'payment_refunded'],
    ['a subscription product', { ...order, notes: { ...order.notes, product_id: 'algo_499' } }, payment, 'unknown_product'],
    ['an order without an owner', { ...order, notes: { product_id: 'credits_25' } }, payment, 'order_without_user'],
  ])('refuses %s', (_name, o, p, error) => {
    expect(resolvePaidPack(o, p)).toMatchObject({ ok: false, error, retryable: false });
  });

  it('waits for an authorised payment and gives up on a failed one', () => {
    expect(resolvePaidPack(order, { ...payment, status: 'authorized' })).toMatchObject({ ok: false, retryable: true });
    expect(resolvePaidPack(order, { ...payment, status: 'failed' })).toMatchObject({ ok: false, retryable: false });
  });
});

describe('website subscriptions', () => {
  const end = NOW / 1000 + 86_400;
  it('counts only a charged, unexpired cycle as paid', () => {
    expect(subscriptionIsPaid({ status: 'active', paid_count: 1, current_end: end }, NOW)).toBe(true);
    expect(subscriptionIsPaid({ status: 'completed', paid_count: 1, current_end: end }, NOW)).toBe(true);
    expect(subscriptionIsPaid({ status: 'authenticated', paid_count: 0 }, NOW)).toBe(false);
    expect(subscriptionIsPaid({ status: 'active', paid_count: 0, current_end: end }, NOW)).toBe(false);
    expect(subscriptionIsPaid({ status: 'active', paid_count: 1, current_end: NOW / 1000 - 1 }, NOW)).toBe(false);
  });

  it('knows which subscriptions can still charge', () => {
    expect(['active', 'authenticated', 'halted', 'pending', 'paused'].every(subscriptionIsLive)).toBe(true);
    expect(['created', 'cancelled', 'completed', 'expired', null].some(subscriptionIsLive)).toBe(false);
  });

  it('sells the same plans as Google Play', () => {
    for (const [product, { plan, monthly, daily }] of Object.entries(RAZORPAY_PLANS)) {
      expect({ plan, monthly, daily }).toEqual(PRODUCT_TO_PLAN[product]);
    }
  });
});

describe('website refunds, signatures and retries', () => {
  it('reverses only full refunds', () => {
    expect(isFullRefund({ ...payment, refund_status: 'full' })).toBe(true);
    expect(isFullRefund({ ...payment, amount_refunded: 4900 })).toBe(true);
    expect(isFullRefund({ ...payment, refund_status: 'partial', amount_refunded: 100 })).toBe(false);
    expect(isFullRefund({ id: 'pay_1' })).toBe(false);
  });

  it('checks the HMAC exactly', async () => {
    const signature = createHmac('sha256', 'secret').update('order_1|pay_1').digest('hex');
    expect(await signatureMatches('secret', 'order_1|pay_1', signature)).toBe(true);
    expect(await signatureMatches('secret', 'order_1|pay_2', signature)).toBe(false);
    expect(await signatureMatches('other', 'order_1|pay_1', signature)).toBe(false);
    expect(await signatureMatches('', 'order_1|pay_1', createHmac('sha256', '').update('order_1|pay_1').digest('hex'))).toBe(false);
    expect(await signatureMatches('secret', 'order_1|pay_1', undefined)).toBe(false);
  });

  it('retries outages and stops on refusals', () => {
    expect(classifyError(new RazorpayApiError('x', 503))).toBe('retryable');
    expect(classifyError(new RazorpayApiError('x', 429))).toBe('retryable');
    expect(classifyError(new RazorpayApiError('x', 400, 'order 5001'))).toBe('non_retryable');
    expect(classifyError('unknown_plan_id')).toBe('non_retryable');
    expect(classifyError(new Error('something new'))).toBe('retryable');
  });
});
