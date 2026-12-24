/* eslint-disable @typescript-eslint/no-explicit-any -- stands in for the untyped Razorpay checkout script */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const invoke = vi.hoisted(() => vi.fn());
vi.mock('@/integrations/supabase/client', () => ({ supabase: { functions: { invoke }, auth: { getUser: async () => ({ data: { user: null } }) } } }));

import { confirmRazorpayPayment, payWithRazorpay } from '@/lib/razorpayService';

const failure = (body: unknown) => ({ data: null, error: { message: 'Edge Function returned a non-2xx status code', context: { status: 400, json: async () => body } } });
const proof = { razorpay_payment_id: 'pay_1', razorpay_order_id: 'order_1', razorpay_signature: 'sig' };

beforeEach(() => { vi.useFakeTimers(); invoke.mockReset(); });
afterEach(() => { vi.useRealTimers(); delete (window as any).Razorpay; });

async function settle<T>(promise: Promise<T>) {
  await vi.runAllTimersAsync();
  return promise;
}

describe('confirming a website payment', () => {
  it('succeeds only when the server says so', async () => {
    invoke.mockResolvedValue({ data: { success: true, creditsAdded: 25, productId: 'credits_25' }, error: null });
    expect(await settle(confirmRazorpayPayment(proof))).toMatchObject({ success: true, creditsAdded: 25 });
    expect(invoke).toHaveBeenCalledWith('razorpay-verify-payment', { body: proof });
  });

  it('shows the reason for a refusal and does not retry it', async () => {
    invoke.mockResolvedValue(failure({ error: 'Signature mismatch' }));
    expect(await settle(confirmRazorpayPayment(proof))).toEqual({ success: false, error: 'Signature mismatch' });
    expect(invoke).toHaveBeenCalledTimes(1);
  });

  it('reports pending, never success, while Razorpay is still charging', async () => {
    invoke.mockResolvedValue({ data: { success: false, pending: true, retryable: true }, error: null });
    expect(await settle(confirmRazorpayPayment(proof))).toEqual({ success: false, pending: true });
    expect(invoke).toHaveBeenCalledTimes(4);
  });

  it('survives a dropped connection', async () => {
    invoke
      .mockResolvedValueOnce({ data: null, error: { message: 'Failed to send a request to the Edge Function', context: new TypeError('Failed to fetch') } })
      .mockResolvedValue({ data: { success: true, creditsAdded: 60 }, error: null });
    expect(await settle(confirmRazorpayPayment(proof))).toMatchObject({ success: true, creditsAdded: 60 });
  });
});

describe('checkout window', () => {
  const open = (script: (options: any, on: Record<string, (r: any) => void>) => void) => {
    (window as any).Razorpay = class {
      on_: Record<string, (r: any) => void> = {};
      constructor(private options: any) {}
      on(name: string, cb: (r: any) => void) { this.on_[name] = cb; }
      open() { script(this.options, this.on_); }
    };
  };
  const created = { data: { orderId: 'order_1', keyId: 'rzp_test_x', amount: 4900, currency: 'INR' }, error: null };

  it('lets a customer pay after a first attempt failed', async () => {
    invoke.mockResolvedValueOnce(created).mockResolvedValue({ data: { success: true, creditsAdded: 25 }, error: null });
    open((options, on) => {
      on['payment.failed']({ error: { description: 'Card declined' } });
      options.handler(proof);
    });
    expect(await settle(payWithRazorpay('credits_25'))).toMatchObject({ success: true });
  });

  it('reports the failure when the window is closed after it, and a plain close as cancelled', async () => {
    invoke.mockResolvedValue(created);
    open((options, on) => { on['payment.failed']({ error: { description: 'Card declined' } }); options.modal.ondismiss(); });
    expect(await settle(payWithRazorpay('credits_25'))).toEqual({ success: false, error: 'Card declined' });
    open((options) => options.modal.ondismiss());
    expect(await settle(payWithRazorpay('credits_25'))).toEqual({ success: false, cancelled: true });
  });
});
