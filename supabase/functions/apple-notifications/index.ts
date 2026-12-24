/**
 * App Store Server Notifications V2 webhook.
 *
 * Apple POSTs a single `signedPayload` JWS. We verify the signature + Apple root
 * chain, then react to the lifecycle event. A notification only says that
 * something changed: what the customer is entitled to is always re-read from
 * Apple, so late, repeated or out-of-order deliveries are safe. Crediting flows
 * through the idempotent `process_apple_payment` RPC, status changes through
 * `sync_apple_subscription_state`, refunded packs through
 * `reverse_topup_purchase`. Any failure answers 500 so Apple delivers again.
 */
import {
  appleAdmin,
  corsHeaders,
  decodeJwsPayload,
  jsonResponse,
  lookupAppleSubscription,
  verifyAndProcessApplePurchase,
  verifyAppleJws,
  type AppleTransaction,
} from "../_shared/apple-payments.ts";
import { appleNotificationAction, appleStanding } from "../_shared/payments/applePolicy.ts";

type NotificationPayload = {
  notificationType: string;
  subtype?: string;
  notificationUUID?: string;
  data?: {
    bundleId?: string;
    environment?: string;
    signedTransactionInfo?: string;
    signedRenewalInfo?: string;
    status?: number;
  };
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);

  let signedPayload = "";
  try {
    const body = await req.json();
    signedPayload = typeof body?.signedPayload === "string" ? body.signedPayload : "";
  } catch {
    return jsonResponse({ error: "Invalid JSON" }, 400);
  }
  if (!signedPayload) return jsonResponse({ error: "Missing signedPayload" }, 400);

  if (!(await verifyAppleJws(signedPayload))) {
    console.warn("apple notification signature rejected");
    return jsonResponse({ error: "Invalid signature" }, 401);
  }

  const payload = decodeJwsPayload<NotificationPayload>(signedPayload);
  const bundleId = Deno.env.get("APPLE_BUNDLE_ID");
  if (!bundleId) {
    console.error("apple notification rejected: APPLE_BUNDLE_ID is not set");
    return jsonResponse({ error: "Not configured" }, 500);
  }
  if (payload.data?.bundleId !== bundleId) {
    console.warn("apple notification bundle mismatch", { got: payload.data?.bundleId });
    return jsonResponse({ error: "Bundle mismatch" }, 401);
  }

  const admin = appleAdmin();
  const type = payload.notificationType;
  console.log("apple notification", { type, subtype: payload.subtype, uuid: payload.notificationUUID });

  if (type === "TEST") return jsonResponse({ ok: true, test: true });

  let tx: AppleTransaction | null = null;
  if (payload.data?.signedTransactionInfo && await verifyAppleJws(payload.data.signedTransactionInfo)) {
    tx = decodeJwsPayload<AppleTransaction>(payload.data.signedTransactionInfo);
  }
  if (!tx?.originalTransactionId) {
    console.warn("apple notification without transaction info", { type });
    return jsonResponse({ ok: true, ignored: true });
  }

  const action = appleNotificationAction(type, payload.subtype, tx.type);
  if (action === "ignore") {
    // A reversed refund of a credit pack needs a person: how much was taken
    // back is in credit_ledger (source "purchase_refund").
    if (type === "REFUND_REVERSED") console.error("apple refund reversed for a credit pack, review manually", { transactionId: tx.transactionId });
    return jsonResponse({ ok: true, ignored: type });
  }

  // Map the notification to the owning app user. Priority: appAccountToken
  // (set at purchase time, Apple's equivalent of obfuscatedAccountId), then the
  // stored subscription/purchase rows.
  let userId: string | null = null;
  if (tx.appAccountToken && /^[0-9a-f-]{36}$/i.test(tx.appAccountToken)) {
    const { data: owner } = await admin.from("profiles").select("id").eq("id", tx.appAccountToken.toLowerCase()).maybeSingle();
    userId = (owner as { id?: string } | null)?.id ?? null;
  }
  if (!userId) {
    const { data: sub } = await admin
      .from("apple_subscriptions")
      .select("user_id")
      .eq("original_transaction_id", tx.originalTransactionId)
      .maybeSingle();
    userId = (sub as { user_id?: string } | null)?.user_id ?? null;
  }
  if (!userId) {
    const { data: purchase } = await admin
      .from("apple_purchases")
      .select("user_id")
      .eq("original_transaction_id", tx.originalTransactionId)
      .limit(1)
      .maybeSingle();
    userId = (purchase as { user_id?: string } | null)?.user_id ?? null;
  }

  const must = ({ error }: { error: { message: string } | null }) => { if (error) throw new Error(error.message); };

  try {
    if (action === "refund_pack") {
      const { data, error } = await admin.rpc("reverse_topup_purchase", {
        _purchase_token: `apple:${tx.transactionId}`,
        _reason: `apple_${type.toLowerCase()}`,
      });
      must({ error });
      return jsonResponse({ ok: true, result: data });
    }

    // Keep the refunded period from being granted again, or allow it once more.
    if (action === "refund_subscription" || action === "unrefund_subscription") {
      const refunded = action === "refund_subscription";
      must(await admin.from("apple_purchases").update({ purchase_state: refunded ? "refunded" : "verified" }).eq("transaction_id", tx.transactionId));
      must(await admin.from("purchases").update({ status: refunded ? "revoked" : "credited" }).eq("purchase_token", `apple:${tx.transactionId}`));
    }

    if (action === "credit" || action === "unrefund_subscription") {
      if (!userId) {
        console.warn("apple notification unmapped user — will be healed on next app restore", { type, originalTransactionId: tx.originalTransactionId });
        return jsonResponse({ ok: true, unmapped: true });
      }
      const result = await verifyAndProcessApplePurchase({
        userId,
        transactionId: tx.transactionId,
        source: "notification",
      });
      // Not credited because something was unavailable: ask Apple to deliver again.
      if ((result as { retryable?: boolean })?.retryable) throw new Error(String((result as { error?: string }).error ?? "retryable"));
      return jsonResponse({ ok: true, result });
    }

    // A refund may concern an old period while a newer one is still paid, so
    // the current state comes from Apple, not from this notification.
    const live = await lookupAppleSubscription(tx.originalTransactionId);
    if (!live) throw new Error("Apple returned no subscription state");
    const { state, expiresAt } = appleStanding(live);
    const { data, error } = await admin.rpc("sync_apple_subscription_state", {
      _original_transaction_id: tx.originalTransactionId,
      _status: state,
      _expires_at: expiresAt,
      _auto_renew: live.autoRenew,
      _product_id: live.transaction?.productId ?? tx.productId ?? null,
      _raw: { notificationType: type, subtype: payload.subtype ?? null, notificationUUID: payload.notificationUUID ?? null, transaction: live.transaction ?? tx },
    });
    must({ error });
    return jsonResponse({ ok: true, status: state, result: data });
  } catch (err) {
    console.error("apple notification handling failed", { type, error: err instanceof Error ? err.message : String(err) });
    // 500 makes Apple retry the notification (Apple retries up to 5 times).
    return jsonResponse({ error: "handler_failed" }, 500);
  }
});
