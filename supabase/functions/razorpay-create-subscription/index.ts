// Starts a recurring website subscription. Nothing is granted here: the plan
// begins when Razorpay reports the first charge (razorpay-verify-payment, the
// webhook, or the hourly reconciler).
import { json, serveCustomer } from "../_shared/payments/razorpayHttp.ts";
import { createRazorpaySubscription, fetchRazorpaySubscription } from "../_shared/payments/razorpay.ts";
import { RAZORPAY_PLANS, subscriptionIsLive } from "../_shared/payments/razorpayPolicy.ts";
import { getApiSetting } from "../_shared/apiSettings.ts";

const STORE_NAMES: Record<string, string> = { google_play: "Google Play", apple_app_store: "the App Store" };

serveCustomer("razorpay-create-subscription", async ({ user, admin, keys, body }) => {
  const productId = String(body?.productId ?? "");
  const plan = RAZORPAY_PLANS[productId];
  if (!plan) return json({ error: "Unknown subscription plan" }, 400);
  const planId = await getApiSetting(plan.setting);
  if (!planId) {
    console.error("razorpay plan id missing", { productId, setting: plan.setting });
    return json({ error: "This plan is not available on the website yet." }, 503);
  }

  const [{ data: current, error: currentError }, { data: entitlement, error: entitlementError }] = await Promise.all([
    admin.from("user_subscriptions").select("razorpay_subscription_id,razorpay_subscription_status,subscription_cancel_at_cycle_end").eq("user_id", user.id).maybeSingle(),
    admin.from("user_entitlements").select("plan,source,current_period_end").eq("user_id", user.id).maybeSingle(),
  ]);
  if (currentError || entitlementError) throw new Error(`database: ${(currentError ?? entitlementError)!.message}`);

  // A renewing store plan would keep charging next to this one.
  const store = STORE_NAMES[entitlement?.source as string];
  if (store && entitlement?.plan !== "starter" && new Date(entitlement?.current_period_end as string) > new Date() && !current?.subscription_cancel_at_cycle_end) {
    return json({ error: `Your plan is billed through ${store}. Cancel it there first so you are not charged twice.`, code: "active_store_subscription" }, 409);
  }

  let keepCurrent = false;
  if (current?.razorpay_subscription_id && subscriptionIsLive(current.razorpay_subscription_status as string)) {
    const live = await fetchRazorpaySubscription(current.razorpay_subscription_id as string, keys);
    keepCurrent = subscriptionIsLive(live.status);
    if (keepCurrent && live.plan_id === planId && !current.subscription_cancel_at_cycle_end) {
      return json({ error: "You already have this plan.", code: "already_subscribed" }, 409);
    }
  }

  const yearly = productId.endsWith("_yearly");
  const totalCount = yearly ? 1 : Math.min(Math.max(Math.trunc(Number(body?.totalCount ?? 12)) || 12, 1), 60);
  const subscription = await createRazorpaySubscription({
    plan_id: planId,
    total_count: totalCount,
    customer_notify: 1,
    notes: { user_id: user.id, product_id: productId, plan: plan.plan },
  }, keys);

  // While another subscription is still live it stays on file, so it can be
  // cancelled and reconciled if this checkout is abandoned. The first charge of
  // the new one replaces it (razorpayProcessor.takeOverFromPrevious).
  if (!keepCurrent) {
    const { error } = await admin.from("user_subscriptions").update({
      razorpay_subscription_id: subscription.id,
      razorpay_subscription_status: subscription.status,
      subscription_cancel_at_cycle_end: false,
    }).eq("user_id", user.id);
    if (error) throw new Error(`database: ${error.message}`);
  }

  return json({
    subscriptionId: subscription.id,
    status: subscription.status,
    shortUrl: subscription.short_url,
    keyId: keys.keyId,
    productId,
    planLabel: `${plan.plan} plan`,
    amount: plan.amountInr,
  });
});
