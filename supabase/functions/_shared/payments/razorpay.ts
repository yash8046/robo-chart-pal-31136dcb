// _shared/payments/razorpay.ts
// Canonical Razorpay client + HMAC verification. Wraps the boilerplate
// duplicated across razorpay-create-order / -subscription / -verify-payment /
// -cancel-subscription / -webhook.

import { HttpError, UpstreamError } from "../http/errors.ts";

const BASE = "https://api.razorpay.com/v1";

function auth(): string {
  const id = Deno.env.get("RAZORPAY_KEY_ID");
  const secret = Deno.env.get("RAZORPAY_KEY_SECRET");
  if (!id || !secret) {
    throw new HttpError(500, "Razorpay not configured", "razorpay_missing_keys");
  }
  return "Basic " + btoa(`${id}:${secret}`);
}

async function req<T>(
  path: string,
  init: RequestInit & { timeoutMs?: number } = {},
): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), init.timeoutMs ?? 15000);
  try {
    const res = await fetch(`${BASE}${path}`, {
      ...init,
      signal: ctrl.signal,
      headers: {
        "Authorization": auth(),
        "Content-Type": "application/json",
        ...(init.headers ?? {}),
      },
    });
    const text = await res.text();
    if (!res.ok) throw new UpstreamError(`Razorpay ${res.status}: ${text.slice(0, 300)}`);
    return JSON.parse(text) as T;
  } finally {
    clearTimeout(timer);
  }
}

export const razorpay = {
  createOrder(body: { amount: number; currency: string; receipt?: string; notes?: Record<string, string> }) {
    return req<{ id: string; amount: number; currency: string; status: string }>(
      "/orders",
      { method: "POST", body: JSON.stringify(body) },
    );
  },
  createSubscription(body: {
    plan_id: string;
    total_count?: number;
    quantity?: number;
    customer_notify?: 0 | 1;
    notes?: Record<string, string>;
  }) {
    return req<{ id: string; status: string; short_url?: string }>(
      "/subscriptions",
      { method: "POST", body: JSON.stringify(body) },
    );
  },
  cancelSubscription(subId: string, atCycleEnd = false) {
    return req<{ id: string; status: string }>(
      `/subscriptions/${encodeURIComponent(subId)}/cancel`,
      { method: "POST", body: JSON.stringify({ cancel_at_cycle_end: atCycleEnd ? 1 : 0 }) },
    );
  },
  fetchPayment(paymentId: string) {
    return req<Record<string, unknown>>(`/payments/${encodeURIComponent(paymentId)}`);
  },
};

// ---------------- HMAC verification ----------------

async function hmacHex(key: string, message: string): Promise<string> {
  const k = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(key),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(message));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** Constant-time string compare. */
function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Verify order-payment handshake signature returned by Checkout. */
export async function verifyPaymentSignature(
  orderId: string,
  paymentId: string,
  signature: string,
): Promise<boolean> {
  const secret = Deno.env.get("RAZORPAY_KEY_SECRET");
  if (!secret) throw new HttpError(500, "Razorpay not configured", "razorpay_missing_keys");
  const expected = await hmacHex(secret, `${orderId}|${paymentId}`);
  return safeEqual(expected, signature);
}

/** Verify webhook signature (X-Razorpay-Signature) against raw body. */
export async function verifyWebhookSignature(
  rawBody: string,
  signature: string,
): Promise<boolean> {
  const secret = Deno.env.get("RAZORPAY_WEBHOOK_SECRET");
  if (!secret) throw new HttpError(500, "Razorpay webhook secret missing", "razorpay_webhook_secret_missing");
  const expected = await hmacHex(secret, rawBody);
  return safeEqual(expected, signature);
}
