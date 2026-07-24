// _shared/payments/razorpay.ts
// Canonical billing-cycle key + Razorpay REST helpers.
//
// The cycle key is the deterministic idempotency reference for a single
// billing cycle. Passing it as `_purchase_token` to
// process_google_play_payment causes purchases.purchase_token UNIQUE +
// pg_advisory_xact_lock to enforce EXACTLY ONE credit grant per
// (subscription, cycle), regardless of how many payment.ids Razorpay
// generates for that cycle or how many times the webhook / verify-payment
// path fires.
//
// The provider payment.id is preserved separately in raw_response and as
// order_id for full auditability.

export type RazorpaySubscription = {
  id: string;
  status: string;
  plan_id?: string;
  current_start?: number | null;
  current_end?: number | null;
  start_at?: number | null;
  paid_count?: number | null;
  cancel_at_cycle_end?: boolean;
  cancelled_at?: number | null;
  notes?: Record<string, unknown> | null;
};

/**
 * Deterministic per-cycle idempotency reference.
 * Format: razorpay:<subscription_id>:<current_start_iso>
 *
 * `currentStartEpochSec` MUST come from Razorpay's authoritative
 * subscription.current_start (or start_at for the very first cycle) —
 * never from server-side now(). Two events for the same cycle must
 * always resolve to the same key.
 */
export function razorpayCycleKey(subscriptionId: string, currentStartEpochSec: number | null | undefined): string {
  if (!subscriptionId) throw new Error("razorpayCycleKey: subscriptionId required");
  if (!currentStartEpochSec || !Number.isFinite(currentStartEpochSec)) {
    throw new Error("razorpayCycleKey: currentStartEpochSec required (from Razorpay subscription cycle)");
  }
  const iso = new Date(currentStartEpochSec * 1000).toISOString();
  return `razorpay:${subscriptionId}:${iso}`;
}

/** Best-effort resolution of a cycle-start epoch from a webhook subscription entity. */
export function resolveCycleStart(sub: RazorpaySubscription): number | null {
  if (sub.current_start && Number.isFinite(sub.current_start)) return sub.current_start;
  // First charge: current_start can be missing; start_at marks the initial cycle.
  if (sub.start_at && Number.isFinite(sub.start_at)) return sub.start_at;
  return null;
}

/** Fetch subscription details from Razorpay REST (needed by verify-payment). */
export async function fetchRazorpaySubscription(
  subscriptionId: string,
  keyId: string,
  keySecret: string,
): Promise<RazorpaySubscription> {
  const auth = btoa(`${keyId}:${keySecret}`);
  const res = await fetch(`https://api.razorpay.com/v1/subscriptions/${encodeURIComponent(subscriptionId)}`, {
    headers: { Authorization: `Basic ${auth}` },
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`razorpay_fetch_subscription_failed:${res.status}:${text.slice(0, 200)}`);
  }
  return (await res.json()) as RazorpaySubscription;
}

/** Fetch a payment to resolve its subscription_id when only payment.id is known. */
export async function fetchRazorpayPayment(
  paymentId: string,
  keyId: string,
  keySecret: string,
): Promise<{ id: string; order_id?: string; subscription_id?: string | null; [k: string]: unknown }> {
  const auth = btoa(`${keyId}:${keySecret}`);
  const res = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(paymentId)}`, {
    headers: { Authorization: `Basic ${auth}` },
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`razorpay_fetch_payment_failed:${res.status}:${text.slice(0, 200)}`);
  }
  return await res.json();
}
