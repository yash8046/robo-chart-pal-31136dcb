import { supabase } from '@/integrations/supabase/client';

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
  error?: string;
  creditsAdded?: number;
  productId?: string;
  productType?: 'inapp' | 'subs';
}

export async function payWithRazorpay(productId: string): Promise<RazorpayCheckoutResult> {
  await loadRazorpayScript();

  const { data: orderData, error: orderErr } = await supabase.functions.invoke('razorpay-create-order', {
    body: { productId },
  });
  if (orderErr || !orderData || orderData.error) {
    throw new Error(orderData?.error || orderErr?.message || 'Could not create order');
  }

  const { data: { user } } = await supabase.auth.getUser();
  const prefill = {
    email: user?.email || '',
    name: (user?.user_metadata as any)?.full_name || '',
  };

  return new Promise<RazorpayCheckoutResult>((resolve) => {
    const rzp = new window.Razorpay({
      key: orderData.keyId,
      amount: orderData.amount,
      currency: orderData.currency,
      order_id: orderData.orderId,
      name: 'Algo Insight',
      description: orderData.label || 'Credits purchase',
      prefill,
      theme: { color: '#3B82F6' },
      modal: {
        ondismiss: () => resolve({ success: false, cancelled: true }),
      },
      handler: async (response: any) => {
        try {
          const { data: verifyData, error: verifyErr } = await supabase.functions.invoke('razorpay-verify-payment', {
            body: {
              razorpay_order_id: response.razorpay_order_id,
              razorpay_payment_id: response.razorpay_payment_id,
              razorpay_signature: response.razorpay_signature,
              productId,
            },
          });
          if (verifyErr || !verifyData || verifyData.error || !verifyData.success) {
            resolve({ success: false, error: verifyData?.error || verifyErr?.message || 'Verification failed' });
            return;
          }
          resolve({
            success: true,
            creditsAdded: verifyData.creditsAdded,
            productId: verifyData.productId,
            productType: verifyData.productType,
          });
        } catch (err) {
          resolve({ success: false, error: err instanceof Error ? err.message : 'Verification error' });
        }
      },
    });

    rzp.on('payment.failed', (resp: any) => {
      resolve({ success: false, error: resp?.error?.description || 'Payment failed' });
    });

    rzp.open();
  });
}

// ── Recurring subscriptions (UPI AutoPay / e-mandate) ────────────────────
const SUBSCRIPTION_PRODUCTS = new Set([
  'algo_99', 'algo_299', 'algo_499',
  'algo_99_yearly', 'algo_299_yearly', 'algo_499_yearly',
]);
export function isSubscriptionProduct(productId: string) {
  return SUBSCRIPTION_PRODUCTS.has(productId);
}

export async function subscribeWithRazorpay(productId: string): Promise<RazorpayCheckoutResult> {
  await loadRazorpayScript();

  const totalCount = productId.endsWith('_yearly') ? 1 : 12;
  const { data, error } = await supabase.functions.invoke('razorpay-create-subscription', {
    body: { productId, totalCount },
  });
  if (error || !data || data.error) {
    throw new Error(data?.error || error?.message || 'Could not create subscription');
  }

  const { data: { user } } = await supabase.auth.getUser();
  const prefill = {
    email: user?.email || '',
    name: (user?.user_metadata as any)?.full_name || '',
  };

  return new Promise<RazorpayCheckoutResult>((resolve) => {
    const rzp = new window.Razorpay({
      key: data.keyId,
      subscription_id: data.subscriptionId,
      name: 'Algo Insight',
      description: data.planLabel || 'Subscription',
      prefill,
      theme: { color: '#3B82F6' },
      modal: {
        ondismiss: () => resolve({ success: false, cancelled: true }),
      },
      handler: async () => {
        // Subscription is activated by Razorpay; the webhook (subscription.charged)
        // grants credits and extends billing_cycle_end. Return success optimistically.
        resolve({ success: true, productId, productType: 'subs' });
      },
    });

    rzp.on('payment.failed', (resp: any) => {
      resolve({ success: false, error: resp?.error?.description || 'Subscription authorization failed' });
    });

    rzp.open();
  });
}

export async function cancelRazorpaySubscription(cancelAtCycleEnd = true): Promise<{ success: boolean; error?: string }> {
  const { data, error } = await supabase.functions.invoke('razorpay-cancel-subscription', {
    body: { cancelAtCycleEnd },
  });
  if (error || !data || data.error) {
    return { success: false, error: data?.error || error?.message || 'Cancel failed' };
  }
  return { success: true };
}

