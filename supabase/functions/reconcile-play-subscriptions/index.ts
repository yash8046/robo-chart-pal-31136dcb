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
//   - subs still backing a paid entitlement whose period has ended (any age)
//
// It also sweeps Google's voided-purchases list, so refunds and chargebacks are
// honoured even when no RTDN arrives.
//
// All decisions come from `reconcileGooglePlaySubscription` which calls
// Google's subscriptionsv2.get. This job never grants credits directly;
// credit granting flows through verifyAndProcessGooglePlayPurchase, which
// enforces cycle idempotency.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { corsHeaders, getGoogleAccessToken, jsonResponse, listVoidedPurchases, maskToken } from "../_shared/google-play-payments.ts";
import { GooglePlayApiError } from "../_shared/payments/googlePlayPolicy.ts";
import { voidGooglePlayPurchase } from "../_shared/payments/googlePlayRefunds.ts";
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

  // Entitlements that outlived their period: only Google may end or extend them.
  const { data: overdue, error: overdueError } = await admin
    .from("user_entitlements")
    .select("purchase_token")
    .eq("source", "google_play")
    .neq("plan", "starter")
    .in("status", ["active", "trial", "grace", "cancelled", "on_hold", "paused"])
    .lt("current_period_end", now.toISOString())
    .not("purchase_token", "is", null)
    .limit(50);
  if (overdueError) console.error("reconcile-play-subscriptions: overdue query failed", overdueError.message);

  // Fetch candidates. `google_play_purchases` rows are the persistent
  // per-purchase-token record — includes subscription lifecycle state.
  const columns = "user_id, purchase_token, product_id, order_id, purchase_state";
  const { data: rows, error } = await admin
    .from("google_play_purchases")
    .select(columns)
    .eq("product_type", "subs")
    // Website subscriptions share this table under "razorpay:<sub>:<cycle>".
    .not("purchase_token", "like", "razorpay:%")
    .or([
      // Grace / hold / paused / cancelled — always re-check.
      // Unverified purchases (store unreachable) — retry until Google confirms.
      "purchase_state.in.(grace,on_hold,paused,cancelled,pending_verification,credited_pending_verification)",
      // Nearing expiry.
      `and(expires_at.gte.${now.toISOString()},expires_at.lte.${lookAheadIso})`,
      // Recently expired — catch missed RTDN.
      `and(expires_at.gte.${lookBehindIso},expires_at.lte.${now.toISOString()})`,
    ].join(","))
    // Least recently checked first, so a long backlog cannot starve new rows.
    .order("updated_at", { ascending: true })
    .limit(MAX_ROWS_PER_RUN);

  if (error) {
    console.error("reconcile-play-subscriptions: query failed", error);
    return jsonResponse({ success: false, error: error.message }, 500);
  }

  const candidates = rows ?? [];
  const listed = new Set(candidates.map((row: { purchase_token: string }) => row.purchase_token));
  const missing = (overdue ?? []).map((row: { purchase_token: string }) => row.purchase_token).filter((token: string) => !listed.has(token));
  // Tokens are long: fetch them in small groups to keep the request URL short.
  for (let i = 0; i < missing.length; i += 5) {
    const { data: extra } = await admin.from("google_play_purchases").select(columns)
      .eq("product_type", "subs").in("purchase_token", missing.slice(i, i + 5));
    candidates.push(...(extra ?? []));
  }
  const summary = { scanned: candidates.length, ok: 0, kept_premium: 0, downgraded: 0, granted_credits: 0, voided: 0, errors: 0 };
  const errors: unknown[] = [];

  for (const row of candidates) {
    try {
      const result = await reconcileGooglePlaySubscription(admin, {
        userId: row.user_id as string,
        purchaseToken: row.purchase_token as string,
        productId: row.product_id as string,
        orderId: (row.order_id as string | null) ?? null,
        source: "cron",
      });
      if (!result.ok) {
        summary.errors++;
        errors.push({ tokenRef: maskToken(row.purchase_token), error: result.error });
        continue;
      }
      summary.ok++;
      if (result.kept_premium) summary.kept_premium++;
      else summary.downgraded++;
      if (result.granted_credits) summary.granted_credits++;
    } catch (err) {
      // 410: Google dropped the token because the subscription ended long ago.
      // Unconfirmed rows are left to retry-pending-purchases, which parks them.
      if (err instanceof GooglePlayApiError && err.status === 410 && !String(row.purchase_state).includes("pending")) {
        const { error: expireError } = await admin.rpc("mark_google_play_entitlement_state", {
          _user_id: row.user_id,
          _purchase_token: row.purchase_token,
          _product_id: row.product_id,
          _plan: null,
          _google_state: "SUBSCRIPTION_STATE_EXPIRED",
          _expiry_time: null,
          _auto_renewing: false,
          _cancel_reason: "token_expired",
        });
        if (!expireError) {
          summary.ok++;
          summary.downgraded++;
          continue;
        }
      }
      summary.errors++;
      errors.push({
        tokenRef: maskToken(row.purchase_token),
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  try {
    const accessToken = await getGoogleAccessToken();
    for (const { purchaseToken } of await listVoidedPurchases(accessToken)) {
      const voided = await voidGooglePlayPurchase(admin, purchaseToken);
      if (!voided.ok) {
        summary.errors++;
        errors.push({ tokenRef: maskToken(purchaseToken), error: voided.error });
      } else if (voided.status === "voided") summary.voided++;
    }
  } catch (err) {
    // Needs the "View financial data" Play Console permission.
    summary.errors++;
    errors.push({ step: "voided_purchases", error: err instanceof Error ? err.message : String(err) });
  }

  console.log("reconcile-play-subscriptions: run summary", summary);
  return jsonResponse({ success: true, summary, errors: errors.slice(0, 20) });
});
