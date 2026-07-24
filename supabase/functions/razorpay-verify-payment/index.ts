import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { getApiSetting } from "../_shared/apiSettings.ts";
import { notifyPaymentEvent } from "../_shared/notify-payment.ts";
import { fetchRazorpayPayment, fetchRazorpaySubscription, razorpayCycleKey, resolveCycleStart } from "../_shared/payments/razorpay.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const TOPUP_CREDITS: Record<string, number> = {
  credits_25: 25,
  credits_60: 60,
  credits_150: 150,
};

const SUB_PLANS: Record<string, { plan: string; monthly: number; daily: number }> = {
  algo_99: { plan: "starter_plus", monthly: 20, daily: 5 },
  algo_299: { plan: "trader", monthly: 100, daily: 5 },
  algo_499: { plan: "pro", monthly: 250, daily: 5 },
  algo_99_yearly: { plan: "starter_plus", monthly: 20, daily: 5 },
  algo_299_yearly: { plan: "trader", monthly: 100, daily: 5 },
  algo_499_yearly: { plan: "pro", monthly: 250, daily: 5 },
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

async function hmacSha256Hex(key: string, msg: string) {
  const enc = new TextEncoder();
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    enc.encode(key),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", cryptoKey, enc.encode(msg));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function timingSafeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const keySecret = await getApiSetting("RAZORPAY_KEY_SECRET");
    if (!keySecret) return json({ error: "Razorpay not configured" }, 500);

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

    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );
    const { data: banned } = await admin.rpc("is_user_banned", { _user_id: user.id });
    if (banned === true) return json({ error: "Account suspended", code: "account_banned" }, 403);

    const body = await req.json().catch(() => ({}));
    const {
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature,
      productId,
    } = body || {};

    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature || !productId) {
      return json({ error: "Missing fields" }, 400);
    }

    const expected = await hmacSha256Hex(keySecret, `${razorpay_order_id}|${razorpay_payment_id}`);
    if (!timingSafeEqual(expected, String(razorpay_signature))) {
      return json({ error: "Signature mismatch" }, 400);
    }

    const isTopup = productId in TOPUP_CREDITS;
    const sub = SUB_PLANS[productId];
    if (!isTopup && !sub) return json({ error: "Unknown productId" }, 400);

    const productType: "subs" | "inapp" = sub ? "subs" : "inapp";
    const credits = isTopup ? TOPUP_CREDITS[productId] : sub!.monthly;

    // For subscriptions we MUST converge with the webhook on the exact same
    // billing-cycle key. Payment.id alone is transaction identity, not cycle
    // identity — so we resolve the Razorpay subscription and derive
    // razorpay:<subscriptionId>:<currentStartIso> for both paths.
    let purchaseToken: string = razorpay_payment_id;
    let orderIdForRpc: string = razorpay_order_id;
    let purchaseTime: string = new Date().toISOString();
    let expiresAt: string | null = null;
    let cycleKey: string | null = null;
    let subscriptionId: string | null = null;

    if (productType === "subs") {
      const keyId = await getApiSetting("RAZORPAY_KEY_ID");
      if (!keyId) return json({ error: "Razorpay not configured" }, 500);
      try {
        const paymentDetails = await fetchRazorpayPayment(razorpay_payment_id, keyId, keySecret);
        subscriptionId = (paymentDetails as any)?.subscription_id ?? null;
        if (!subscriptionId) return json({ error: "subscription_not_found_for_payment", retryable: true }, 500);
        const subEntity = await fetchRazorpaySubscription(subscriptionId, keyId, keySecret);
        const cycleStart = resolveCycleStart(subEntity as any);
        if (!cycleStart) return json({ error: "cycle_start_missing", retryable: true }, 500);
        cycleKey = razorpayCycleKey(subscriptionId, cycleStart);
        purchaseToken = cycleKey;
        // Keep payment.id/order.id as audit references in raw_response below,
        // and use order_id column for the provider order.
        orderIdForRpc = razorpay_order_id || subscriptionId;
        purchaseTime = new Date(cycleStart * 1000).toISOString();
        expiresAt = subEntity.current_end
          ? new Date(subEntity.current_end * 1000).toISOString()
          : new Date(cycleStart * 1000 + (productId.endsWith("_yearly") ? 365 : 30) * 24 * 60 * 60 * 1000).toISOString();
      } catch (err) {
        console.error("razorpay-verify-payment cycle resolve failed", {
          paymentId: razorpay_payment_id,
          err: err instanceof Error ? err.message : String(err),
        });
        return json({ error: "cycle_resolve_failed", retryable: true }, 500);
      }
    } else {
      // Top-up: payment.id IS the correct transaction identity.
      const isYearly = productId.endsWith("_yearly");
      expiresAt = null;
      void isYearly;
    }

    const { data, error } = await admin.rpc("process_google_play_payment", {
      _user_id: user.id,
      _product_id: productId,
      _verified_product_id: productId,
      _product_type: productType,
      _purchase_token: purchaseToken,
      _order_id: orderIdForRpc,
      _purchase_state: "PURCHASED",
      _acknowledged: true,
      _consumed: productType === "inapp",
      _expires_at: expiresAt,
      _credits: credits,
      _plan: sub?.plan ?? null,
      _monthly_credits: sub?.monthly ?? null,
      _daily_credits: sub?.daily ?? null,
      _credit_type: productType === "subs" ? "subscription" : "topup",
      _credit_bucket: productType === "subs" ? "monthly" : "topup",
      _credit_source: productType === "subs" ? "razorpay_subscription" : "razorpay_topup",
      _credit_reference_id: purchaseToken,
      _raw_response: {
        provider: "razorpay",
        razorpay_order_id,
        razorpay_payment_id,
        subscription_id: subscriptionId,
        cycle_key: cycleKey,
      },
      _purchase_time: purchaseTime,
      _quantity: 1,
    });

    if (error) {
      console.error("process_google_play_payment failed", { cycleKey, err: error.message });
      return json({ error: "Crediting failed", details: error.message }, 500);
    }

    const alreadyProcessed = Boolean((data as any)?.alreadyProcessed || (data as any)?.duplicate);
    const finalCredits = Number((data as any)?.creditsAdded ?? (data as any)?.credits_added ?? 0);

    if (alreadyProcessed) {
      console.log("razorpay-verify-payment idempotent no-op", {
        paymentId: razorpay_payment_id,
        cycleKey,
        productType,
      });
    }

    // P0: emit payment notification only on real grant (webhook may also fire —
    // notifyPaymentEvent deduplicates via dedupe_key which now embeds cycleKey
    // for subs and payment.id for topups).
    if (!alreadyProcessed && finalCredits > 0) {
      await notifyPaymentEvent({
        userId: user.id,
        event: isTopup ? "topup_credited" : "subscription_activated",
        planLabel: sub?.plan ?? productId,
        creditsAdded: finalCredits,
        purchaseToken,
        orderId: orderIdForRpc,
        provider: "razorpay",
      });
    }

    return json({
      success: true,
      verified: true,
      productId,
      productType,
      creditsAdded: finalCredits,
      alreadyProcessed,
      cycleKey,
      result: data,
    });
  } catch (err) {
    console.error("razorpay-verify-payment error", err);
    return json({ error: err instanceof Error ? err.message : "unknown error" }, 500);
  }
});
