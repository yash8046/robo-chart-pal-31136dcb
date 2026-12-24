// Pure Razorpay decisions, free of Deno and network imports so Vitest can
// exercise them (src/test/payments/razorpayPolicy.test.ts).
//
// Rule for this file: what a customer receives is decided by the order or
// subscription Razorpay returns, whose notes only our server writes. The
// checkout signature proves that a payment belongs to an order; it says nothing
// about which product the browser claims was bought.

export const RAZORPAY_PACKS: Record<string, { credits: number; amountInr: number }> = {
  credits_25: { credits: 25, amountInr: 49 },
  credits_60: { credits: 60, amountInr: 99 },
  credits_150: { credits: 150, amountInr: 199 },
};

export type RazorpayPlan = { plan: string; monthly: number; daily: number; setting: string; amountInr: number };

// `daily` stays 0: daily credits come from ensure_credit_balance, not a purchase.
export const RAZORPAY_PLANS: Record<string, RazorpayPlan> = {
  algo_99: { plan: "starter_plus", monthly: 20, daily: 0, setting: "RAZORPAY_PLAN_99", amountInr: 99 },
  algo_299: { plan: "trader", monthly: 100, daily: 0, setting: "RAZORPAY_PLAN_299", amountInr: 299 },
  algo_499: { plan: "pro", monthly: 250, daily: 0, setting: "RAZORPAY_PLAN_499", amountInr: 499 },
  algo_99_yearly: { plan: "starter_plus", monthly: 20, daily: 0, setting: "RAZORPAY_PLAN_99_YEARLY", amountInr: 999 },
  algo_299_yearly: { plan: "trader", monthly: 100, daily: 0, setting: "RAZORPAY_PLAN_299_YEARLY", amountInr: 2999 },
  algo_499_yearly: { plan: "pro", monthly: 250, daily: 0, setting: "RAZORPAY_PLAN_499_YEARLY", amountInr: 4999 },
};

type Notes = Record<string, unknown> | null | undefined;
export type RazorpayOrder = { id: string; amount: number; amount_paid?: number; currency?: string; status?: string; notes?: Notes };
export type RazorpayPayment = {
  id: string; order_id?: string | null; amount?: number; currency?: string; status?: string;
  amount_refunded?: number; refund_status?: string | null;
};

const note = (notes: Notes, key: string) => (typeof notes?.[key] === "string" ? (notes[key] as string) : null);

export type PaidPack = { ok: true; productId: string; credits: number; userId: string } | { ok: false; error: string; retryable: boolean };

/** The credit pack a paid order entitles its owner to, or why it does not. */
export function resolvePaidPack(order: RazorpayOrder, payment: RazorpayPayment): PaidPack {
  const refuse = (error: string, retryable = false): PaidPack => ({ ok: false, error, retryable });
  const productId = note(order.notes, "product_id");
  const userId = note(order.notes, "user_id");
  const pack = productId ? RAZORPAY_PACKS[productId] : undefined;
  if (!productId || !pack) return refuse("unknown_product");
  if (!userId) return refuse("order_without_user");
  if (payment.order_id !== order.id) return refuse("payment_order_mismatch");
  if (payment.currency !== "INR" || payment.amount !== order.amount) return refuse("payment_amount_mismatch");
  if (order.amount !== pack.amountInr * 100) return refuse("order_amount_mismatch");
  if (payment.status === "refunded" || (payment.amount_refunded ?? 0) > 0) return refuse("payment_refunded");
  if (payment.status !== "captured") return refuse("payment_not_captured", payment.status !== "failed");
  return { ok: true, productId, credits: pack.credits, userId };
}

/** A cycle has really been charged. "authenticated" is only a saved mandate. */
export function subscriptionIsPaid(
  sub: { status?: string; paid_count?: number | null; current_end?: number | null },
  now = Date.now(),
): boolean {
  return (sub.status === "active" || sub.status === "completed")
    && (sub.paid_count ?? 0) >= 1
    && (!sub.current_end || sub.current_end * 1000 > now);
}

/** Still able to charge the customer. */
export function subscriptionIsLive(status: string | null | undefined): boolean {
  return ["authenticated", "active", "pending", "halted", "paused"].includes(status ?? "");
}

/** Only a full refund takes the purchase back; partial refunds are goodwill. */
export function isFullRefund(payment: RazorpayPayment): boolean {
  return payment.refund_status === "full" || ((payment.amount ?? 0) > 0 && (payment.amount_refunded ?? 0) >= (payment.amount ?? 0));
}

/** A failed Razorpay API call, with its HTTP status. */
export class RazorpayApiError extends Error {
  constructor(readonly operation: string, readonly status: number, body = "") {
    super(`razorpay ${operation} failed: ${status} ${body.slice(0, 300)}`);
    this.name = "RazorpayApiError";
  }
}

export type ErrorCategory = "retryable" | "non_retryable" | "mapping_pending";

/** Unknown failures are retried: losing a paid event is worse than a repeat. */
export function classifyError(err: unknown): ErrorCategory {
  if (err instanceof RazorpayApiError) {
    return err.status >= 400 && err.status < 500 && ![401, 403, 408, 429].includes(err.status) ? "non_retryable" : "retryable";
  }
  const message = (err instanceof Error ? err.message : String(err ?? "")).toLowerCase();
  if (/mapping|not.?committed/.test(message)) return "mapping_pending";
  if (/unknown.?plan|unknown.?product|invalid.?payload/.test(message)) return "non_retryable";
  return "retryable";
}

async function hmacSha256Hex(key: string, message: string): Promise<string> {
  const enc = new TextEncoder();
  const cryptoKey = await crypto.subtle.importKey("raw", enc.encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", cryptoKey, enc.encode(message));
  return Array.from(new Uint8Array(signature)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Constant-time check of a Razorpay HMAC (checkout signature or webhook body). */
export async function signatureMatches(secret: string, message: string, signature: unknown): Promise<boolean> {
  if (!secret || typeof signature !== "string") return false;
  const expected = await hmacSha256Hex(secret, message);
  if (expected.length !== signature.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ signature.charCodeAt(i);
  return diff === 0;
}
