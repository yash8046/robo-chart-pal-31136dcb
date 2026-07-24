// _shared/payments/reconcileGooglePlay.ts
//
// Server-side authoritative reconciliation of a single Google Play
// subscription with the Play Developer API v2 (subscriptionsv2.get).
//
// Guarantees for the caller:
//   - Local entitlement/subscription state reflects Google's authoritative
//     subscriptionState + expiryTime, never the local wall clock.
//   - Users in ACTIVE, IN_GRACE_PERIOD, ON_HOLD, PAUSED, or CANCELED-with-
//     future-expiry keep Premium.
//   - Users are downgraded ONLY when Google reports EXPIRED / REVOKED, or
//     when Google's own expiryTime has passed.
//   - Renewal credits are granted at most once per billing cycle by
//     delegating to verifyAndProcessGooglePlayPurchase(), which uses the
//     existing cycle-key idempotency (`${productId}:${expiryTime}`).
//     Entering grace or on-hold NEVER triggers a credit grant.
//
// This helper is intentionally read-mostly + one-write-per-run so it is
// safe to call from RTDN handlers, hourly cron reconciliation, and manual
// admin diagnostics without risk of duplicated grants.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import {
  getGoogleAccessToken,
  PRODUCT_TO_PLAN,
  verifyAndProcessGooglePlayPurchase,
  verifySubscription,
} from "../google-play-payments.ts";

type Admin = ReturnType<typeof createClient>;

export type ReconcileInput = {
  userId: string;
  purchaseToken: string;
  productId: string;
  orderId?: string | null;
  quantity?: number | null;
  /** Where the reconcile was triggered from — for observability only. */
  source: "rtdn_webhook" | "cron" | "manual";
};

export type ReconcileResult = {
  ok: boolean;
  google_state?: string;
  local_status?: string;
  kept_premium?: boolean;
  granted_credits?: boolean;
  credits_added?: number;
  expiry?: string | null;
  cycle_changed?: boolean;
  error?: string;
};

/**
 * Determine whether the Google response represents a NEW paid billing cycle
 * relative to what we last stored — the only signal that should ever cause
 * renewal credits to be granted.
 */
async function isNewPaidCycle(
  admin: Admin,
  purchaseToken: string,
  incomingExpiry: string | null,
): Promise<boolean> {
  if (!incomingExpiry) return false;
  const { data } = await admin
    .from("google_play_purchases")
    .select("expires_at, purchase_state")
    .eq("purchase_token", purchaseToken)
    .maybeSingle();
  if (!data) return true; // never seen this cycle
  const prevExpiry = data.expires_at as string | null;
  if (!prevExpiry) return true;
  // A new cycle means Google's expiryTime moved forward. Grace-period
  // extensions of the SAME cycle keep the same expiryTime and therefore
  // must not trigger a grant.
  return new Date(incomingExpiry).getTime() > new Date(prevExpiry).getTime();
}

/**
 * Reconcile ONE Google Play subscription against authoritative Google state.
 * Never throws for provider-side conditions — callers should treat a thrown
 * error as a transient issue safe to retry.
 */
