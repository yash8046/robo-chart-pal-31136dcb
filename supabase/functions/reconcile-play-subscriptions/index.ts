import { rejectUntrustedJobCaller } from "../_shared/auth/cronGuard.ts";
// reconcile-play-subscriptions
// Hourly cron: re-verifies Google Play subscriptions with authoritative
// Google state so grace / hold / cancel-with-future-expiry are respected
// and expired ones downgrade even when RTDN was missed.
//
// Scans:
//   - subs approaching expiry           (next 24h)
//   - subs whose local expiry just passed (past 3 days)
//   - subs already in grace / on_hold / paused / cancelled  (any age)
//
// All decisions come from `reconcileGooglePlaySubscription` which calls
// Google's subscriptionsv2.get. This job never grants credits directly;
// credit granting flows through verifyAndProcessGooglePlayPurchase, which
// enforces cycle idempotency.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { corsHeaders, jsonResponse } from "../_shared/google-play-payments.ts";
import { reconcileGooglePlaySubscription } from "../_shared/payments/reconcileGooglePlay.ts";

const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const MAX_ROWS_PER_RUN = 200;

Deno.serve(async (req) => {
  // Scheduler/backend-only job: reject anonymous and ordinary signed-in callers.
  if (req.method !== "OPTIONS") {
    const denied = await rejectUntrustedJobCaller(req, corsHeaders);
    if (denied) return denied;
  }
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST" && req.method !== "GET") {
    return jsonResponse({ success: false, error: "Method not allowed" }, 405);
  }

  const admin = createClient(supabaseUrl, serviceRoleKey);
  const now = new Date();
  const lookAheadIso = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString();
  const lookBehindIso = new Date(now.getTime() - 3 * 24 * 60 * 60 * 1000).toISOString();

  // Fetch candidates. `google_play_purchases` rows are the persistent
  // per-purchase-token record — includes subscription lifecycle state.
  const { data: rows, error } = await admin
    .from("google_play_purchases")
    .select("user_id, purchase_token, product_id, order_id, quantity, expires_at, purchase_state, product_type")
    .eq("product_type", "subs")
    .or([
      // Grace / hold / paused / cancelled — always re-check.
      // Unverified purchases (store unreachable) — retry until Google confirms.
      "purchase_state.in.(grace,on_hold,paused,cancelled,pending_verification,credited_pending_verification)",
      // Nearing expiry.
      `and(expires_at.gte.${now.toISOString()},expires_at.lte.${lookAheadIso})`,
      // Recently expired — catch missed RTDN.
      `and(expires_at.gte.${lookBehindIso},expires_at.lte.${now.toISOString()})`,
    ].join(","))
    .limit(MAX_ROWS_PER_RUN);

  if (error) {
    console.error("reconcile-play-subscriptions: query failed", error);
    return jsonResponse({ success: false, error: error.message }, 500);
  }

  const candidates = rows ?? [];
  const summary = { scanned: candidates.length, ok: 0, kept_premium: 0, downgraded: 0, granted_credits: 0, errors: 0 };
  const errors: unknown[] = [];

  for (const row of candidates) {
    try {
      const result = await reconcileGooglePlaySubscription(admin, {
        userId: row.user_id as string,
        purchaseToken: row.purchase_token as string,
        productId: row.product_id as string,
        orderId: (row.order_id as string | null) ?? null,
        quantity: (row.quantity as number | null) ?? 1,
        source: "cron",
      });
      if (!result.ok) {
        summary.errors++;
        errors.push({ purchaseToken: row.purchase_token, error: result.error });
        continue;
      }
      summary.ok++;
      if (result.kept_premium) summary.kept_premium++;
      else summary.downgraded++;
      if (result.granted_credits) summary.granted_credits++;
    } catch (err) {
      summary.errors++;
      errors.push({
        purchaseToken: row.purchase_token,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  console.log("reconcile-play-subscriptions: run summary", summary);
  return jsonResponse({ success: true, summary, errors: errors.slice(0, 20) });
});
