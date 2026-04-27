import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const PACKAGE_NAME = "com.algo.insight";
const PRODUCT_TO_PLAN: Record<string, { plan: string; monthly: number; daily: number }> = {
  algo_99: { plan: "starter_plus", monthly: 20, daily: 5 },
  algo_299: { plan: "trader", monthly: 100, daily: 5 },
  algo_499: { plan: "pro", monthly: 250, daily: 5 },
};
const TOPUP_CREDITS: Record<string, number> = {
  credits_25: 25,
  credits_60: 60,
  credits_150: 150,
};
const TOPUP_PRODUCT_ALIASES: Record<string, string[]> = {
  credits_25: ["credits_25", "algo_credits_25", "algo_49", "credits_49"],
  credits_60: ["credits_60", "algo_credits_60", "algo_99", "credits_99"],
  credits_150: ["credits_150", "algo_credits_150", "algo_199", "credits_199"],
};

const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;

function base64Url(input: ArrayBuffer | string) {
  const bytes = typeof input === "string" ? new TextEncoder().encode(input) : new Uint8Array(input);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function pemToArrayBuffer(pem: string) {
  const b64 = pem.replace(/-----BEGIN PRIVATE KEY-----/g, "").replace(/-----END PRIVATE KEY-----/g, "").replace(/\s/g, "");
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

async function getGoogleAccessToken() {
  const raw = Deno.env.get("GOOGLE_PLAY_SERVICE_ACCOUNT_JSON");
  if (!raw) throw new Error("GOOGLE_PLAY_SERVICE_ACCOUNT_JSON is not configured");
  const serviceAccount = JSON.parse(raw);
  const now = Math.floor(Date.now() / 1000);
  const header = base64Url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = base64Url(JSON.stringify({
    iss: serviceAccount.client_email,
    scope: "https://www.googleapis.com/auth/androidpublisher",
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600,
  }));
  const signingInput = `${header}.${claim}`;
  const key = await crypto.subtle.importKey("pkcs8", pemToArrayBuffer(serviceAccount.private_key), { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(signingInput));
  const assertion = `${signingInput}.${base64Url(signature)}`;

  const resp = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
  });
  if (!resp.ok) throw new Error(`Google auth failed: ${resp.status} ${await resp.text()}`);
  const data = await resp.json();
  return data.access_token as string;
}

async function verifySubscription(accessToken: string, purchaseToken: string) {
  const resp = await fetch(`https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${PACKAGE_NAME}/purchases/subscriptionsv2/tokens/${encodeURIComponent(purchaseToken)}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!resp.ok) throw new Error(`Google subscription verification failed: ${resp.status} ${await resp.text()}`);
  return await resp.json();
}

async function verifyProduct(accessToken: string, productId: string, purchaseToken: string) {
  const resp = await fetch(`https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${PACKAGE_NAME}/purchases/products/${encodeURIComponent(productId)}/tokens/${encodeURIComponent(purchaseToken)}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!resp.ok) throw new Error(`Google top-up verification failed for ${productId}: ${resp.status} ${await resp.text()}`);
  return await resp.json();
}

async function verifyTopUpProduct(accessToken: string, productId: string, purchaseToken: string) {
  const candidates = TOPUP_PRODUCT_ALIASES[productId] ?? [productId];
  let lastError: unknown;
  for (const candidate of candidates) {
    try {
      return { verified: await verifyProduct(accessToken, candidate, purchaseToken), verifiedProductId: candidate };
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Google top-up verification failed");
}

function getSubscriptionLineItem(sub: any, productId: string) {
  return sub?.lineItems?.find((item: any) => item?.productId === productId) ?? sub?.lineItems?.[0];
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return new Response(JSON.stringify({ error: "Method not allowed" }), { status: 405, headers: { ...corsHeaders, "Content-Type": "application/json" } });

  try {
    const authHeader = req.headers.get("Authorization") ?? "";
    if (!authHeader.startsWith("Bearer ")) return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } });

    const userClient = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: authHeader } } });
    const { data: userData, error: userError } = await userClient.auth.getUser();
    const userId = userData?.user?.id;
    if (userError || !userId) return new Response(JSON.stringify({ error: "Invalid session" }), { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } });

    const { productId, purchaseToken, orderId, productType } = await req.json();
    if (typeof productId !== "string" || typeof purchaseToken !== "string" || !["subs", "inapp"].includes(productType)) {
      return new Response(JSON.stringify({ error: "Invalid purchase payload" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }
    if (productType === "subs" && !PRODUCT_TO_PLAN[productId]) throw new Error("Unknown subscription product");
    if (productType === "inapp" && !TOPUP_CREDITS[productId]) throw new Error("Unknown top-up product");

    const admin = createClient(supabaseUrl, serviceRoleKey);
    const { data: existing } = await admin.from("google_play_purchases").select("user_id").eq("purchase_token", purchaseToken).maybeSingle();
    if (existing && existing.user_id !== userId) {
      return new Response(JSON.stringify({ error: "Purchase token already belongs to another account" }), { status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    await admin.from("google_play_purchases").upsert({
      user_id: userId,
      product_id: productId,
      product_type: productType,
      purchase_token: purchaseToken,
      order_id: orderId ?? null,
      purchase_state: "pending_verification",
      acknowledged: false,
      consumed: false,
      raw_response: {},
      updated_at: new Date().toISOString(),
    }, { onConflict: "purchase_token" });

    const accessToken = await getGoogleAccessToken();
    let verified: any;
    let verifiedProductId = productId;
    let expiresAt: string | null = null;
    let state = "purchased";

    if (productType === "subs") {
      verified = await verifySubscription(accessToken, purchaseToken);
      const lineItem = getSubscriptionLineItem(verified, productId);
      expiresAt = lineItem?.expiryTime ?? null;
      const subscriptionState = verified?.subscriptionState ?? "";
      const validStates = ["SUBSCRIPTION_STATE_ACTIVE", "SUBSCRIPTION_STATE_IN_GRACE_PERIOD", "SUBSCRIPTION_STATE_CANCELED"];
      if (!validStates.includes(subscriptionState) || (expiresAt && new Date(expiresAt) <= new Date())) {
        return new Response(JSON.stringify({ error: "Subscription is not active", state: subscriptionState || "expired" }), { status: 402, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
    } else {
      const productVerification = await verifyTopUpProduct(accessToken, productId, purchaseToken);
      verified = productVerification.verified;
      verifiedProductId = productVerification.verifiedProductId;
      const rawPurchaseState = verified?.purchaseState;
      const purchaseState = typeof rawPurchaseState === "number"
        ? rawPurchaseState
        : rawPurchaseState === "PURCHASED"
          ? 0
          : Number(rawPurchaseState ?? 1);
      if (purchaseState !== 0) {
        return new Response(JSON.stringify({ error: "Top-up purchase is not completed", state: verified?.purchaseState }), { status: 402, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
    }

    await admin.from("google_play_purchases").upsert({
      user_id: userId,
      product_id: productId,
      product_type: productType,
      purchase_token: purchaseToken,
      order_id: orderId ?? verified?.orderId ?? null,
      purchase_state: state,
      acknowledged: Boolean(verified?.acknowledgementState === 1 || verified?.acknowledgementState === "ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED"),
      consumed: productType === "inapp" ? Boolean(verified?.consumptionState === 1) : false,
      verified_at: new Date().toISOString(),
      expires_at: expiresAt,
      raw_response: verified,
      updated_at: new Date().toISOString(),
    }, { onConflict: "purchase_token" });

    let result: any;
    if (productType === "subs") {
      const plan = PRODUCT_TO_PLAN[productId];
      const periodKey = `${productId}:${expiresAt ?? purchaseToken}`;
      await admin.from("user_entitlements").upsert({
        user_id: userId,
        plan: plan.plan,
        status: verified?.subscriptionState === "SUBSCRIPTION_STATE_IN_GRACE_PERIOD" ? "grace" : "active",
        source: "google_play",
        product_id: productId,
        purchase_token: purchaseToken,
        current_period_start: new Date().toISOString(),
        current_period_end: expiresAt,
        last_credit_allocation_period: periodKey,
        updated_at: new Date().toISOString(),
      }, { onConflict: "user_id" });

      await admin.from("user_subscriptions").update({
        plan: plan.plan,
        monthly_credits: plan.monthly,
        monthly_credits_used: 0,
        daily_credits: plan.daily,
        daily_credits_used: 0,
        billing_cycle_start: new Date().toISOString(),
        billing_cycle_end: expiresAt,
        updated_at: new Date().toISOString(),
      }).eq("user_id", userId);

      result = await admin.rpc("grant_credits", {
        _user_id: userId,
        _type: "subscription",
        _bucket: "monthly",
        _amount: plan.monthly,
        _source: "google_play_purchase_or_renewal",
        _reference_id: periodKey,
        _metadata: { productId, orderId, purchaseToken },
      });
    } else {
      result = await admin.rpc("grant_credits", {
        _user_id: userId,
        _type: "topup",
        _bucket: "topup",
        _amount: TOPUP_CREDITS[productId],
        _source: "google_play_topup",
        _reference_id: purchaseToken,
        _metadata: { productId, verifiedProductId, orderId },
      });
    }

    if (result?.error || result?.data?.error) {
      await admin.from("google_play_purchases").update({
        purchase_state: "credit_grant_failed",
        raw_response: { verified, grant_error: result?.error ?? result?.data },
        updated_at: new Date().toISOString(),
      }).eq("purchase_token", purchaseToken);
      return new Response(JSON.stringify({ error: result?.data?.error || result?.error?.message || "Credit grant failed" }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    await admin.rpc("sync_legacy_credit_balance", { _user_id: userId });

    return new Response(JSON.stringify({ success: true, productType, productId, result: result?.data ?? result }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    console.error("verify-google-play-purchase error:", err);
    return new Response(JSON.stringify({ error: err instanceof Error ? err.message : "Verification failed" }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }
});
