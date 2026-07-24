// Razorpay subscription webhook handler.
// Verifies HMAC-SHA256 signature using RAZORPAY_WEBHOOK_SECRET.
// Grants credits + extends billing_cycle_end on subscription.charged.
// Stops auto-renewal on cancelled / completed / halted.
//
// Configure in Razorpay Dashboard -> Settings -> Webhooks
//   URL:    https://<project>.supabase.co/functions/v1/razorpay-webhook
//   Events: subscription.activated, subscription.charged, subscription.cancelled,
//           subscription.completed, subscription.halted, subscription.paused, subscription.resumed
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { notifyPaymentEvent, type PaymentEvent } from "../_shared/notify-payment.ts";
import { razorpayCycleKey, resolveCycleStart } from "../_shared/payments/razorpay.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "content-type, x-razorpay-signature",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const PLAN_BY_ENV: Record<string, { product: string; plan: string; monthly: number; daily: number }> = {
  RAZORPAY_PLAN_99: { product: "algo_99", plan: "starter_plus", monthly: 20, daily: 5 },
  RAZORPAY_PLAN_299: { product: "algo_299", plan: "trader", monthly: 100, daily: 5 },
  RAZORPAY_PLAN_499: { product: "algo_499", plan: "pro", monthly: 250, daily: 5 },
  RAZORPAY_PLAN_99_YEARLY: { product: "algo_99_yearly", plan: "starter_plus", monthly: 20, daily: 5 },
  RAZORPAY_PLAN_299_YEARLY: { product: "algo_299_yearly", plan: "trader", monthly: 100, daily: 5 },
  RAZORPAY_PLAN_499_YEARLY: { product: "algo_499_yearly", plan: "pro", monthly: 250, daily: 5 },
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