export async function reconcileGooglePlaySubscription(
  admin: Admin,
  input: ReconcileInput,
): Promise<ReconcileResult> {
  const plan = PRODUCT_TO_PLAN[input.productId];
  if (!plan) {
    return { ok: false, error: `unknown_product:${input.productId}` };
  }

  const accessToken = await getGoogleAccessToken();
  const verified = await verifySubscription(accessToken, input.purchaseToken);

  const googleState: string = verified?.subscriptionState ?? "SUBSCRIPTION_STATE_UNSPECIFIED";
  const lineItems: any[] = Array.isArray(verified?.lineItems) ? verified.lineItems : [];
  const lineItem = lineItems.find((li) => li?.productId === input.productId) ?? lineItems[0] ?? null;
  const expiryTime: string | null = lineItem?.expiryTime ?? null;
  const autoRenewing: boolean = Boolean(lineItem?.autoRenewingPlan);

  // Decide whether Google says the user is still entitled RIGHT NOW.
  const stillEntitled =
    googleState === "SUBSCRIPTION_STATE_ACTIVE" ||
    (["SUBSCRIPTION_STATE_IN_GRACE_PERIOD", "SUBSCRIPTION_STATE_ON_HOLD",
       "SUBSCRIPTION_STATE_PAUSED", "SUBSCRIPTION_STATE_CANCELED"].includes(googleState) &&
      !!expiryTime && new Date(expiryTime).getTime() > Date.now());

  // If Google says ACTIVE and this looks like a NEW paid cycle (expiryTime
  // moved forward vs what we stored), route through the full purchase
  // pipeline — that path owns cycle-idempotent credit granting.
  let grantedCredits = false;
  let creditsAdded = 0;
  let cycleChanged = false;

  if (googleState === "SUBSCRIPTION_STATE_ACTIVE") {
    cycleChanged = await isNewPaidCycle(admin, input.purchaseToken, expiryTime);
    if (cycleChanged) {
      try {
        const result = await verifyAndProcessGooglePlayPurchase({
          userId: input.userId,
          productId: input.productId,
          quantity: input.quantity ?? 1,
          purchaseToken: input.purchaseToken,
          orderId: input.orderId ?? null,
          productType: "subs",
          source: "retry_job",
        });
        // `verifyAndProcessGooglePlayPurchase` runs inside
        // process_google_play_payment which enforces cycle idempotency via
        // `${productId}:${expiryTime}` — a duplicate returns credits_added=0.
        creditsAdded = Number(
          (result as any)?.credits_added ??
          (result as any)?.creditsAdded ?? 0,
        );
        grantedCredits = creditsAdded > 0;
      } catch (err) {
        console.warn("reconcile: cycle re-verification threw", {
          purchaseToken: input.purchaseToken,
          err: err instanceof Error ? err.message : String(err),
        });
        // Fall through to state sync — do NOT credit on failure.
      }
    }
  }

  // Whether or not we granted credits, always reflect authoritative state.
  // The DB helper decides keep-premium vs downgrade based purely on Google.
  const { data: markResult, error: markErr } = await admin.rpc(
    "mark_google_play_entitlement_state",
    {
      _user_id: input.userId,
      _purchase_token: input.purchaseToken,
      _product_id: input.productId,
      _plan: plan.plan,
      _google_state: googleState,
      _expiry_time: expiryTime,
      _auto_renewing: autoRenewing,
      _cancel_reason: verified?.canceledStateContext?.userInitiatedCancellation ? "user" :
                      verified?.canceledStateContext?.systemInitiatedCancellation ? "system" :
                      verified?.canceledStateContext?.developerInitiatedCancellation ? "developer" :
                      verified?.canceledStateContext?.replacementCancellation ? "replacement" :
                      null,
    },
  );
  if (markErr) {
    return {
      ok: false,
      google_state: googleState,
      expiry: expiryTime,
      error: markErr.message,
    };
  }

  const localStatus = (markResult as any)?.status ?? null;
  const keptPremium = Boolean((markResult as any)?.kept_premium);

  console.log("reconcile:play_subscription", {
    source: input.source,
    userId: input.userId,
    purchaseToken: input.purchaseToken,
    productId: input.productId,
    googleState,
    localStatus,
    keptPremium,
    stillEntitled,
    cycleChanged,
    grantedCredits,
    creditsAdded,
    expiry: expiryTime,
  });

  return {
    ok: true,
    google_state: googleState,
    local_status: localStatus,
    kept_premium: keptPremium,
    granted_credits: grantedCredits,
    credits_added: creditsAdded,
    expiry: expiryTime,
    cycle_changed: cycleChanged,
  };
}
