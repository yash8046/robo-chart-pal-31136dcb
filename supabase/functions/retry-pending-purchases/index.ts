// retry-pending-purchases
//
// Finishes purchases Google could not confirm when the app reported them
// (outage, quota, cash payment still pending). Runs every 15 minutes.
//
// A row leaves the queue in one of two ways: Google confirms it (granted once
// by the shared pipeline) or Google says it can never be granted, in which case
// it is parked in a terminal state so it stops consuming API calls.
import { isTrustedJobCaller } from "../_shared/auth/cronGuard.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { corsHeaders, jsonResponse, maskToken, verifyAndProcessGooglePlayPurchase } from "../_shared/google-play-payments.ts";
import { isDefinitiveGoogleRejection } from "../_shared/payments/googlePlayPolicy.ts";

const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

type PendingGooglePlayPurchase = {
  user_id: string;
  product_id: string;
  product_type: "subs" | "inapp";
  purchase_token: string;
  order_id: string | null;
};

const PENDING_STATES = ["pending_verification", "credited_pending_verification"];

function getRetryLimit(body: unknown) {
  const requested = typeof body === "object" && body && "limit" in body ? Number((body as { limit?: unknown }).limit) : 25;
  if (!Number.isFinite(requested)) return 25;
  return Math.max(1, Math.min(50, Math.floor(requested)));
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return jsonResponse({ success: false, error: "Method not allowed" }, 405);

  // Scheduler (x-cron-secret) / service role via the shared guard, or the
  // legacy x-retry-secret for manual admin runs. Anyone else is rejected.
  const legacySecret = Deno.env.get("RETRY_PENDING_PURCHASES_SECRET") ?? "";
  const presented = req.headers.get("x-retry-secret") ?? "";
  const legacyOk = legacySecret.length >= 16 && presented.length === legacySecret.length &&
    [...legacySecret].reduce((d, ch, i) => d | (ch.charCodeAt(0) ^ presented.charCodeAt(i)), 0) === 0;
  if (!legacyOk && !(await isTrustedJobCaller(req))) {
    return jsonResponse({ success: false, error: "unauthorized" }, 401);
  }

  const body = await req.json().catch(() => ({}));
  const limit = getRetryLimit(body);
  const admin = createClient(supabaseUrl, serviceRoleKey);

  const { data: pending, error } = await admin
    .from("google_play_purchases")
    .select("user_id,product_id,product_type,purchase_token,order_id")
    .in("purchase_state", PENDING_STATES)
    .order("updated_at", { ascending: true })
    .limit(limit);

  if (error) {
    console.error("pending purchase retry fetch failed", { error: error.message });
    return jsonResponse({ success: false, error: error.message }, 500);
  }

  /** Take a row out of the queue for good. The purchases ledger is left as is. */
  const park = async (purchaseToken: string, state: string) => {
    const { error: parkError } = await admin.from("google_play_purchases")
      .update({ purchase_state: state, updated_at: new Date().toISOString() })
      .eq("purchase_token", purchaseToken).in("purchase_state", PENDING_STATES);
    if (parkError) console.error("pending purchase park failed", { tokenRef: maskToken(purchaseToken), error: parkError.message });
  };

  const results: Array<Record<string, unknown>> = [];
  const summary = { recovered: 0, stillPending: 0, parked: 0, failed: 0 };
  let aborted = false;

  for (const purchase of (pending ?? []) as PendingGooglePlayPurchase[]) {
    const tokenRef = maskToken(purchase.purchase_token);
    if (aborted) {
      summary.stillPending += 1;
      results.push({ tokenRef, status: "skipped_google_unavailable" });
      continue;
    }

    try {
      const result = await verifyAndProcessGooglePlayPurchase({
        userId: purchase.user_id,
        productId: purchase.product_id,
        purchaseToken: purchase.purchase_token,
        orderId: purchase.order_id,
        productType: purchase.product_type,
        source: "retry_job",
      }) as Record<string, unknown>;

      if (result.success && result.googleVerifiedNow === true && !result.pending) {
        summary.recovered += 1;
        console.log("pending purchase recovered", { tokenRef });
        results.push({ tokenRef, status: "recovered" });
      } else if (result.googleVerifiedNow === true && result.retryable === false) {
        await park(purchase.purchase_token, String(result.status));
        summary.parked += 1;
        results.push({ tokenRef, status: result.status });
      } else if (result.status === "purchase_token_owned_by_other_user") {
        await park(purchase.purchase_token, "verification_rejected");
        summary.parked += 1;
        results.push({ tokenRef, status: result.status });
      } else {
        summary.stillPending += 1;
        results.push({ tokenRef, status: "pending" });
        // Google is unreachable: stop here. The row moved to the back of the
        // queue, so the next run starts with a different one.
        if (result.googleUnavailable === true) aborted = true;
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (isDefinitiveGoogleRejection(err)) {
        await park(purchase.purchase_token, "verification_rejected");
        summary.parked += 1;
        results.push({ tokenRef, status: "verification_rejected" });
        continue;
      }
      summary.failed += 1;
      console.warn("pending purchase retry failed", { tokenRef, error: message });
      results.push({ tokenRef, status: "failed", error: message.slice(0, 200) });
    }
  }

  return jsonResponse({ success: true, checked: pending?.length ?? 0, ...summary, aborted, results });
});
