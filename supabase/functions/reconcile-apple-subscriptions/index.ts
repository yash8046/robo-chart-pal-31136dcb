import { rejectUntrustedJobCaller } from "../_shared/auth/cronGuard.ts";
/**
 * Safety-net reconciler for Apple subscriptions (mirrors reconcile-play-subscriptions).
 * Re-queries the App Store Server API for every tracked subscription that is
 * active/expiring and syncs the entitlement state. Idempotent by design.
 */
import {
  appleAdmin,
  corsHeaders,
  jsonResponse,
  lookupAppleSubscription,
  mapAppleStatus,
  verifyAndProcessApplePurchase,
} from "../_shared/apple-payments.ts";

Deno.serve(async (req) => {
  // Scheduler/backend-only job: reject anonymous and ordinary signed-in callers.
  if (req.method !== "OPTIONS") {
    const denied = await rejectUntrustedJobCaller(req, corsHeaders);
    if (denied) return denied;
  }
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const admin = appleAdmin();
  const { data: subs, error } = await admin
    .from("apple_subscriptions")
    .select("user_id,original_transaction_id,status,expires_at")
    .in("status", ["active", "grace", "billing_retry"])
    .order("expires_at", { ascending: true })
    .limit(200);

  if (error) return jsonResponse({ ok: false, error: error.message }, 500);

  let checked = 0;
  let updated = 0;
  let renewed = 0;
  const errors: string[] = [];

  for (const sub of subs ?? []) {
    checked += 1;
    try {
      const status = await lookupAppleSubscription(sub.original_transaction_id as string);
      if (!status) continue;
      const mapped = mapAppleStatus(status.status);
      const expiresAt = status.transaction?.expiresDate
        ? new Date(status.transaction.expiresDate).toISOString()
        : null;

      // A renewal we never saw (missed notification): credit it idempotently.
      if (mapped === "active" && status.transaction?.transactionId) {
        const result = await verifyAndProcessApplePurchase({
          userId: sub.user_id as string,
          transactionId: status.transaction.transactionId,
          source: "reconcile",
        });
        if ((result as any)?.creditsAdded > 0) renewed += 1;
      }

      const { error: syncError } = await admin.rpc("sync_apple_subscription_state", {
        _original_transaction_id: sub.original_transaction_id,
        _status: mapped,
        _expires_at: expiresAt,
        _auto_renew: status.autoRenew,
        _product_id: status.transaction?.productId ?? null,
        _raw: { source: "reconcile", status: status.status, environment: status.environment },
      });
      if (syncError) errors.push(syncError.message);
      else updated += 1;
    } catch (err) {
      errors.push(err instanceof Error ? err.message : String(err));
    }
  }

  console.log("apple reconcile complete", { checked, updated, renewed, errors: errors.length });
  return jsonResponse({ ok: true, checked, updated, renewed, errors: errors.slice(0, 5) });
});
