import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const PLAN_MAP: Record<string, { plan: string; envKey: string; monthly: number; daily: number; amount: number }> = {
  algo_99: { plan: "starter_plus", envKey: "RAZORPAY_PLAN_99", monthly: 20, daily: 5, amount: 99 },
  algo_299: { plan: "trader", envKey: "RAZORPAY_PLAN_299", monthly: 100, daily: 5, amount: 299 },
  algo_499: { plan: "pro", envKey: "RAZORPAY_PLAN_499", monthly: 250, daily: 5, amount: 499 },
  algo_99_yearly: { plan: "starter_plus", envKey: "RAZORPAY_PLAN_99_YEARLY", monthly: 20, daily: 5, amount: 999 },
  algo_299_yearly: { plan: "trader", envKey: "RAZORPAY_PLAN_299_YEARLY", monthly: 100, daily: 5, amount: 2999 },
  algo_499_yearly: { plan: "pro", envKey: "RAZORPAY_PLAN_499_YEARLY", monthly: 250, daily: 5, amount: 4999 },
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const keyId = Deno.env.get("RAZORPAY_KEY_ID");
    const keySecret = Deno.env.get("RAZORPAY_KEY_SECRET");
    if (!keyId || !keySecret) return json({ error: "Razorpay not configured" }, 500);

    const authHeader = req.headers.get("Authorization") || "";
    const token = authHeader.replace(/^Bearer\s+/i, "");
    if (!token) return json({ error: "Unauthorized" }, 401);

    const userClient = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: authHeader } } },
    );
    const { data: userData, error: userErr } = await userClient.auth.getUser(token);
    if (userErr || !userData?.user) return json({ error: "Unauthorized" }, 401);
    const user = userData.user;

    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: banned } = await admin.rpc("is_user_banned", { _user_id: user.id });
    if (banned === true) return json({ error: "Account suspended", code: "account_banned" }, 403);

    const body = await req.json().catch(() => ({}));
    const productId: string = body?.productId;
    const totalCount: number = Math.min(Math.max(Number(body?.totalCount ?? 12), 1), 60);

    const planEntry = PLAN_MAP[productId];
    if (!planEntry) return json({ error: "Unknown subscription productId" }, 400);
    const planId = Deno.env.get(planEntry.envKey);
    if (!planId) return json({ error: `Plan id missing for ${productId}. Configure ${planEntry.envKey}.` }, 500);

    const auth = btoa(`${keyId}:${keySecret}`);

    const subResp = await fetch("https://api.razorpay.com/v1/subscriptions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Basic ${auth}`,
      },
      body: JSON.stringify({
        plan_id: planId,
        total_count: totalCount,
        customer_notify: 1,
        notes: {
          user_id: user.id,
          product_id: productId,
          plan: planEntry.plan,
        },
      }),
    });

    if (!subResp.ok) {
      const errText = await subResp.text();
      console.error("razorpay_create_subscription_failed", subResp.status, errText);
      return json({ error: "Failed to create subscription", details: errText }, 500);
    }

    const subscription = await subResp.json();

    // Persist mapping early so webhook can resolve user even before activation
    await admin
      .from("user_subscriptions")
      .update({
        razorpay_subscription_id: subscription.id,
        razorpay_subscription_status: subscription.status,
        subscription_cancel_at_cycle_end: false,
      })
      .eq("user_id", user.id);

    // Phase D fast-recovery: if a subscription.charged webhook already
    // landed in the inbox while our create-subscription transaction was
    // still open, it will be sitting in `retry_pending` with
    // last_error_category='mapping_pending'. Now that the mapping exists,
    // make those rows immediately eligible and kick the worker so the
    // frontend doesn't have to wait for the next cron tick.
    try {
      await admin.from("billing_provider_events")
        .update({
          user_id: user.id,
          next_retry_at: new Date().toISOString(),
        })
        .eq("provider", "razorpay")
        .eq("provider_subscription_id", subscription.id)
        .eq("status", "retry_pending");

      // Fire-and-forget worker invocation. The cron is still the durable
      // safety net — this just speeds up the happy path.
      const workerSecret = Deno.env.get("BILLING_EVENTS_WORKER_SECRET") ?? "";
      const workerUrl = `${Deno.env.get("SUPABASE_URL")!}/functions/v1/process-billing-events`;
      fetch(workerUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-worker-secret": workerSecret,
          apikey: Deno.env.get("SUPABASE_ANON_KEY") ?? "",
        },
        body: JSON.stringify({ triggered_by: "create-subscription" }),
      }).catch((e) => console.warn("fast-recovery worker kick failed (cron will catch)", e));
    } catch (e) {
      console.warn("fast-recovery inbox wake failed (cron will catch)", e);
    }


    return json({
      subscriptionId: subscription.id,
      status: subscription.status,
      shortUrl: subscription.short_url,
      keyId,
      productId,
      planLabel: `${planEntry.plan} plan`,
      amount: planEntry.amount,
    });
  } catch (err) {
    console.error("razorpay-create-subscription error", err);
    return json({ error: err instanceof Error ? err.message : "unknown error" }, 500);
  }
});
