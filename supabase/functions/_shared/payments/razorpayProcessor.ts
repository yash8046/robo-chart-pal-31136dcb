// _shared/payments/razorpayProcessor.ts
//
// SINGLE processor for everything Razorpay tells us: subscription lifecycle,
// paid orders (credit packs) and refunds.
// Used by:
//   - razorpay-verify-payment    (browser returns from checkout)
//   - razorpay-webhook           (live delivery)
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
import { getApiSetting } from "../apiSettings.ts";
import {
  cancelRazorpaySubscription,
  fetchRazorpaySubscription,
  razorpayCycleKey,
  razorpayKeys,
  resolveCycleStart,
  type RazorpayKeys,
  type RazorpaySubscription,
} from "./razorpay.ts";
import {
  classifyError,
  isFullRefund,
  RAZORPAY_PLANS,
  resolvePaidPack,
  subscriptionIsLive,
  subscriptionIsPaid,
  type ErrorCategory,
  type RazorpayOrder,
  type RazorpayPayment,
} from "./razorpayPolicy.ts";
import { notifyPaymentEvent, type PaymentEvent } from "../notify-payment.ts";

export { classifyError, type ErrorCategory };

type Admin = ReturnType<typeof createClient>;
type Source = "verify" | "webhook" | "retry_worker" | "reconciler";

/** Which plan a Razorpay plan id stands for (configured per product). */
export async function planForRazorpayPlanId(razorpayPlanId: string | null | undefined) {
  if (!razorpayPlanId) return null;
  for (const [product, plan] of Object.entries(RAZORPAY_PLANS)) {
    if (await getApiSetting(plan.setting) === razorpayPlanId) return { product, ...plan };
  }
  return null;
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
  const noteUserId = subscription?.notes?.user_id;
  if (typeof noteUserId === "string" && noteUserId.length > 0) return { userId: noteUserId, source: "notes" };
  const { data } = await admin
    .from("user_subscriptions")
    .select("user_id")
    .eq("razorpay_subscription_id", subscription.id)
    .maybeSingle();
  return data?.user_id ? { userId: data.user_id as string, source: "mapping" } : { userId: null, source: null };
}

/** False when Razorpay says the subscription was started by someone else. */
export function subscriptionBelongsTo(subscription: Pick<RazorpaySubscription, "notes">, userId: string): boolean {
  const owner = subscription.notes?.user_id;
  return typeof owner !== "string" || owner === "" || owner === userId;
}

// ---------------------------------------------------------------------------
// Core: apply a subscription.charged event.
// ---------------------------------------------------------------------------

