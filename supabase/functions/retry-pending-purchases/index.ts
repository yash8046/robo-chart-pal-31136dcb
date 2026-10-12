import { isTrustedJobCaller } from "../_shared/auth/cronGuard.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { corsHeaders, jsonResponse, verifyAndProcessGooglePlayPurchase } from "../_shared/google-play-payments.ts";

const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

type PendingGooglePlayPurchase = {
  user_id: string;
  product_id: string;
  product_type: "subs" | "inapp";
  purchase_token: string;
  order_id: string | null;
  quantity?: number | null;
};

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
    .select("user_id,product_id,product_type,purchase_token,order_id,quantity")
    .in("purchase_state", ["pending_verification", "credited_pending_verification"])
    .order("updated_at", { ascending: true })
    .limit(limit);

  if (error) {
    console.error("pending purchase retry fetch failed", { error: error.message });
    return jsonResponse({ success: false, error: error.message }, 500);
  }

  const results: Array<Record<string, unknown>> = [];
  let recovered = 0;
  let stillPending = 0;
  let failed = 0;

  let abortedForConfig = false;
  for (const purchase of (pending ?? []) as PendingGooglePlayPurchase[]) {
    if (abortedForConfig) {
      stillPending += 1;
      results.push({ purchaseToken: purchase.purchase_token, status: "skipped_config_error" });
      continue;
    }
    
    try {
      if (!purchase.user_id || !purchase.product_id || !purchase.purchase_token || !["subs", "inapp"].includes(purchase.product_type)) {
        failed += 1;
        results.push({ purchaseToken: purchase.purchase_token, status: "invalid_pending_row" });
        console.warn("pending purchase retry skipped invalid row", purchase);
        continue;
      }

      const result = await verifyAndProcessGooglePlayPurchase({
        userId: purchase.user_id,
        productId: purchase.product_id,
        quantity: purchase.quantity ?? 1,
        purchaseToken: purchase.purchase_token,
        orderId: purchase.order_id,
        productType: purchase.product_type,
        source: "retry_job",
      });

      if (result.success && result.googleVerifiedNow === true && !result.pending && !result.pendingVerification) {
        await admin
          .from("google_play_purchases")
          .update({ purchase_state: "credits_granted", updated_at: new Date().toISOString() })
          .eq("purchase_token", purchase.purchase_token)
          .eq("purchase_state", "credited_pending_verification");
        await admin
          .from("purchases")
          .update({ status: "credited", updated_at: new Date().toISOString() })
          .eq("purchase_token", purchase.purchase_token)
          .eq("status", "credited_pending_verification");
        recovered += 1;
        console.log("pending purchase recovered", { purchaseToken: purchase.purchase_token });
        results.push({ purchaseToken: purchase.purchase_token, status: "recovered", result });
      } else {
        stillPending += 1;
        
        results.push({ purchaseToken: purchase.purchase_token, status: "pending", result });
      }
    } catch (err) {
      failed += 1;
      const message = err instanceof Error ? err.message : String(err);
      console.warn("pending purchase retry failed", { purchaseToken: purchase.purchase_token, error: message });
      results.push({ purchaseToken: purchase.purchase_token, status: "failed", error: message });
      // If Google returns a permission/config error, every subsequent row will
      // fail the same way. Abort the batch immediately so the edge function
      // doesn't spin through the full page and hit the 504 timeout.
      if (/PERMISSION_DENIED|permissionDenied|insufficient permissions|SERVICE_DISABLED|Android Developer API|Google auth failed|401/i.test(message)) {
        console.error("retry-pending-purchases aborting batch due to Google config error", { message });
        abortedForConfig = true;
      }
    }
  }

  return jsonResponse({
    success: true,
    checked: pending?.length ?? 0,
    recovered,
    stillPending,
    failed,
    abortedForConfig,
    results,
  });
});
