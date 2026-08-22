/**
 * App Store Server Notifications V2 webhook.
 *
 * Apple POSTs a single `signedPayload` JWS. We verify the signature + Apple root
 * chain, then react to the lifecycle event. Crediting always flows through the
 * idempotent `process_apple_payment` RPC, and status changes through
 * `sync_apple_subscription_state`, so replayed notifications are safe.
 */
import {
  appleAdmin,
  corsHeaders,
  decodeJwsPayload,
  jsonResponse,
  mapAppleStatus,
  verifyAndProcessApplePurchase,
  verifyAppleJws,
  type AppleTransaction,
} from "../_shared/apple-payments.ts";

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

const CREDIT_EVENTS = new Set(["SUBSCRIBED", "DID_RENEW", "OFFER_REDEEMED", "ONE_TIME_CHARGE"]);
const EXPIRE_EVENTS = new Set(["EXPIRED", "REFUND", "REVOKE", "GRACE_PERIOD_EXPIRED"]);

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
  if (bundleId && payload.data?.bundleId && payload.data.bundleId !== bundleId) {
    console.warn("apple notification bundle mismatch", { got: payload.data.bundleId });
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

  let autoRenew = true;
  if (payload.data?.signedRenewalInfo && await verifyAppleJws(payload.data.signedRenewalInfo)) {
    const renewal = decodeJwsPayload<any>(payload.data.signedRenewalInfo);
    autoRenew = Number(renewal?.autoRenewStatus ?? 1) === 1;
  }

  // Map the notification to the owning app user. Priority: appAccountToken
  // (set at purchase time, Apple's equivalent of obfuscatedAccountId), then the
  // stored subscription/purchase rows.
  let userId: string | null = null;
  if (tx.appAccountToken && /^[0-9a-f-]{36}$/i.test(tx.appAccountToken)) {
    userId = tx.appAccountToken;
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

  try {
    if (CREDIT_EVENTS.has(type)) {
      if (!userId) {
        console.warn("apple notification unmapped user — will be healed on next app restore", { type, originalTransactionId: tx.originalTransactionId });
        return jsonResponse({ ok: true, unmapped: true });
      }
      const result = await verifyAndProcessApplePurchase({
        userId,
        transactionId: tx.transactionId,
        source: "notification",
      });
      return jsonResponse({ ok: true, result });
    }

    if (EXPIRE_EVENTS.has(type) || type === "DID_CHANGE_RENEWAL_STATUS" || type === "DID_FAIL_TO_RENEW") {
      const status = EXPIRE_EVENTS.has(type)
        ? (type === "REVOKE" || type === "REFUND" ? "revoked" : "expired")
        : type === "DID_FAIL_TO_RENEW"
          ? (payload.subtype === "GRACE_PERIOD" ? "grace" : "billing_retry")
          : mapAppleStatus(Number(payload.data?.status ?? 1));

      const { data, error } = await admin.rpc("sync_apple_subscription_state", {
        _original_transaction_id: tx.originalTransactionId,
        _status: status,
        _expires_at: tx.expiresDate ? new Date(tx.expiresDate).toISOString() : null,
        _auto_renew: autoRenew,
        _product_id: tx.productId ?? null,
        _raw: { ...payload, transaction: tx },
      });
      if (error) console.error("apple sync failed", { error: error.message });
      return jsonResponse({ ok: true, status, result: data });
    }

    return jsonResponse({ ok: true, ignored: type });
  } catch (err) {
    console.error("apple notification handling failed", { type, error: err instanceof Error ? err.message : String(err) });
    // 500 makes Apple retry the notification (Apple retries up to 5 times).
    return jsonResponse({ error: "handler_failed" }, 500);
  }
});