export type ApplyChargeInput = {
  userId: string;
  subscription: RazorpaySubscription;
  payment?: { id?: string; order_id?: string; status?: string } | null;
  event: string;                       // e.g. "subscription.charged"
  source: Source;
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
  const plan = await planForRazorpayPlanId(input.subscription.plan_id);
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
    : new Date(cycleStart * 1000 + (plan.product.endsWith("_yearly") ? 365 : 30) * 24 * 60 * 60 * 1000).toISOString();
  const currentStart = new Date(cycleStart * 1000).toISOString();

  // A charge replayed after its period ended must not shorten a newer plan.
  if (new Date(currentEnd) <= new Date()) {
    const { data: entitlement } = await admin.from("user_entitlements")
      .select("plan,current_period_end").eq("user_id", input.userId).maybeSingle();
    if (entitlement?.plan && entitlement.plan !== "starter" && entitlement.current_period_end && new Date(entitlement.current_period_end) > new Date()) {
      console.warn("razorpay charge for an ended period ignored, a newer plan is active", { cycleKey, userId: input.userId });
      return { ok: true, cycleKey, alreadyProcessed: true, creditsAdded: 0, planLabel: plan.plan };
    }
  }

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

  if (error) return { ok: false, category: classifyError(error.message), error: error.message };
  // The RPC reports its own refusals in the result, not as a database error.
  const granted = grantResult as { success?: boolean; error?: string; alreadyProcessed?: boolean; duplicate?: boolean; creditsAdded?: number; credits_added?: number } | null;
  if (granted?.success === false) {
    return { ok: false, category: "retryable", error: String(granted?.error ?? "grant_failed") };
  }

  await flagTestMode(admin, cycleKey);
  const alreadyProcessed = Boolean(granted?.alreadyProcessed || granted?.duplicate);
  const creditsAdded = Number(granted?.creditsAdded ?? granted?.credits_added ?? 0);

  // Sync status fields (RPC owns billing_cycle_end / current_period_end;
  // we only update flags that reflect webhook state).
  const status: string = input.subscription.status ?? "";
  if (await takeOverFromPrevious(admin, input.userId, input.subscription)) await admin.from("user_subscriptions")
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

/** Payments made with test keys are not revenue. */
async function flagTestMode(admin: Admin, purchaseToken: string) {
  if (!(await razorpayKeys())?.keyId.startsWith("rzp_test_")) return;
  const { error } = await admin.from("purchases")
    .update({ is_test: true, environment: "test", purchase_type: "sandbox" }).eq("purchase_token", purchaseToken);
  if (error) console.warn("could not flag a test-mode purchase", error.message);
}

/**
 * Changing plan on the website starts a second subscription. Once the newer one
 * is paid the older one must stop, or the customer is billed for both. Returns
 * whether this subscription is the one to keep on file.
 */
async function takeOverFromPrevious(admin: Admin, userId: string, current: RazorpaySubscription): Promise<boolean> {
  const { data } = await admin.from("user_subscriptions")
    .select("razorpay_subscription_id,razorpay_subscription_status").eq("user_id", userId).maybeSingle();
  const previousId = data?.razorpay_subscription_id as string | null | undefined;
  if (!previousId || previousId === current.id || !subscriptionIsLive(data?.razorpay_subscription_status as string | null)) return true;
  try {
    const keys = await razorpayKeys();
    if (!keys) throw new Error("razorpay_not_configured");
    const previous = await fetchRazorpaySubscription(previousId, keys);
    if (!subscriptionIsLive(previous.status) || !subscriptionBelongsTo(previous, userId)) return true;
    if (!((previous.created_at ?? Infinity) < (current.created_at ?? 0))) return false;
    await cancelRazorpaySubscription(previousId, false, keys);
    console.log("replaced razorpay subscription cancelled", { userId, previousId, currentId: current.id });
    return true;
  } catch (err) {
    console.error("two live razorpay subscriptions, cancel the older one in the dashboard", {
      userId, previousId, currentId: current.id, error: err instanceof Error ? err.message : String(err),
    });
    return true;
  }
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
  const plan = await planForRazorpayPlanId(input.subscription.plan_id);

  // Only the subscription on file: events of a replaced one must not take over.
  const { data: updated, error } = await admin.from("user_subscriptions")
    .update({
      razorpay_subscription_id: input.subscription.id,
      razorpay_subscription_status: status,
      subscription_cancel_at_cycle_end: Boolean(
        input.subscription.cancel_at_cycle_end ||
        input.subscription.cancelled_at ||
        ["cancelled", "completed", "halted", "expired"].includes(status),
      ),
    })
    .eq("user_id", input.userId)
    .or(`razorpay_subscription_id.is.null,razorpay_subscription_id.eq.${input.subscription.id}`)
    .select("user_id");
  if (error) throw new Error(`database: ${error.message}`);
  if (!updated?.length) return;

  const lifecycleEvent: PaymentEvent | null =
    input.event === "subscription.cancelled" ? "subscription_cancelled" :
    input.event === "subscription.halted"    ? "subscription_on_hold" :
    input.event === "subscription.paused"    ? "subscription_on_hold" :
    // "completed" can arrive with the last charge, while the period still runs.
    input.event === "subscription.completed" && !((input.subscription.current_end ?? 0) * 1000 > Date.now()) ? "subscription_expired" :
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
    source: Source;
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
// Credit packs. The payment id is the idempotency key, so checkout, webhook and
// retry can all report the same payment and grant it once.
// ---------------------------------------------------------------------------

export type PackResult =
  | { ok: true; userId: string; productId: string; creditsAdded: number; alreadyProcessed: boolean; result: unknown }
  | { ok: false; error: string; category: ErrorCategory };

export async function creditRazorpayOrder(
  admin: Admin,
  input: { order: RazorpayOrder; payment: RazorpayPayment; source: Source },
): Promise<PackResult> {
  const pack = resolvePaidPack(input.order, input.payment);
  if (!pack.ok) return { ok: false, error: pack.error, category: pack.retryable ? "retryable" : "non_retryable" };

  const { data, error } = await admin.rpc("process_google_play_payment", {
    _user_id: pack.userId,
    _product_id: pack.productId,
    _verified_product_id: pack.productId,
    _product_type: "inapp",
    _purchase_token: input.payment.id,
    _order_id: input.order.id,
    _purchase_state: "PURCHASED",
    _acknowledged: true,
    _consumed: true,
    _expires_at: null,
    _credits: pack.credits,
    _plan: null,
    _monthly_credits: null,
    _daily_credits: null,
    _credit_type: "topup",
    _credit_bucket: "topup",
    _credit_source: "razorpay_topup",
    _credit_reference_id: input.payment.id,
    _raw_response: { provider: "razorpay", source: input.source, razorpay_order_id: input.order.id, razorpay_payment_id: input.payment.id },
    _purchase_time: new Date().toISOString(),
    _quantity: 1,
  });
  if (error) return { ok: false, error: error.message, category: classifyError(error.message) };
  // deno-lint-ignore no-explicit-any
  const result = data as any;
  if (result?.success === false) return { ok: false, error: String(result.error ?? "grant_failed"), category: "retryable" };

  await flagTestMode(admin, input.payment.id);
  const alreadyProcessed = Boolean(result?.alreadyProcessed || result?.duplicate);
  const creditsAdded = Number(result?.creditsAdded ?? result?.credits_added ?? 0);
  if (!alreadyProcessed && creditsAdded > 0) {
    await notifyPaymentEvent({
      userId: pack.userId, event: "topup_credited", planLabel: pack.productId, creditsAdded,
      purchaseToken: input.payment.id, orderId: input.order.id, provider: "razorpay",
    });
  }
  return { ok: true, userId: pack.userId, productId: pack.productId, creditsAdded, alreadyProcessed, result };
}

/** A fully refunded payment gives back what it bought: pack credits, or the plan. */
export async function reverseRazorpayPayment(admin: Admin, payment: RazorpayPayment): Promise<ProcessOutcome> {
  if (!isFullRefund(payment)) return { kind: "processed" };

  const { data: cycle, error } = await admin.from("purchases")
    .select("purchase_token,user_id").eq("type", "subscription").eq("raw_response->>razorpay_payment_id", payment.id).maybeSingle();
  if (error) return { kind: "retry", category: "retryable", error: error.message };
  if (!cycle) {
    const { error: reverseError } = await admin.rpc("reverse_topup_purchase", { _purchase_token: payment.id, _reason: "razorpay_refund" });
    return reverseError ? { kind: "retry", category: "retryable", error: reverseError.message } : { kind: "processed" };
  }

  // Ending the period is enough: expire_lapsed_plans moves the account to free.
  const now = new Date().toISOString();
  const { data: ended, error: endError } = await admin.from("user_entitlements")
    .update({ current_period_end: now, status: "expired" })
    .eq("user_id", cycle.user_id).eq("purchase_token", cycle.purchase_token).eq("source", "razorpay").select("user_id");
  if (endError) return { kind: "retry", category: "retryable", error: endError.message };
  if (ended?.length) {
    const { error: subError } = await admin.from("user_subscriptions").update({ billing_cycle_end: now }).eq("user_id", cycle.user_id);
    if (subError) return { kind: "retry", category: "retryable", error: subError.message };
  }
  const { error: ledgerError } = await admin.from("purchases").update({ status: "refunded" }).eq("purchase_token", cycle.purchase_token);
  return ledgerError ? { kind: "retry", category: "retryable", error: ledgerError.message } : { kind: "processed" };
}

// ---------------------------------------------------------------------------
// Inbox entry point, shared by the live webhook and the retry worker.
// ---------------------------------------------------------------------------

export type RazorpayEventPayload = {
  event: string;
  subscription?: RazorpaySubscription | null;
  payment?: RazorpayPayment | null;
  order?: RazorpayOrder | null;
};

/** Events we store and act on; everything else is acknowledged and dropped. */
export function isHandledRazorpayEvent(payload: RazorpayEventPayload): boolean {
  if (payload.event.startsWith("subscription.")) return Boolean(payload.subscription?.id);
  if (payload.event === "order.paid") return Boolean(payload.order?.id && payload.payment?.id);
  return payload.event === "refund.processed" && Boolean(payload.payment?.id);
}

export async function processRazorpayPayload(admin: Admin, payload: RazorpayEventPayload, source: Source): Promise<ProcessOutcome> {
  if (payload.event === "order.paid") {
    const res = await creditRazorpayOrder(admin, { order: payload.order!, payment: payload.payment!, source });
    if (res.ok) return { kind: "processed", alreadyProcessed: res.alreadyProcessed, creditsAdded: res.creditsAdded };
    return res.category === "non_retryable" ? { kind: "permanent", error: res.error } : { kind: "retry", category: res.category, error: res.error };
  }
  if (payload.event === "refund.processed") return await reverseRazorpayPayment(admin, payload.payment!);

  const { userId } = await resolveUserForSubscription(admin, payload.subscription!);
  if (!userId) return { kind: "retry", category: "mapping_pending", error: "user_mapping_not_committed" };
  return await processRazorpayEvent(admin, {
    event: payload.event,
    subscription: payload.subscription!,
    payment: payload.payment as { id?: string; order_id?: string; status?: string } | null,
    userId,
    source,
  });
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
    keys: RazorpayKeys;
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
    sub = await fetchRazorpaySubscription(input.subscriptionId, input.keys);
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }

  if (!subscriptionBelongsTo(sub, input.userId)) return { ok: false, error: "subscription_belongs_to_another_account" };

  // Always sync status so cancel/halt from provider is reflected quickly.
  await syncRazorpayLifecycle(admin, {
    userId: input.userId,
    subscription: sub,
    event: "reconcile.sync",
  });

  if (!subscriptionIsPaid(sub)) {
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
