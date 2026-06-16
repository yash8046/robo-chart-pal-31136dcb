import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { enforceVersionGate } from "../_shared/versionGate.ts";
import { getApiSetting } from "../_shared/apiSettings.ts";
import { PRODUCT_TO_PLAN, resolveServerPrice, ipCountryFromHeaders, toMinorUnits } from "../_shared/regionalPricing.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-app-version, x-app-build, x-app-platform, x-app-env",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const TOPUP_PRICES_INR: Record<string, { credits: number; amount: number }> = {
  credits_25: { credits: 25, amount: 49 },
  credits_60: { credits: 60, amount: 99 },
  credits_150: { credits: 150, amount: 199 },
};

const SUB_PRICES_INR: Record<string, { plan: string; amount: number; monthly: number; daily: number }> = {
  algo_99: { plan: "starter_plus", amount: 99, monthly: 20, daily: 5 },
  algo_299: { plan: "trader", amount: 299, monthly: 100, daily: 5 },
  algo_499: { plan: "pro", amount: 499, monthly: 250, daily: 5 },
  algo_99_yearly: { plan: "starter_plus", amount: 999, monthly: 20, daily: 5 },
  algo_299_yearly: { plan: "trader", amount: 2999, monthly: 100, daily: 5 },
  algo_499_yearly: { plan: "pro", amount: 4999, monthly: 250, daily: 5 },
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  // Zero-trust update gate (server-side enforcement)
  try {
    const _gateAdmin = (await import("https://esm.sh/@supabase/supabase-js@2.45.4")).createClient(
      Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
      { auth: { persistSession: false } });
    const _blocked = await enforceVersionGate(req, _gateAdmin as any);
    if (_blocked) return _blocked;
  } catch { /* never block on gate errors */ }
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const keyId = await getApiSetting("RAZORPAY_KEY_ID");
    const keySecret = await getApiSetting("RAZORPAY_KEY_SECRET");
    if (!keyId || !keySecret) return json({ error: "Razorpay not configured" }, 500);

    // Authenticate user
    const authHeader = req.headers.get("Authorization") || "";
    const token = authHeader.replace(/^Bearer\s+/i, "");
    if (!token) return json({ error: "Unauthorized" }, 401);

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: authHeader } } },
    );
    const { data: userData, error: userErr } = await supabase.auth.getUser(token);
    if (userErr || !userData?.user) return json({ error: "Unauthorized" }, 401);
    const user = userData.user;

    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: banned } = await admin.rpc("is_user_banned", { _user_id: user.id });
    if (banned === true) return json({ error: "Account suspended", code: "account_banned" }, 403);

    const body = await req.json().catch(() => ({}));
    const productId: string = body?.productId;
    if (!productId) return json({ error: "productId required" }, 400);

    const topup = TOPUP_PRICES_INR[productId];
    const sub = SUB_PRICES_INR[productId];
    const product = topup
      ? { type: "inapp" as const, amountInr: topup.amount, label: `${topup.credits} credits` }
      : sub
        ? { type: "subs" as const, amountInr: sub.amount, label: `${sub.plan} plan` }
        : null;
    if (!product) return json({ error: "Unknown productId" }, 400);

    // ── Regional pricing override (subscriptions only) ─────────────────
    // Razorpay India processes INR only, so the charge stays in INR. We use the
    // authoritative IN price from plan_prices, and audit-log the user's regional
    // price for reconciliation. Top-ups keep their fixed INR prices.
    const billingCountry = typeof body?.billing_country === "string" ? body.billing_country : null;
    const ipCountry = ipCountryFromHeaders(req);
    let chargeAmountInr = product.amountInr;

    if (product.type === "subs") {
      const mapped = PRODUCT_TO_PLAN[productId];
      if (mapped) {
        // 1) Display price (for audit) based on user's resolved country.
        await resolveServerPrice({
          admin,
          userId: user.id,
          plan_code: mapped.plan_code,
          billing_period: mapped.billing_period,
          billingCountry,
          ipCountry,
          source: "razorpay-create-order:display",
        });
        // 2) Authoritative INR charge from the IN row.
        const { data: inRow } = await admin
          .from("plan_prices")
          .select("amount")
          .eq("plan_code", mapped.plan_code)
          .eq("billing_period", mapped.billing_period)
          .eq("country_code", "IN")
          .eq("active", true)
          .maybeSingle();
        if (inRow?.amount) chargeAmountInr = Number(inRow.amount);
      }
    }

    const amountPaise = Math.round(chargeAmountInr * 100);
    if (amountPaise < 100) return json({ error: "Amount below minimum" }, 400);

    const receipt = `rcpt_${user.id.slice(0, 8)}_${Date.now()}`.slice(0, 40);

    const auth = btoa(`${keyId}:${keySecret}`);
    const orderResp = await fetch("https://api.razorpay.com/v1/orders", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Basic ${auth}`,
      },
      body: JSON.stringify({
        amount: amountPaise,
        currency: "INR",
        receipt,
        notes: { user_id: user.id, product_id: productId, product_type: product.type },
      }),
    });

    if (!orderResp.ok) {
      const errText = await orderResp.text();
      console.error("razorpay_create_order_failed", orderResp.status, errText);
      return json({ error: "Failed to create order" }, 500);
    }

    const order = await orderResp.json();

    return json({
      orderId: order.id,
      amount: order.amount,
      currency: order.currency,
      keyId,
      productId,
      productType: product.type,
      label: product.label,
      receipt,
    });
  } catch (err) {
    console.error("razorpay-create-order error", err);
    return json({ error: err instanceof Error ? err.message : "unknown error" }, 500);
  }
});
