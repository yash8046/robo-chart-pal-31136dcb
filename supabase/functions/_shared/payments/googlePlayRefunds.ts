// _shared/payments/googlePlayRefunds.ts
// One place that reacts to a purchase Google refunded, revoked or charged back.
// Used by the RTDN webhook and by the hourly voided-purchases sweep, so a
// refund is honoured even when notifications are not being delivered.

import type { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { getGoogleAccessToken, verifySubscription } from "../google-play-payments.ts";
import { isDefinitiveGoogleRejection, maskToken, PRODUCT_TO_PLAN, resolveVerifiedSubscription, subscriptionStanding } from "./googlePlayPolicy.ts";

type Admin = ReturnType<typeof createClient>;

export type VoidResult = { ok: boolean; status: "unknown_purchase" | "already_voided" | "still_active" | "voided"; error?: string; userId?: string; productId?: string };

/**
 * Idempotent. Subscriptions lose the plan this token paid for (a newer token's
 * plan is left alone); credit packs lose the unspent part of what they granted.
 * Throws only when Google could not be asked, so the caller can retry.
 */
export async function voidGooglePlayPurchase(admin: Admin, purchaseToken: string): Promise<VoidResult> {
  const { data: row, error } = await admin
    .from("google_play_purchases")
    .select("user_id,product_id,product_type,purchase_state")
    .eq("purchase_token", purchaseToken)
    .maybeSingle();
  if (error) return { ok: false, status: "unknown_purchase", error: error.message };
  if (!row) return { ok: true, status: "unknown_purchase" };
  const owner = { userId: row.user_id as string, productId: row.product_id as string };
  if (["voided", "revoked"].includes(row.purchase_state)) return { ok: true, status: "already_voided", ...owner };

  if (row.product_type === "subs") {
    // One token covers every renewal, and the refunded order may be an old one.
    // Google's current state says whether the subscription itself has ended.
    try {
      const verified = await verifySubscription(await getGoogleAccessToken(), purchaseToken);
      const expiresAt = resolveVerifiedSubscription(verified, row.product_id)?.expiresAt ?? null;
      if (subscriptionStanding(verified?.subscriptionState ?? "", expiresAt) === "entitled") {
        return { ok: true, status: "still_active", ...owner };
      }
    } catch (err) {
      if (!isDefinitiveGoogleRejection(err)) throw err;
    }
    const { error: markError } = await admin.rpc("mark_google_play_entitlement_state", {
      _user_id: row.user_id,
      _purchase_token: purchaseToken,
      _product_id: row.product_id,
      _plan: PRODUCT_TO_PLAN[row.product_id]?.plan ?? null,
      _google_state: "SUBSCRIPTION_STATE_REVOKED",
      _expiry_time: new Date().toISOString(),
      _auto_renewing: false,
      _cancel_reason: "refund",
    });
    if (markError) return { ok: false, status: "voided", error: markError.message, ...owner };
    const { error: ledgerError } = await admin.from("purchases").update({ status: "revoked" }).eq("purchase_token", purchaseToken);
    if (ledgerError) return { ok: false, status: "voided", error: ledgerError.message, ...owner };
  } else {
    const { data: clawback, error: clawError } = await admin.rpc("reverse_topup_purchase", { _purchase_token: purchaseToken, _reason: "google_play_voided" });
    if (clawError) return { ok: false, status: "voided", error: clawError.message, ...owner };
    console.log("google play top-up reversed", { tokenRef: maskToken(purchaseToken), result: clawback });
  }
  return { ok: true, status: "voided", ...owner };
}
