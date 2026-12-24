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

import { getApiSetting } from "../apiSettings.ts";
import { RazorpayApiError, type RazorpayOrder, type RazorpayPayment } from "./razorpayPolicy.ts";

export type RazorpaySubscription = {
  id: string;
  status: string;
  plan_id?: string;
  current_start?: number | null;
  current_end?: number | null;
  start_at?: number | null;
  paid_count?: number | null;
  created_at?: number | null;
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

export type RazorpayKeys = { keyId: string; keySecret: string };

/** Admin → API Keys first, then the function environment. */
export async function razorpayKeys(): Promise<RazorpayKeys | null> {
  const [keyId, keySecret] = await Promise.all([getApiSetting("RAZORPAY_KEY_ID"), getApiSetting("RAZORPAY_KEY_SECRET")]);
  return keyId && keySecret ? { keyId, keySecret } : null;
}

async function razorpayRequest<T>(operation: string, keys: RazorpayKeys, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`https://api.razorpay.com/v1/${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { Authorization: `Basic ${btoa(`${keys.keyId}:${keys.keySecret}`)}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) throw new RazorpayApiError(operation, res.status, await res.text().catch(() => ""));
  return (await res.json()) as T;
}

const id = encodeURIComponent;

export const fetchRazorpaySubscription = (subscriptionId: string, keys: RazorpayKeys) =>
  razorpayRequest<RazorpaySubscription>("fetch_subscription", keys, `subscriptions/${id(subscriptionId)}`);

export const createRazorpaySubscription = (body: Record<string, unknown>, keys: RazorpayKeys) =>
  razorpayRequest<RazorpaySubscription & { short_url?: string }>("create_subscription", keys, "subscriptions", body);

export const cancelRazorpaySubscription = (subscriptionId: string, atCycleEnd: boolean, keys: RazorpayKeys) =>
  razorpayRequest<RazorpaySubscription>("cancel_subscription", keys, `subscriptions/${id(subscriptionId)}/cancel`, { cancel_at_cycle_end: atCycleEnd ? 1 : 0 });

export const fetchRazorpayPayment = (paymentId: string, keys: RazorpayKeys) =>
  razorpayRequest<RazorpayPayment>("fetch_payment", keys, `payments/${id(paymentId)}`);

export const captureRazorpayPayment = (payment: RazorpayPayment, keys: RazorpayKeys) =>
  razorpayRequest<RazorpayPayment>("capture_payment", keys, `payments/${id(payment.id)}/capture`, { amount: payment.amount, currency: payment.currency });

export const fetchRazorpayOrder = (orderId: string, keys: RazorpayKeys) =>
  razorpayRequest<RazorpayOrder>("fetch_order", keys, `orders/${id(orderId)}`);

export const createRazorpayOrder = (body: Record<string, unknown>, keys: RazorpayKeys) =>
  razorpayRequest<RazorpayOrder>("create_order", keys, "orders", body);