async function hmacSha256Hex(key: string, msg: string) {
  const enc = new TextEncoder();
  const k = await crypto.subtle.importKey("raw", enc.encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", k, enc.encode(msg));
  return Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

function timingSafeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

function planForRazorpayPlanId(razorpayPlanId: string) {
  for (const envKey of Object.keys(PLAN_BY_ENV)) {
    if (Deno.env.get(envKey) === razorpayPlanId) return PLAN_BY_ENV[envKey];
  }
  return null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const secret = Deno.env.get("RAZORPAY_WEBHOOK_SECRET");
    if (!secret) {
      console.error("RAZORPAY_WEBHOOK_SECRET not set");
      return json({ error: "Webhook secret not configured" }, 500);
    }

    const signature = req.headers.get("x-razorpay-signature") || "";
    const raw = await req.text();
    const expected = await hmacSha256Hex(secret, raw);
    if (!signature || !timingSafeEqual(expected, signature)) {
      console.warn("razorpay webhook signature mismatch");
      return json({ error: "Invalid signature" }, 401);
    }

    const payload = JSON.parse(raw);
    const event: string = payload?.event ?? "";
    const subscription = payload?.payload?.subscription?.entity;
    const payment = payload?.payload?.payment?.entity;

    console.log("razorpay webhook", { event, subId: subscription?.id, payId: payment?.id });

    if (!subscription?.id) {
      // not a subscription event we care about
      return json({ ok: true, ignored: true });
    }

    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    // Resolve user via subscription id mapping (set during create-subscription)
    const { data: userSub } = await admin
      .from("user_subscriptions")
      .select("user_id")
      .eq("razorpay_subscription_id", subscription.id)
      .maybeSingle();

    let userId = userSub?.user_id as string | undefined;
    if (!userId) {
      const noteUserId = subscription?.notes?.user_id;
      if (typeof noteUserId === "string") userId = noteUserId;
    }
    if (!userId) {
      console.warn("razorpay webhook: cannot resolve user", { subId: subscription.id });
      return json({ ok: true, pending: true }, 202);
    }

    const planInfo = planForRazorpayPlanId(subscription.plan_id);
    const status: string = subscription.status ?? "";

    // Always sync status fields so frontend reflects current state immediately.
    const baseUpdate: Record<string, unknown> = {
      razorpay_subscription_id: subscription.id,
      razorpay_subscription_status: status,
      subscription_cancel_at_cycle_end: Boolean(
        subscription.cancel_at_cycle_end ||
        subscription.cancelled_at ||
        ["cancelled", "completed", "halted", "expired"].includes(status),
      ),
    };

    if (event === "subscription.charged") {
      // A real payment happened — grant credits and extend cycle.
      if (!planInfo) {
        console.error("subscription.charged but plan not mapped", subscription.plan_id);
        return json({ ok: true, ignored: true });
      }

      // current_end is the end of THIS billing cycle (epoch seconds)
      const currentEnd = subscription.current_end
        ? new Date(subscription.current_end * 1000).toISOString()
        : new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
      const currentStart = subscription.current_start
        ? new Date(subscription.current_start * 1000).toISOString()
        : new Date().toISOString();

      const purchaseToken = payment?.id || `${subscription.id}_${subscription.paid_count ?? Date.now()}`;
      const orderId = payment?.order_id ?? subscription.id;

      const { error } = await admin.rpc("process_google_play_payment", {
        _user_id: userId,
        _product_id: planInfo.product,
        _verified_product_id: planInfo.product,
        _product_type: "subs",
        _purchase_token: purchaseToken,
        _order_id: orderId,
        _purchase_state: "PURCHASED",
        _acknowledged: true,
        _consumed: false,
        _expires_at: currentEnd,
        _credits: planInfo.monthly,
        _plan: planInfo.plan,
        _monthly_credits: planInfo.monthly,
        _daily_credits: planInfo.daily,
        _credit_type: "subscription",
        _credit_bucket: "monthly",
        _credit_source: "razorpay_subscription",
        _credit_reference_id: purchaseToken,
        _raw_response: { provider: "razorpay", event, subscription_id: subscription.id, payment_id: payment?.id ?? null },
        _purchase_time: currentStart,
        _quantity: 1,
      });
      if (error) {
        console.error("process_google_play_payment failed", error);
        return json({ error: "Crediting failed", details: error.message }, 500);
      }

      // Re-apply status fields (process_google_play_payment owns billing_cycle_end)
      await admin
        .from("user_subscriptions")
        .update(baseUpdate)
        .eq("user_id", userId);

      // P0: notify renewal vs first activation.
      const isRenewal = (subscription.paid_count ?? 0) > 1;
      await notifyPaymentEvent({
        userId,
        event: isRenewal ? "subscription_renewed" : "subscription_activated",
        planLabel: planInfo.plan,
        creditsAdded: planInfo.monthly,
        purchaseToken,
        orderId,
        provider: "razorpay",
      });

      return json({ ok: true, charged: true });
    }

    // For all non-charge events (activated, cancelled, halted, completed, paused, resumed),
    // just sync status. We DO NOT extend the billing cycle without a real charge —
    // expiry-based downgrade in sync_expired_google_play_entitlement handles the rest.
    await admin
      .from("user_subscriptions")
      .update(baseUpdate)
      .eq("user_id", userId);

    // P0: emit lifecycle notification for state transitions users care about.
    const lifecycleEvent: PaymentEvent | null =
      event === "subscription.cancelled" ? "subscription_cancelled" :
      event === "subscription.halted" ? "subscription_on_hold" :
      event === "subscription.paused" ? "subscription_on_hold" :
      event === "subscription.completed" ? "subscription_expired" :
      null; // activated / resumed → next charge notification covers it
    if (lifecycleEvent) {
      await notifyPaymentEvent({
        userId,
        event: lifecycleEvent,
        planLabel: planInfo?.plan ?? null,
        purchaseToken: subscription.id,
        orderId: subscription.id,
        provider: "razorpay",
      });
    }

    return json({ ok: true, event });
  } catch (err) {
    console.error("razorpay-webhook error", err);
    return json({ error: err instanceof Error ? err.message : "unknown error" }, 500);
  }
});
