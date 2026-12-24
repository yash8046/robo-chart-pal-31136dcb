import { rejectUntrustedJobCaller } from "../_shared/auth/cronGuard.ts";
// reconcile-razorpay-subscriptions
//
// Hourly safety net for Razorpay subscriptions. Runs even when RTDN is
// silent, and answers "did any subscription's paid cycle advance without a
// webhook ever landing?"
//
// Scans local `user_subscriptions` rows with a `razorpay_subscription_id`
// whose local `billing_cycle_end` is either:
//   - within the past 3 days   (may have renewed but webhook was missed), or
//   - within the next 24 hours (about to renew — cheap early confirmation).
// Also rescans subs in halted/paused status so recovery is picked up, and
// recently created ones so a paid checkout is found without any webhook.
//
// For each, fetches Razorpay authoritative state and runs the shared
// reconciler, which routes credit grants ONLY through the Phase-B cycle-key
// pipeline — so calling this endpoint N times is safe.
//
// Never modifies existing paid users beyond what the shared entitlement
// path already does. Never bulk resets balances.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { corsHeaders, jsonResponse } from "../_shared/google-play-payments.ts";
import { razorpayKeys } from "../_shared/payments/razorpay.ts";
import { reconcileRazorpaySubscription } from "../_shared/payments/razorpayProcessor.ts";

const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const MAX_ROWS_PER_RUN = 100;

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

  const keys = await razorpayKeys();
  if (!keys) {
    return jsonResponse({ success: false, error: "razorpay_not_configured" }, 500);
  }

  const admin = createClient(supabaseUrl, serviceRoleKey);
  const now = new Date();
  const lookAheadIso = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString();
  const lookBehindIso = new Date(now.getTime() - 3 * 24 * 60 * 60 * 1000).toISOString();

  const { data: rows, error } = await admin
    .from("user_subscriptions")
    .select("user_id, razorpay_subscription_id, razorpay_subscription_status, billing_cycle_end")
    .not("razorpay_subscription_id", "is", null)
    .or([
      // Recently renewed or about to renew.
      `and(billing_cycle_end.gte.${lookBehindIso},billing_cycle_end.lte.${lookAheadIso})`,
      // At-risk lifecycle states — always re-check.
      "razorpay_subscription_status.in.(halted,paused,authenticated,pending)",
      // Paid at checkout, but neither the browser nor a webhook reported it.
      `and(razorpay_subscription_status.eq.created,updated_at.gte.${lookBehindIso})`,
    ].join(","))
    .limit(MAX_ROWS_PER_RUN);

  if (error) {
    console.error("reconcile-razorpay-subscriptions query failed", error);
    return jsonResponse({ success: false, error: error.message }, 500);
  }

  const candidates = rows ?? [];
  const summary = { scanned: candidates.length, ok: 0, cycle_advanced: 0, errors: 0 };
  const errors: unknown[] = [];

  for (const row of candidates) {
    try {
      const res = await reconcileRazorpaySubscription(admin, {
        userId: row.user_id as string,
        subscriptionId: row.razorpay_subscription_id as string,
        keys,
      });
      if (!res.ok) {
        summary.errors++;
        errors.push({ subId: row.razorpay_subscription_id, error: res.error });
        continue;
      }
      summary.ok++;
      if (res.cycle_advanced) summary.cycle_advanced++;
    } catch (err) {
      summary.errors++;
      errors.push({
        subId: row.razorpay_subscription_id,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  console.log("reconcile-razorpay-subscriptions summary", summary);
  return jsonResponse({ success: true, summary, errors: errors.slice(0, 20) });
});
