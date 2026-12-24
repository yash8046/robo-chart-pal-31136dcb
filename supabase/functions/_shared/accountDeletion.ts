// Permanently deletes one account. Used by the daily purge and the admin panel.
//
// Order matters: the sign-in account goes last, so a failure part-way leaves a
// request that can simply be run again. Payment records (purchases, credit
// ledger, refunds, fraud and audit logs) are kept as financial records; they
// hold no name or email once the profile is gone.
import { RazorpayApiError, subscriptionIsLive } from "./payments/razorpayPolicy.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the backend has no generated table types
type Admin = any;
type Keys = { keyId: string; keySecret: string };
/** The part of payments/razorpay.ts used here; passed in so tests need no network. */
export type RazorpayBilling = {
  razorpayKeys(): Promise<Keys | null>;
  fetchRazorpaySubscription(id: string, keys: Keys): Promise<{ status: string; notes?: Record<string, unknown> | null }>;
  cancelRazorpaySubscription(id: string, atCycleEnd: boolean, keys: Keys): Promise<unknown>;
};

/** Tables with a user_id and no foreign key to the sign-in account. Everything else cascades. */
export const PERSONAL_TABLES = [
  "device_tokens", "notifications", "notification_preferences", "push_deliveries", "broadcast_notification_reads", "user_update_dismissals", "app_update_events",
  "limit_orders", "crypto_limit_orders", "sip_sell_orders", "sip_transactions", "sip_plans", "sip_holdings", "order_execution_events",
  "gtt_orders", "executions", "fno_order_events", "fno_orders", "paper_fno_trades", "fno_paper_accounts",
  "custom_margin_audit", "custom_margin_settings", "cash_reward_claims",
  "trade_journals", "journal_tags", "tool_closed_trades", "strategy_definitions",
  "ai_analysis_unlocks", "ai_analysis_jobs", "ai_daily_quotas",
  "user_watchlist", "user_levels", "user_streaks", "user_achievements", "daily_missions", "daily_xp_caps",
  "experiment_events", "experiment_assignments", "profile_onboarding_audit", "idempotency_keys", "user_signup_platform",
  "user_credit_balances", "user_credits", "user_entitlements", "user_subscriptions",
] as const;

const TABLE_MISSING = new Set(["42P01", "PGRST205"]);

/** Stops website billing at once: nobody can sign in afterwards to cancel it. */
async function stopWebsiteBilling(admin: Admin, userId: string, razorpay: RazorpayBilling) {
  const { data, error } = await admin.from("user_subscriptions")
    .select("razorpay_subscription_id, razorpay_subscription_status").eq("user_id", userId).maybeSingle();
  if (error) throw new Error(`subscription lookup: ${error.message}`);
  const subscriptionId = data?.razorpay_subscription_id as string | null | undefined;
  if (!subscriptionId) return;

  const keys = await razorpay.razorpayKeys();
  if (!keys) {
    if (subscriptionIsLive(data.razorpay_subscription_status)) throw new Error("website subscription is live but Razorpay keys are missing");
    return;
  }
  try {
    const subscription = await razorpay.fetchRazorpaySubscription(subscriptionId, keys);
    const owner = subscription.notes?.user_id;
    if (typeof owner === "string" && owner && owner !== userId) return;
    if (subscriptionIsLive(subscription.status)) await razorpay.cancelRazorpaySubscription(subscriptionId, false, keys);
  } catch (err) {
    // 400 on the lookup: Razorpay does not know this id (for example a test-mode one).
    if (err instanceof RazorpayApiError && err.status === 400 && err.operation === "fetch_subscription") return;
    throw err;
  }
}

async function removeJournalScreenshots(admin: Admin, userId: string) {
  const bucket = admin.storage.from("journal-screenshots");
  for (let round = 0; round < 50; round++) {
    const { data, error } = await bucket.list(userId, { limit: 100 });
    if (error) throw new Error(`screenshots: ${error.message}`);
    if (!data?.length) return;
    const { error: removeError } = await bucket.remove(data.map((file: { name: string }) => `${userId}/${file.name}`));
    if (removeError) throw new Error(`screenshots: ${removeError.message}`);
  }
}

export async function deleteAccount(admin: Admin, userId: string, razorpay: RazorpayBilling): Promise<void> {
  await stopWebsiteBilling(admin, userId, razorpay);
  await removeJournalScreenshots(admin, userId);
  for (const table of PERSONAL_TABLES) {
    const { error } = await admin.from(table).delete().eq("user_id", userId);
    if (error && !TABLE_MISSING.has(error.code)) throw new Error(`${table}: ${error.message}`);
  }
  const { error } = await admin.auth.admin.deleteUser(userId);
  if (error && !/not found/i.test(error.message)) throw new Error(`sign-in account: ${error.message}`);
}
