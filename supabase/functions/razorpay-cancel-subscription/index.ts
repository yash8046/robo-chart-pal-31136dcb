// Turns off renewal of the caller's website subscription. By default the plan
// stays until the paid period ends; expire_lapsed_plans then moves the account
// to the free plan, so access is never removed here.
import { json, serveCustomer } from "../_shared/payments/razorpayHttp.ts";
import { cancelRazorpaySubscription, fetchRazorpaySubscription } from "../_shared/payments/razorpay.ts";
import { RazorpayApiError, subscriptionIsLive } from "../_shared/payments/razorpayPolicy.ts";
import { subscriptionBelongsTo } from "../_shared/payments/razorpayProcessor.ts";

serveCustomer("razorpay-cancel-subscription", async ({ user, admin, keys, body }) => {
  const cancelAtCycleEnd = body?.cancelAtCycleEnd !== false;
  const { data: row, error } = await admin.from("user_subscriptions").select("razorpay_subscription_id").eq("user_id", user.id).maybeSingle();
  if (error) throw new Error(`database: ${error.message}`);
  const subscriptionId = row?.razorpay_subscription_id as string | undefined;
  if (!subscriptionId) return json({ error: "No active website subscription" }, 404);

  let subscription = await fetchRazorpaySubscription(subscriptionId, keys);
  if (!subscriptionBelongsTo(subscription, user.id)) return json({ error: "No active website subscription" }, 404);
  try {
    subscription = await cancelRazorpaySubscription(subscriptionId, cancelAtCycleEnd, keys);
  } catch (err) {
    if (!(err instanceof RazorpayApiError) || err.status !== 400) throw err;
    // Razorpay refuses when there is nothing left to cancel.
    subscription = await fetchRazorpaySubscription(subscriptionId, keys);
    if (subscriptionIsLive(subscription.status)) throw err;
  }

  const { error: updateError } = await admin.from("user_subscriptions")
    .update({ razorpay_subscription_status: subscription.status, subscription_cancel_at_cycle_end: true })
    .eq("user_id", user.id);
  if (updateError) throw new Error(`database: ${updateError.message}`);
  return json({ success: true, status: subscription.status, cancelAtCycleEnd });
});
