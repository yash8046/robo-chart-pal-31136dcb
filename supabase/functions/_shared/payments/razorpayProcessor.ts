// _shared/payments/razorpayProcessor.ts
//
// SINGLE processor for Razorpay subscription lifecycle events.
// Used by:
//   - razorpay-webhook           (live RTDN-style delivery)
//   - process-billing-events     (retry worker draining the inbox)
//   - reconcile-razorpay-subs    (hourly safety-net reconciliation)
//
// Contract:
//   - All credit granting flows through `process_google_play_payment` with
//     the Phase-B cycle key `razorpay:<subId>:<currentStartIso>`, so the
//     same billing cycle can never be credited twice regardless of source.
//   - Never derives entitlement from event type alone; when the incoming
//     payload lacks fields, this module fetches authoritative Razorpay
//     subscription state via REST.
//   - Never mutates `user_subscriptions.billing_cycle_end` or
//     `user_entitlements.current_period_end` outside the RPC above.
//
// This module is safe to invoke repeatedly with the same event — Phase B
// cycle idempotency is the last line of defense.

import type { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import {
  fetchRazorpaySubscription,
  razorpayCycleKey,
  resolveCycleStart,
  type RazorpaySubscription,
} from "./razorpay.ts";
import { notifyPaymentEvent, type PaymentEvent } from "../notify-payment.ts";

type Admin = ReturnType<typeof createClient>;

// Daily top-ups retired with the daily-rewards sunset (PR 1 of the
// monetization rewrite). See google-play-payments.ts PRODUCT_TO_PLAN
// for the matching rationale; keeping `daily: 0` so the shared RPC
// signatures (_daily_credits) continue to compile.
export const RAZORPAY_PLAN_BY_ENV: Record<
  string,
  { product: string; plan: string; monthly: number; daily: number }
> = {
  RAZORPAY_PLAN_99:         { product: "algo_99",         plan: "starter_plus", monthly: 20,  daily: 0 },
  RAZORPAY_PLAN_299:        { product: "algo_299",        plan: "trader",       monthly: 100, daily: 0 },
  RAZORPAY_PLAN_499:        { product: "algo_499",        plan: "pro",          monthly: 250, daily: 0 },
  RAZORPAY_PLAN_99_YEARLY:  { product: "algo_99_yearly",  plan: "starter_plus", monthly: 20,  daily: 0 },
  RAZORPAY_PLAN_299_YEARLY: { product: "algo_299_yearly", plan: "trader",       monthly: 100, daily: 0 },
  RAZORPAY_PLAN_499_YEARLY: { product: "algo_499_yearly", plan: "pro",          monthly: 250, daily: 0 },
};

export function planForRazorpayPlanId(razorpayPlanId: string | null | undefined) {
  if (!razorpayPlanId) return null;
  for (const envKey of Object.keys(RAZORPAY_PLAN_BY_ENV)) {
    if (Deno.env.get(envKey) === razorpayPlanId) return RAZORPAY_PLAN_BY_ENV[envKey];
  }
  return null;
}

// ---------------------------------------------------------------------------
// Error classification.
//
// Anything that looks like a provider outage, transport failure, DB blip, or
// missing local mapping is retryable. Malformed / unknown-plan payloads are
// non_retryable so the retry worker doesn't hot-loop them forever.
// ---------------------------------------------------------------------------

export type ErrorCategory = "retryable" | "non_retryable" | "mapping_pending";

export function classifyError(err: unknown, hint?: string): ErrorCategory {
  const msg = (err instanceof Error ? err.message : String(err ?? "")).toLowerCase();
  if (hint === "mapping_pending") return "mapping_pending";
  if (/mapping|not.?committed|no.?user.?mapping/.test(msg)) return "mapping_pending";
  if (
    /timeout|timed out|econn|network|fetch failed|abort|5\d\d|temporar|unavailable|rate.?limit|too many/i.test(msg)
  ) return "retryable";
  if (/db_|database|deadlock|serialization/.test(msg)) return "retryable";
  if (/razorpay_fetch_.*_failed:5\d\d/.test(msg)) return "retryable";
  if (/razorpay_fetch_.*_failed:4\d\d/.test(msg)) return "non_retryable";
  if (/unknown.?plan|unknown.?product|invalid.?payload|missing/i.test(msg)) return "non_retryable";
  return "retryable"; // fail safe: prefer retry over silent loss
}

// Backoff schedule in MINUTES. Cap at 24h; give up after MAX_ATTEMPTS.
const BACKOFF_MINUTES = [1, 5, 15, 60, 240, 1440];
export const MAX_ATTEMPTS = 12;

export function nextRetryAt(attempt: number): string {
  const idx = Math.min(Math.max(0, attempt - 1), BACKOFF_MINUTES.length - 1);
  const minutes = BACKOFF_MINUTES[idx];
  return new Date(Date.now() + minutes * 60 * 1000).toISOString();
}

// ---------------------------------------------------------------------------
// User resolution.
//
// A subscription created by us always has notes.user_id — that's the
// canonical mapping. `user_subscriptions.razorpay_subscription_id` is a
// secondary index (may lag on the very first webhook, hence the inbox
// retry_pending path). Both paths are checked.
// ---------------------------------------------------------------------------

export async function resolveUserForSubscription(
  admin: Admin,
  subscription: Pick<RazorpaySubscription, "id" | "notes">,
): Promise<{ userId: string | null; source: "mapping" | "notes" | null }> {
  const { data } = await admin
    .from("user_subscriptions")
    .select("user_id")
    .eq("razorpay_subscription_id", subscription.id)
    .maybeSingle();
  if (data?.user_id) return { userId: data.user_id as string, source: "mapping" };
  const noteUserId = subscription?.notes?.user_id;
  if (typeof noteUserId === "string" && noteUserId.length > 0) {
    return { userId: noteUserId, source: "notes" };
  }
  return { userId: null, source: null };
}

// ---------------------------------------------------------------------------
// Core: apply a subscription.charged event.
// ---------------------------------------------------------------------------

export type ApplyChargeInput = {
  userId: string;
  subscription: RazorpaySubscription;
  payment?: { id?: string; order_id?: string; status?: string } | null;
  event: string;                       // e.g. "subscription.charged"
  source: "webhook" | "retry_worker" | "reconciler";
};

export type ApplyChargeResult = {
  ok: true;
  cycleKey: string;
  alreadyProcessed: boolean;
  creditsAdded: number;
  planLabel: string;
} | {
  ok: false;
  category: ErrorCategory;
  error: string;
};

export async function applyRazorpayCharge(
  admin: Admin,
  input: ApplyChargeInput,
): Promise<ApplyChargeResult> {
  const plan = planForRazorpayPlanId(input.subscription.plan_id);
  if (!plan) {
    // Phase E fix: a SUCCESSFUL charge whose plan_id isn't mapped locally must
    // NEVER be silently discarded — that's real money. Park it as
    // mapping_pending so the retry worker keeps replaying it. Once ops adds
    // the missing RAZORPAY_PLAN_* env mapping, replay routes through cycle-
    // idempotent applyRazorpayCharge and activates the correct entitlement +
    // grants credits exactly once. We deliberately do NOT guess a plan.
    return {
      ok: false,
      category: "mapping_pending",
      error: `unmapped_plan:${input.subscription.plan_id ?? "null"}`,
    };
  }

  const cycleStart = resolveCycleStart(input.subscription);
  if (!cycleStart) return { ok: false, category: "retryable", error: "cycle_start_missing" };

  const cycleKey = razorpayCycleKey(input.subscription.id, cycleStart);
  const currentEnd = input.subscription.current_end
    ? new Date(input.subscription.current_end * 1000).toISOString()
    : new Date(cycleStart * 1000 + 30 * 24 * 60 * 60 * 1000).toISOString();
  const currentStart = new Date(cycleStart * 1000).toISOString();

  const paymentId = input.payment?.id ?? null;
  const orderId = input.payment?.order_id ?? input.subscription.id;

  const { data: grantResult, error } = await admin.rpc("process_google_play_payment", {
    _user_id: input.userId,
    _product_id: plan.product,
    _verified_product_id: plan.product,
    _product_type: "subs",
    _purchase_token: cycleKey,
    _order_id: orderId,
    _purchase_state: "PURCHASED",
    _acknowledged: true,
    _consumed: false,
    _expires_at: currentEnd,
    _credits: plan.monthly,
    _plan: plan.plan,
    _monthly_credits: plan.monthly,
    _daily_credits: plan.daily,
    _credit_type: "subscription",
    _credit_bucket: "monthly",
    _credit_source: "razorpay_subscription",
    _credit_reference_id: cycleKey,
    _raw_response: {
      provider: "razorpay",
      event: input.event,
      source: input.source,
      subscription_id: input.subscription.id,
      razorpay_payment_id: paymentId,
      razorpay_order_id: input.payment?.order_id ?? null,
      cycle_key: cycleKey,
      cycle_start: currentStart,
      cycle_end: currentEnd,
      paid_count: input.subscription.paid_count ?? null,
    },
    _purchase_time: currentStart,
    _quantity: 1,
  });

  if (error) {
    return { ok: false, category: classifyError(error.message), error: error.message };
  }

  const alreadyProcessed = Boolean((grantResult as any)?.alreadyProcessed || (grantResult as any)?.duplicate);
  const creditsAdded = Number((grantResult as any)?.creditsAdded ?? (grantResult as any)?.credits_added ?? 0);

  // Sync status fields (RPC owns billing_cycle_end / current_period_end;
  // we only update flags that reflect webhook state).
  const status: string = input.subscription.status ?? "";
  await admin.from("user_subscriptions")
    .update({
      razorpay_subscription_id: input.subscription.id,
      razorpay_subscription_status: status,
      subscription_cancel_at_cycle_end: Boolean(
        input.subscription.cancel_at_cycle_end ||
        input.subscription.cancelled_at ||
        ["cancelled", "completed", "halted", "expired"].includes(status),
      ),
    })
    .eq("user_id", input.userId);

  // Notify only on real grant. Duplicate deliveries stay silent.
  if (!alreadyProcessed && creditsAdded > 0) {
    const isRenewal = (input.subscription.paid_count ?? 0) > 1;
    await notifyPaymentEvent({
      userId: input.userId,
      event: isRenewal ? "subscription_renewed" : "subscription_activated",
      planLabel: plan.plan,
      creditsAdded,
      purchaseToken: cycleKey,
      orderId,
      provider: "razorpay",
    });
  }

  return { ok: true, cycleKey, alreadyProcessed, creditsAdded, planLabel: plan.plan };
}

// ---------------------------------------------------------------------------
// Lifecycle sync (non-charge events). Never grants credits.
// Never removes entitlement — the local expiry-cron owns that so a
// still-paid-through period is retained even after auto-renew is cancelled.
// ---------------------------------------------------------------------------

export async function syncRazorpayLifecycle(
  admin: Admin,
  input: {
    userId: string;
    subscription: RazorpaySubscription;
    event: string;
  },
): Promise<void> {
  const status: string = input.subscription.status ?? "";
  const plan = planForRazorpayPlanId(input.subscription.plan_id);

  await admin.from("user_subscriptions")
    .update({
      razorpay_subscription_id: input.subscription.id,
      razorpay_subscription_status: status,
      subscription_cancel_at_cycle_end: Boolean(
        input.subscription.cancel_at_cycle_end ||
        input.subscription.cancelled_at ||
        ["cancelled", "completed", "halted", "expired"].includes(status),
      ),
    })
    .eq("user_id", input.userId);

  const lifecycleEvent: PaymentEvent | null =
    input.event === "subscription.cancelled" ? "subscription_cancelled" :
    input.event === "subscription.halted"    ? "subscription_on_hold" :
    input.event === "subscription.paused"    ? "subscription_on_hold" :
    input.event === "subscription.completed" ? "subscription_expired" :
    null;

  if (lifecycleEvent) {
    await notifyPaymentEvent({
      userId: input.userId,
      event: lifecycleEvent,
      planLabel: plan?.plan ?? null,
      purchaseToken: input.subscription.id,
      orderId: input.subscription.id,
      provider: "razorpay",
    });
  }
}

// ---------------------------------------------------------------------------
// One-stop processor for a Razorpay webhook payload. Called with a resolved
// user AND subscription entity. Returns the outcome so callers can update
// the inbox row appropriately.
// ---------------------------------------------------------------------------

export type ProcessOutcome =
  | { kind: "processed"; cycleKey?: string; alreadyProcessed?: boolean; creditsAdded?: number }
  | { kind: "retry"; category: ErrorCategory; error: string }
  | { kind: "permanent"; error: string };

export async function processRazorpayEvent(
  admin: Admin,
  input: {
    event: string;
    subscription: RazorpaySubscription;
    payment?: { id?: string; order_id?: string; status?: string } | null;
    userId: string;
    source: "webhook" | "retry_worker" | "reconciler";
  },
): Promise<ProcessOutcome> {
  try {
    if (input.event === "subscription.charged") {
      const res = await applyRazorpayCharge(admin, {
        userId: input.userId,
        subscription: input.subscription,
        payment: input.payment,
        event: input.event,
        source: input.source,
      });
      if (res.ok) {
        return {
          kind: "processed",
          cycleKey: res.cycleKey,
          alreadyProcessed: res.alreadyProcessed,
          creditsAdded: res.creditsAdded,
        };
      }
      if (res.category === "non_retryable") return { kind: "permanent", error: res.error };
      return { kind: "retry", category: res.category, error: res.error };
    }

    // Non-charge lifecycle events — no credits, no cycle side effects.
    await syncRazorpayLifecycle(admin, {
      userId: input.userId,
      subscription: input.subscription,
      event: input.event,
    });
    return { kind: "processed" };
  } catch (err) {
    const category = classifyError(err);
    const error = err instanceof Error ? err.message : String(err);
    if (category === "non_retryable") return { kind: "permanent", error };
    return { kind: "retry", category, error };
  }
}

// ---------------------------------------------------------------------------
// Reconciler-only helper: given a Razorpay subscription id, fetch authoritative
// state and, if a NEW paid cycle is present, re-run applyRazorpayCharge (which
// is cycle-idempotent). Never grants credits when local state is already
// up-to-date.
// ---------------------------------------------------------------------------

export async function reconcileRazorpaySubscription(
  admin: Admin,
  input: {
    userId: string;
    subscriptionId: string;
    keyId: string;
    keySecret: string;
  },
): Promise<{
  ok: boolean;
  subscription_status?: string;
  cycle_advanced?: boolean;
  applied?: ApplyChargeResult;
  error?: string;
}> {
  let sub: RazorpaySubscription;
  try {
    sub = await fetchRazorpaySubscription(input.subscriptionId, input.keyId, input.keySecret);
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }

  // Always sync status so cancel/halt from provider is reflected quickly.
  await syncRazorpayLifecycle(admin, {
    userId: input.userId,
    subscription: sub,
    event: "reconcile.sync",
  });

  if (sub.status !== "active" && sub.status !== "authenticated") {
    return { ok: true, subscription_status: sub.status, cycle_advanced: false };
  }

  // Compare Razorpay's current cycle vs our local. Because applyRazorpayCharge
  // uses cycle-key idempotency, calling it here when the cycle hasn't
  // advanced is a safe no-op.
  const applied = await applyRazorpayCharge(admin, {
    userId: input.userId,
    subscription: sub,
    payment: null,
    event: "reconcile.charge_check",
    source: "reconciler",
  });

  return {
    ok: true,
    subscription_status: sub.status,
    cycle_advanced: applied.ok ? !applied.alreadyProcessed && applied.creditsAdded > 0 : false,
    applied,
  };
}
