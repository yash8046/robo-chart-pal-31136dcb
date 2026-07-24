import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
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
    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );
    const { data: banned } = await admin.rpc("is_user_banned", { _user_id: userData.user.id });
    if (banned === true) return json({ error: "Account suspended", code: "account_banned" }, 403);

    const body = await req.json().catch(() => ({}));
    const cancelAtCycleEnd: boolean = body?.cancelAtCycleEnd !== false; // default true

    const { data: sub } = await admin
      .from("user_subscriptions")
      .select("razorpay_subscription_id")
      .eq("user_id", userData.user.id)
      .maybeSingle();

    const subId = sub?.razorpay_subscription_id;
    if (!subId) return json({ error: "No active Razorpay subscription" }, 404);

    const auth = btoa(`${keyId}:${keySecret}`);
    const resp = await fetch(`https://api.razorpay.com/v1/subscriptions/${encodeURIComponent(subId)}/cancel`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Basic ${auth}` },
      body: JSON.stringify({ cancel_at_cycle_end: cancelAtCycleEnd ? 1 : 0 }),
    });

    if (!resp.ok) {
      const errText = await resp.text();
      console.error("razorpay_cancel_failed", resp.status, errText);
      return json({ error: "Failed to cancel subscription", details: errText }, 500);
    }
    const out = await resp.json();

    // Phase D cancellation semantics:
    //   - `cancel_at_cycle_end=true` (default): auto-renew is turned OFF but
    //     the user retains entitlement until the current paid period ends.
    //     Local downgrade happens ONLY when billing_cycle_end passes
    //     (expire_lapsed_plans / expire_overdue_subscriptions cron). We do
    //     NOT clear billing_cycle_end here.
    //   - `cancel_at_cycle_end=false`: Razorpay ends the subscription now.
    //     A subsequent `subscription.cancelled`/`completed` webhook syncs
    //     status; the local expiry cron then removes entitlement when
    //     Razorpay's own current_end has passed.
    // Either way we never proactively strip premium here.
    await admin
      .from("user_subscriptions")
      .update({
        razorpay_subscription_status: out.status,
        subscription_cancel_at_cycle_end: cancelAtCycleEnd,
      })
      .eq("user_id", userData.user.id);

    return json({ success: true, status: out.status, cancelAtCycleEnd });

  } catch (err) {
    console.error("razorpay-cancel-subscription error", err);
    return json({ error: err instanceof Error ? err.message : "unknown error" }, 500);
  }
});
