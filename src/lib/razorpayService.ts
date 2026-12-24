import { supabase } from '@/integrations/supabase/client';
import { readSupabaseErrorPayload, supabaseErrorStatus } from '@/lib/supabaseErrorPayload';

declare global {
  interface Window {
    Razorpay?: any;
  }
}

const SCRIPT_SRC = 'https://checkout.razorpay.com/v1/checkout.js';
let scriptPromise: Promise<void> | null = null;

function loadRazorpayScript(): Promise<void> {
  if (typeof window === 'undefined') return Promise.reject(new Error('Razorpay only runs in browser'));
  if (window.Razorpay) return Promise.resolve();
  if (scriptPromise) return scriptPromise;
  scriptPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[src="${SCRIPT_SRC}"]`) as HTMLScriptElement | null;
    if (existing) {
      existing.addEventListener('load', () => resolve());
      existing.addEventListener('error', () => reject(new Error('Razorpay script failed to load')));
      return;
    }
    const s = document.createElement('script');
    s.src = SCRIPT_SRC;
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => {
      scriptPromise = null;
      reject(new Error('Razorpay script failed to load'));
    };
    document.body.appendChild(s);
  });
  return scriptPromise;
}

export interface RazorpayCheckoutResult {
  success: boolean;
  cancelled?: boolean;
  /** Paid, but the server has not confirmed it yet; it arrives by itself. */
  pending?: boolean;
  error?: string;
  creditsAdded?: number;
  productId?: string;
  productType?: 'inapp' | 'subs';
}

type VerifyResponse = {
  success?: boolean;
  pending?: boolean;
  error?: string;
  creditsAdded?: number;
  productId?: string;
  productType?: 'inapp' | 'subs';
};

/** Calls a payment function and returns its body, also for error statuses. */
async function callPayments<T extends { error?: string }>(name: string, body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke(name, { body });
  if (!error) return (data ?? {}) as T;
  // A response body can be read only once.
  const payload = await readSupabaseErrorPayload(error);
  const status = supabaseErrorStatus(error);
  // No status means the request never reached the server.
  return { retryable: status === 0 || status >= 500, ...payload, error: payload?.error ?? error.message } as unknown as T;
}

const VERIFY_ATTEMPTS = 4;
const VERIFY_DELAY_MS = 2500;

/**
 * Only the server decides whether a payment counts. A payment Razorpay is still
 * processing is asked about a few times, then reported as pending: the webhook
 * and the hourly check finish it without the customer.
 */
export async function confirmRazorpayPayment(proof: Record<string, string>): Promise<RazorpayCheckoutResult> {
  for (let attempt = 1; attempt <= VERIFY_ATTEMPTS; attempt += 1) {
    const res = await callPayments<VerifyResponse & { retryable?: boolean }>('razorpay-verify-payment', proof);
    if (res.success) {
      return { success: true, creditsAdded: res.creditsAdded, productId: res.productId, productType: res.productType };
    }
    // Refusals carry a reason and are final; anything else may still succeed.
    if (res.error && !res.retryable) return { success: false, error: res.error };
    if (attempt < VERIFY_ATTEMPTS) await new Promise((resolve) => setTimeout(resolve, VERIFY_DELAY_MS));
  }
  return { success: false, pending: true };
}

async function openCheckout(options: Record<string, unknown>, proofOf: (response: any) => Record<string, string>): Promise<RazorpayCheckoutResult> {
  const { data: { user } } = await supabase.auth.getUser();
  return new Promise<RazorpayCheckoutResult>((resolve) => {
    // Checkout stays open after a failed attempt so the customer can try another
    // method: the outcome is known only when it closes or the handler runs.
    let lastFailure: string | undefined;
    const rzp = new window.Razorpay({
      ...options,
      name: 'Algo Insight',
      prefill: { email: user?.email || '', name: (user?.user_metadata as any)?.full_name || '' },
      theme: { color: '#3B82F6' },
      modal: {
        ondismiss: () => resolve(lastFailure ? { success: false, error: lastFailure } : { success: false, cancelled: true }),
      },
      handler: (response: any) => {
        confirmRazorpayPayment(proofOf(response)).then(resolve, () => resolve({ success: false, pending: true }));
      },
    });
    rzp.on('payment.failed', (resp: any) => { lastFailure = resp?.error?.description || 'Payment failed'; });
    rzp.open();
  });
}

/** One-time purchase of a credit pack. */
export async function payWithRazorpay(productId: string): Promise<RazorpayCheckoutResult> {
  await loadRazorpayScript();
  const order = await callPayments<{ error?: string; orderId?: string; keyId?: string; amount?: number; currency?: string; label?: string }>('razorpay-create-order', { productId });
  if (order.error || !order.orderId) throw new Error(order.error || 'Could not create order');

  return openCheckout(
    { key: order.keyId, amount: order.amount, currency: order.currency, order_id: order.orderId, description: order.label || 'Credits purchase' },
    (r) => ({ razorpay_order_id: r.razorpay_order_id, razorpay_payment_id: r.razorpay_payment_id, razorpay_signature: r.razorpay_signature }),
  );
}

// ── Recurring subscriptions (UPI AutoPay / e-mandate) ────────────────────
export async function subscribeWithRazorpay(productId: string): Promise<RazorpayCheckoutResult> {
  await loadRazorpayScript();
  const totalCount = productId.endsWith('_yearly') ? 1 : 12;
  const sub = await callPayments<{ error?: string; subscriptionId?: string; keyId?: string; planLabel?: string }>('razorpay-create-subscription', { productId, totalCount });
  if (sub.error || !sub.subscriptionId) throw new Error(sub.error || 'Could not create subscription');

  const result = await openCheckout(
    { key: sub.keyId, subscription_id: sub.subscriptionId, description: sub.planLabel || 'Subscription' },
    (r) => ({ razorpay_subscription_id: sub.subscriptionId!, razorpay_payment_id: r.razorpay_payment_id, razorpay_signature: r.razorpay_signature }),
  );
  return { ...result, productId, productType: 'subs' };
}

export async function cancelRazorpaySubscription(cancelAtCycleEnd = true): Promise<{ success: boolean; error?: string }> {
  const res = await callPayments<{ success?: boolean; error?: string }>('razorpay-cancel-subscription', { cancelAtCycleEnd });
  return res.success ? { success: true } : { success: false, error: res.error || 'Cancel failed' };
}
