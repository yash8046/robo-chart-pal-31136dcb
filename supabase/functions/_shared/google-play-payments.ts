import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { purchaseIdempotencyKey, requestHash } from "./idempotency.ts";

async function recordPurchaseLedger(
  admin: ReturnType<typeof createClient>,
  args: {
    userId: string;
    purchaseToken: string;
    productId: string;
    productType: "subs" | "inapp";
    creditsAdded: number;
    bucket: "monthly" | "topup";
    source: string;
    referenceId: string;
    orderId: string | null;
    quantity: number;
    paidAmount: number | null;
  },
) {
  if (!Number.isFinite(args.creditsAdded) || args.creditsAdded <= 0) return;
  try {
    const idemKey = await purchaseIdempotencyKey(args.purchaseToken);
    const reqHash = await requestHash({
      userId: args.userId,
      purchaseToken: args.purchaseToken,
      productId: args.productId,
      productType: args.productType,
      creditsAdded: args.creditsAdded,
      bucket: args.bucket,
      orderId: args.orderId,
      quantity: args.quantity,
    });
    const { data, error } = await admin.rpc("record_ledger_entry", {
      _user_id: args.userId,
      _delta: args.creditsAdded,
      _bucket: args.bucket,
      _kind: "grant",
      _source: args.source,
      _reference_id: args.referenceId,
      _idempotency_key: idemKey,
      _request_hash: reqHash,
      _metadata: {
        product_id: args.productId,
        product_type: args.productType,
        order_id: args.orderId,
        quantity: args.quantity,
        paid_amount: args.paidAmount,
      },
    });
    if (error || (data as { error?: string })?.error) {
      console.error("ledger_record_failed", {
        purchaseToken: args.purchaseToken,
        error: error?.message ?? (data as { error?: string })?.error,
      });
    } else if ((data as { replayed?: boolean })?.replayed) {
      console.log("ledger_replayed", { purchaseToken: args.purchaseToken });
    }
  } catch (err) {
    console.error("ledger_record_threw", {
      purchaseToken: args.purchaseToken,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

export const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version, x-google-play-webhook-token",
};

const PACKAGE_NAME = "com.algo.insight";

const PRODUCT_TO_PLAN: Record<string, { plan: string; monthly: number; daily: number }> = {
  algo_99: { plan: "starter_plus", monthly: 20, daily: 5 },
  algo_299: { plan: "trader", monthly: 100, daily: 5 },
  algo_499: { plan: "pro", monthly: 250, daily: 5 },
  algo_99_yearly: { plan: "starter_plus", monthly: 20, daily: 5 },
  algo_299_yearly: { plan: "trader", monthly: 100, daily: 5 },
  algo_499_yearly: { plan: "pro", monthly: 250, daily: 5 },
  base_yearly: { plan: "starter_plus", monthly: 20, daily: 5 },
  pro_yearly: { plan: "trader", monthly: 100, daily: 5 },
  elite_yearly: { plan: "pro", monthly: 250, daily: 5 },
};

/** Fallback expiry for subscription products when Google verification is unavailable. */
function fallbackSubExpiry(productId: string, purchaseTime: string | null): string {
  const base = purchaseTime ? new Date(purchaseTime) : new Date();
  const days = productId.endsWith("_yearly") ? 365 : 30;
  return new Date(base.getTime() + days * 24 * 60 * 60 * 1000).toISOString();
}

const TOPUP_CREDITS: Record<string, number> = {
  credits_25: 25,
  credits_60: 60,
  credits_150: 150,
};

const TOPUP_PRICES_INR: Record<string, number> = {
  credits_25: 49,
  credits_60: 99,
  credits_150: 199,
};

const TOPUP_PRODUCT_ALIASES: Record<string, string[]> = {
  credits_25: ["credits_25", "algo_credits_25", "algo_49", "credits_49"],
  credits_60: ["credits_60", "algo_credits_60", "algo_99", "credits_99"],
  credits_150: ["credits_150", "algo_credits_150", "algo_199", "credits_199"],
};

const TOPUP_ALIAS_TO_CANONICAL = Object.fromEntries(
  Object.entries(TOPUP_PRODUCT_ALIASES).flatMap(([canonical, aliases]) => aliases.map((alias) => [alias, canonical])),
) as Record<string, string>;

const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;

export function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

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
  const verified = await resp.json();
  console.log("Google verification result:", verified);
  console.log("GOOGLE API RESPONSE", verified);
  return verified;
}

async function verifyProduct(accessToken: string, productId: string, purchaseToken: string) {
  const resp = await fetch(`https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${PACKAGE_NAME}/purchases/products/${encodeURIComponent(productId)}/tokens/${encodeURIComponent(purchaseToken)}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!resp.ok) throw new Error(`Google top-up verification failed for ${productId}: ${resp.status} ${await resp.text()}`);
  const verified = await resp.json();
  console.log("Google verification result:", verified);
  console.log("GOOGLE API RESPONSE", verified);
  return verified;
}

async function acknowledgeSubscription(accessToken: string, productId: string, purchaseToken: string) {
  try {
    const resp = await fetch(
      `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${PACKAGE_NAME}/purchases/subscriptions/${encodeURIComponent(productId)}/tokens/${encodeURIComponent(purchaseToken)}:acknowledge`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ developerPayload: "server_ack" }),
      },
    );
    if (!resp.ok) {
      const txt = await resp.text();
      // 400 with alreadyAcknowledged is fine
      if (/alreadyAcknowledged|already acknowledged/i.test(txt)) {
        console.log("subscription already acknowledged", { productId, purchaseToken });
        return true;
      }
      console.warn("subscription acknowledge failed", { productId, purchaseToken, status: resp.status, body: txt });
      return false;
    }
    console.log("subscription acknowledged server-side", { productId, purchaseToken });
    return true;
  } catch (err) {
    console.warn("subscription acknowledge threw", { productId, purchaseToken, error: err instanceof Error ? err.message : String(err) });
    return false;
  }
}

async function verifyTopUpProduct(accessToken: string, productId: string, purchaseToken: string) {
  const canonicalProductId = TOPUP_ALIAS_TO_CANONICAL[productId] ?? productId;
  const candidates = TOPUP_PRODUCT_ALIASES[canonicalProductId] ?? [productId];
  let lastError: unknown;
  for (const candidate of candidates) {
    try {
      return { verified: await verifyProduct(accessToken, candidate, purchaseToken), verifiedProductId: candidate, canonicalProductId };
    } catch (err) {
      lastError = err;
      console.warn("payment verification candidate failed", { candidate, error: err instanceof Error ? err.message : String(err) });
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Google top-up verification failed");
}

function getSubscriptionLineItem(sub: any, productId: string) {
  return sub?.lineItems?.find((item: any) => item?.productId === productId) ?? sub?.lineItems?.[0];
}

function isTopUpProduct(productId: string) {
  return Boolean(TOPUP_CREDITS[productId] || TOPUP_ALIAS_TO_CANONICAL[productId]);
}

function getTopUpCredits(productId: string) {
  const canonical = TOPUP_ALIAS_TO_CANONICAL[productId] ?? productId;
  return TOPUP_CREDITS[canonical];
}

function getTopUpPrice(productId: string) {
  const canonical = TOPUP_ALIAS_TO_CANONICAL[productId] ?? productId;
  return TOPUP_PRICES_INR[canonical];
}

function normalizeQuantity(value: unknown) {
  const quantity = Number(value ?? 1);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100) throw new Error("Invalid purchase quantity");
  return quantity;
}

function normalizePurchaseTime(value: unknown) {
  if (typeof value === "number" && Number.isFinite(value)) return new Date(value).toISOString();
  if (typeof value === "string" && value.trim() && !Number.isNaN(Date.parse(value))) return new Date(value).toISOString();
  return null;
}

function structuredPaymentResult(overrides: Record<string, unknown>) {
  const creditsAdded = Number(overrides.creditsAdded ?? overrides.credits_added ?? 0);
  return {
    success: false,
    alreadyProcessed: false,
      fallbackCredited: false,
    creditsAdded,
    credits_added: creditsAdded,
    ...overrides,
  };
}

function getPublicVerificationError(err: unknown) {
  const message = err instanceof Error ? err.message : String(err || "");
  if (/SERVICE_DISABLED|PERMISSION_DENIED|permissionDenied|insufficient permissions|Android Developer API|Google auth failed/i.test(message)) {
    return "Payment verification is temporarily unavailable. Please retry shortly or contact support.";
  }
  if (/Unknown subscription product|Unknown top-up product|Invalid purchase payload/i.test(message)) {
    return message;
  }
  return "Payment verification failed. Please retry.";
}

function isTemporaryGoogleVerificationError(err: unknown) {
  const message = err instanceof Error ? err.message : String(err || "");
  return /SERVICE_DISABLED|PERMISSION_DENIED|permissionDenied|insufficient permissions|Android Developer API|Google auth failed|NetworkError|fetch failed|temporarily unavailable|401|500|502|503|504/i.test(message);
}

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function withGoogleVerificationRetry<T>(label: string, purchaseToken: string, fn: () => Promise<T>): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      console.warn("payment backend verification retry", { label, purchaseToken, attempt, error: err instanceof Error ? err.message : String(err) });
      if (!isTemporaryGoogleVerificationError(err) || attempt === 3) break;
      await delay(1000 * attempt);
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Google verification failed");
}

async function getProcessedPurchase(admin: ReturnType<typeof createClient>, purchaseToken: string, userId: string) {
  const { data: purchase, error: purchaseError } = await admin
    .from("purchases")
    .select("user_id,purchase_token,order_id,type,expiry_time,status")
    .eq("purchase_token", purchaseToken)
    .maybeSingle();

  if (purchaseError) {
    console.error("purchase ledger duplicate lookup failed", { purchaseToken, error: purchaseError.message });
  } else if (purchase) {
    console.log("Duplicate check result:", purchaseToken, purchase);
    console.log("Duplicate user comparison:", { purchaseToken, storedUserId: purchase.user_id, incomingUserId: userId });
    console.log("payment duplicate detection", { purchaseToken, duplicate: true, ledger: "purchases", originalUserId: purchase.user_id, requestUserId: userId });

    return structuredPaymentResult({
      success: true,
      status: "already_processed",
      alreadyProcessed: true,
      duplicate: true,
        pendingVerification: purchase.status === "credited_pending_verification",
        fallbackCredited: purchase.status === "credited_pending_verification",
      subscriptionActive: purchase.type === "subscription" && (!purchase.expiry_time || new Date(purchase.expiry_time) > new Date()),
      expiryDate: purchase.expiry_time ?? null,
      payment_id: purchaseToken,
      order_id: purchase.order_id ?? null,
    });
  }

  const { data, error } = await admin
    .from("google_play_purchases")
    .select("user_id,purchase_token,order_id,purchase_state")
    .eq("purchase_token", purchaseToken)
    .maybeSingle();

  if (error) {
    console.error("payment duplicate lookup failed", { purchaseToken, error: error.message });
    return null;
  }

  if (!data) {
    console.log("Duplicate check result:", purchaseToken, null);
    console.log("Duplicate user comparison:", { purchaseToken, storedUserId: null, incomingUserId: userId });
    console.log("payment duplicate detection", { purchaseToken, duplicate: false });
    return null;
  }

  console.log("Duplicate check result:", purchaseToken, data);
  console.log("Duplicate user comparison:", { purchaseToken, storedUserId: data.user_id, incomingUserId: userId });
  console.log("payment duplicate detection", { purchaseToken, duplicate: true, state: data.purchase_state });
  if (data.user_id !== userId) console.warn("payment duplicate token seen from different user; returning idempotent success when processed", { purchaseToken, originalUserId: data.user_id, requestUserId: userId });

  if (data.user_id !== userId) {
    return structuredPaymentResult({
      success: true,
      status: "already_processed",
      alreadyProcessed: true,
      duplicate: true,
      subscriptionActive: false,
      expiryDate: null,
      payment_id: purchaseToken,
      order_id: data.order_id ?? null,
    });
  }

  if (["credits_granted", "duplicate_verified", "credited_pending_verification"].includes(data.purchase_state)) {
    return structuredPaymentResult({
      success: true,
      status: data.purchase_state === "credited_pending_verification" ? "credited_pending_verification" : "already_processed",
      alreadyProcessed: true,
      duplicate: true,
      pendingVerification: data.purchase_state === "credited_pending_verification",
      fallbackCredited: data.purchase_state === "credited_pending_verification",
      subscriptionActive: false,
      expiryDate: null,
      payment_id: purchaseToken,
      order_id: data.order_id ?? null,
    });
  }

  return null;
}

async function storePaymentAudit(admin: ReturnType<typeof createClient>, purchaseToken: string, quantity: number, paidAmount: number | null) {
  await Promise.all([
    admin.from("google_play_purchases").update({ quantity, paid_amount: paidAmount }).eq("purchase_token", purchaseToken),
    admin.from("purchases").update({ quantity, paid_amount: paidAmount }).eq("purchase_token", purchaseToken),
  ]);
}

async function resolveUserIdFromAuth(authHeader: string) {
  if (!authHeader.startsWith("Bearer ")) throw new Response(JSON.stringify({ error: "Unauthorized", success: false, credits_added: 0 }), { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  const userClient = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: authHeader } } });
  const { data, error } = await userClient.auth.getUser();
  if (error || !data?.user?.id) throw new Response(JSON.stringify({ error: "Invalid session", success: false, credits_added: 0 }), { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  const admin = createClient(supabaseUrl, serviceRoleKey);
  const { data: banned } = await admin.rpc("is_user_banned", { _user_id: data.user.id });
  if (banned === true) throw new Response(JSON.stringify({ error: "Account suspended", code: "account_banned", success: false, credits_added: 0 }), { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  return data.user.id;
}

export async function verifyAndProcessGooglePlayPurchase(input: {
  userId: string;
  productId: string;
  quantity?: number;
  totalAmount?: number | null;
  purchaseToken: string;
  orderId?: string | null;
  purchaseTime?: string | number | null;
  productType: "subs" | "inapp";
  source: "client_verify" | "webhook" | "retry_job";
}) {
  const startedAt = Date.now();
  console.log("VERIFY REQUEST", {
    productId: input.productId,
    quantity: input.quantity ?? 1,
    totalAmount: input.totalAmount ?? null,
    purchaseToken: input.purchaseToken,
    userId: input.userId,
    productType: input.productType,
  });
  console.log("Token flow:", {
    purchaseToken: input.purchaseToken,
    isNew: true,
    alreadyProcessed: false,
    source: input.source,
  });
  console.log("payment received", { source: input.source, userId: input.userId, productId: input.productId, productType: input.productType, purchaseToken: input.purchaseToken, orderId: input.orderId });

  const admin = createClient(supabaseUrl, serviceRoleKey);
  let requestedQuantity = input.productType === "inapp" ? normalizeQuantity(input.quantity) : 1;
  const expectedTopUpAmount = input.productType === "inapp" ? getTopUpPrice(input.productId) * requestedQuantity : null;
  if (input.productType === "inapp" && typeof input.totalAmount === "number" && expectedTopUpAmount !== null && Math.abs(input.totalAmount - expectedTopUpAmount) > 0.01) {
    console.warn("payment amount mismatch", { productId: input.productId, purchaseToken: input.purchaseToken, quantity: requestedQuantity, paidAmount: input.totalAmount, expectedAmount: expectedTopUpAmount });
    return structuredPaymentResult({ success: false, error: "Payment amount mismatch. Please retry.", quantity: requestedQuantity, paidAmount: input.totalAmount, expectedAmount: expectedTopUpAmount });
  }
  const processed = input.source === "client_verify" ? await getProcessedPurchase(admin, input.purchaseToken, input.userId) : null;
  if (processed) {
    console.log("Token flow:", { purchaseToken: input.purchaseToken, isNew: false, alreadyProcessed: true, result: processed });
    console.log("FINAL RESPONSE", processed);
    return processed;
  }

  let accessToken: string;
  try {
    accessToken = await withGoogleVerificationRetry("access_token", input.purchaseToken, getGoogleAccessToken);
  } catch (err) {
    console.error("payment Google auth/API unavailable", { purchaseToken: input.purchaseToken, userId: input.userId, productId: input.productId, error: err instanceof Error ? err.message : String(err) });
    if (!isTemporaryGoogleVerificationError(err)) throw err;
    // Best-practice: never grant credits on temporary failures. Record the purchase
    // as pending and let the scheduled retry-job re-verify once Google API recovers.
    const { data, error } = await admin.rpc("process_google_play_payment", {
      _user_id: input.userId,
      _product_id: input.productId,
      _verified_product_id: input.productId,
      _product_type: input.productType,
      _purchase_token: input.purchaseToken,
      _order_id: input.orderId ?? null,
      _purchase_state: "pending_verification",
      _acknowledged: false,
      _consumed: false,
      _expires_at: null,
      _credits: 0,
      _plan: null,
      _monthly_credits: null,
      _daily_credits: null,
      _credit_type: input.productType === "subs" ? "subscription" : "topup",
      _credit_bucket: input.productType === "subs" ? "monthly" : "topup",
      _credit_source: input.productType === "subs" ? "google_play_purchase_or_renewal" : "google_play_topup",
      _credit_reference_id: input.purchaseToken,
      _raw_response: { source: input.source, pendingVerification: true, googleApiError: err instanceof Error ? err.message : String(err) },
      _purchase_time: normalizePurchaseTime(input.purchaseTime),
      _quantity: requestedQuantity,
    });
    await storePaymentAudit(admin, input.purchaseToken, requestedQuantity, input.totalAmount ?? null);
    console.log("payment pending verification stored (no credits)", { purchaseToken: input.purchaseToken, userId: input.userId, productId: input.productId, dbError: error?.message, dbResult: data });
    const finalResult = structuredPaymentResult({ success: true, pending: true, pendingVerification: true, fallbackCredited: false, status: "pending_verification", creditsAdded: 0, credits_added: 0 });
    console.log("FINAL RESPONSE", finalResult);
    return finalResult;
  }

  let verified: any;
  let verifiedProductId = input.productId;
  let canonicalProductId = input.productId;
  let expiresAt: string | null = null;
  let purchaseTime = normalizePurchaseTime(input.purchaseTime);
  let purchaseState = "purchased";
  let isTrial = false;

  try {
  if (input.productType === "subs") {
    const plan = PRODUCT_TO_PLAN[input.productId];
    if (!plan) throw new Error("Unknown subscription product");
    verified = await withGoogleVerificationRetry("subscription", input.purchaseToken, () => verifySubscription(accessToken, input.purchaseToken));
    const lineItem = getSubscriptionLineItem(verified, input.productId);
    expiresAt = lineItem?.expiryTime ?? null;
    purchaseTime = purchaseTime ?? (verified?.startTime ? new Date(verified.startTime).toISOString() : null);
    const subscriptionState = verified?.subscriptionState ?? "";
    const validStates = ["SUBSCRIPTION_STATE_ACTIVE", "SUBSCRIPTION_STATE_IN_GRACE_PERIOD", "SUBSCRIPTION_STATE_CANCELED"];
    if (!validStates.includes(subscriptionState) || (expiresAt && new Date(expiresAt) <= new Date())) {
      console.warn("payment verification rejected", { purchaseToken: input.purchaseToken, productId: input.productId, subscriptionState, expiresAt });
      return structuredPaymentResult({ success: false, error: "Subscription is not active", state: subscriptionState || "expired", retryable: true });
    }
    purchaseState = subscriptionState === "SUBSCRIPTION_STATE_IN_GRACE_PERIOD" ? "grace" : "purchased";

    // Free-trial detection: paidRecurringStartTime is absent or in the future during trial.
    // Credits are withheld during the trial; the RTDN webhook on SUBSCRIPTION_RENEWED
    // (type 2) re-runs this flow with a new expiry -> new ledger reference -> credits granted.
    const paidStart = verified?.paidRecurringStartTime ? new Date(verified.paidRecurringStartTime) : null;
    isTrial = !paidStart || paidStart > new Date();
    if (isTrial) {
      console.log("subscription in trial period - withholding monthly credits", { purchaseToken: input.purchaseToken, productId: input.productId, paidRecurringStartTime: verified?.paidRecurringStartTime });
    }

    // Server-side acknowledge as safety net. Google revokes unacknowledged subs after 3 days.
    // Best practice: never grant credits unless the purchase is acknowledged.
    let ackOk = verified?.acknowledgementState === 1 || verified?.acknowledgementState === "ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED";
    if (!ackOk) {
      const ackProductId = lineItem?.productId ?? input.productId;
      ackOk = await acknowledgeSubscription(accessToken, ackProductId, input.purchaseToken);
    }
    if (!ackOk) {
      console.warn("subscription acknowledge failed — holding entitlement until ack succeeds", { purchaseToken: input.purchaseToken, productId: input.productId });
      await admin.rpc("process_google_play_payment", {
        _user_id: input.userId,
        _product_id: input.productId,
        _verified_product_id: input.productId,
        _product_type: "subs",
        _purchase_token: input.purchaseToken,
        _order_id: input.orderId ?? verified?.orderId ?? null,
        _purchase_state: "pending_verification",
        _acknowledged: false,
        _consumed: false,
        _expires_at: expiresAt,
        _credits: 0,
        _plan: null,
        _monthly_credits: null,
        _daily_credits: null,
        _credit_type: "subscription",
        _credit_bucket: "monthly",
        _credit_source: "google_play_purchase_or_renewal",
        _credit_reference_id: input.purchaseToken,
        _raw_response: { source: input.source, pendingVerification: true, reason: "acknowledge_failed" },
        _purchase_time: purchaseTime,
        _quantity: 1,
      });
      const finalResult = structuredPaymentResult({ success: true, pending: true, pendingVerification: true, fallbackCredited: false, status: "pending_verification", creditsAdded: 0, credits_added: 0 });
      console.log("FINAL RESPONSE", finalResult);
      return finalResult;
    }

  } else {
    if (!isTopUpProduct(input.productId)) throw new Error("Unknown top-up product");
    const productVerification = await withGoogleVerificationRetry("inapp", input.purchaseToken, () => verifyTopUpProduct(accessToken, input.productId, input.purchaseToken));
    verified = productVerification.verified;
    verifiedProductId = productVerification.verifiedProductId;
    canonicalProductId = productVerification.canonicalProductId;
    if (verified?.quantity !== undefined && verified?.quantity !== null) {
      const verifiedQuantity = normalizeQuantity(verified.quantity);
      if (verifiedQuantity !== requestedQuantity) {
        console.warn("payment quantity mismatch", { productId: input.productId, purchaseToken: input.purchaseToken, requestedQuantity, verifiedQuantity });
        return structuredPaymentResult({ success: false, error: "Payment quantity mismatch. Please retry.", quantity: requestedQuantity, verifiedQuantity });
      }
      requestedQuantity = verifiedQuantity;
    }
    purchaseTime = purchaseTime ?? (verified?.purchaseTimeMillis ? new Date(Number(verified.purchaseTimeMillis)).toISOString() : null);
    console.log("payment verification result", { purchaseToken: input.purchaseToken, productId: input.productId, verifiedProductId, purchaseState: verified?.purchaseState, consumptionState: verified?.consumptionState, orderId: verified?.orderId });
    const rawPurchaseState = verified?.purchaseState;
    const normalizedState = typeof rawPurchaseState === "number"
      ? rawPurchaseState
      : rawPurchaseState === "PURCHASED"
        ? 0
        : Number(rawPurchaseState ?? 1);
    if (normalizedState !== 0) {
      console.warn("payment verification rejected", { productId: input.productId, purchaseState: verified?.purchaseState });
      return structuredPaymentResult({ success: false, error: "Top-up purchase is not completed", state: verified?.purchaseState, retryable: true });
    }
  }
  } catch (err) {
    console.error("payment Google verification unavailable", { purchaseToken: input.purchaseToken, userId: input.userId, productId: input.productId, error: err instanceof Error ? err.message : String(err) });
    if (!isTemporaryGoogleVerificationError(err)) throw err;
    if (input.source === "retry_job") {
      const finalResult = structuredPaymentResult({ success: true, status: "credited_pending_verification", pending: false, pendingVerification: true, fallbackCredited: true, creditsAdded: 0, credits_added: 0 });
      console.log("FINAL RESPONSE", finalResult);
      return finalResult;
    }
    const fallbackProductId = TOPUP_ALIAS_TO_CANONICAL[input.productId] ?? input.productId;
    const fallbackPlan = input.productType === "subs" ? PRODUCT_TO_PLAN[input.productId] : null;
    const fallbackCredits = input.productType === "subs" ? fallbackPlan?.monthly : getTopUpCredits(fallbackProductId) * requestedQuantity;
    if (!fallbackCredits) throw err;
    const { data, error } = await admin.rpc("process_google_play_payment", {
      _user_id: input.userId,
      _product_id: input.productId,
      _verified_product_id: input.productId,
      _product_type: input.productType,
      _purchase_token: input.purchaseToken,
      _order_id: input.orderId ?? null,
      _purchase_state: "pending_verification",
      _acknowledged: false,
      _consumed: false,
      _expires_at: input.productType === "subs" ? fallbackSubExpiry(input.productId, normalizePurchaseTime(input.purchaseTime)) : null,
      _credits: fallbackCredits,
      _plan: fallbackPlan?.plan ?? null,
      _monthly_credits: fallbackPlan?.monthly ?? null,
      _daily_credits: fallbackPlan?.daily ?? null,
      _credit_type: input.productType === "subs" ? "subscription" : "topup",
      _credit_bucket: input.productType === "subs" ? "monthly" : "topup",
      _credit_source: input.productType === "subs" ? "google_play_purchase_or_renewal" : "google_play_topup",
      _credit_reference_id: input.purchaseToken,
      _raw_response: { source: input.source, pendingVerification: true, googleApiError: err instanceof Error ? err.message : String(err), quantity: requestedQuantity, totalAmount: input.totalAmount ?? null },
      _purchase_time: normalizePurchaseTime(input.purchaseTime),
      _quantity: requestedQuantity,
    });
    await storePaymentAudit(admin, input.purchaseToken, requestedQuantity, input.totalAmount ?? null);
    console.log("DB RESULT:", data, error);
    console.log("WHY PURCHASE IS PENDING:", {
      purchaseToken: input.purchaseToken,
      reason: "Google purchase verification unavailable",
      googleApiError: err instanceof Error ? err.message : String(err),
      pendingVerification: true,
      creditsAdded: data?.creditsAdded ?? data?.credits_added ?? 0,
    });
    console.log("PENDING PURCHASE:", input.purchaseToken);
    console.log("payment pending verification stored", { purchaseToken: input.purchaseToken, userId: input.userId, productId: input.productId, dbError: error?.message, dbResult: data });
    const finalResult = data ?? structuredPaymentResult({ success: true, pending: true, pendingVerification: true, status: "pending_verification", creditsAdded: 0, credits_added: 0 });
    console.log("FINAL RESPONSE", finalResult);
    return finalResult;
  }

  console.log("GOOGLE API RESPONSE", verified);
  console.log("payment verification success", { purchaseToken: input.purchaseToken, productId: input.productId, verifiedProductId, orderId: input.orderId ?? verified?.orderId });

  const plan = input.productType === "subs" ? PRODUCT_TO_PLAN[input.productId] : null;
  const credits = input.productType === "subs"
    ? (isTrial ? 0 : plan!.monthly)
    : getTopUpCredits(canonicalProductId) * requestedQuantity;
  const referenceId = input.productType === "subs" ? `${input.productId}:${expiresAt ?? input.purchaseToken}` : input.purchaseToken;

  const { data, error } = await admin.rpc("process_google_play_payment", {
    _user_id: input.userId,
    _product_id: input.productId,
    _verified_product_id: verifiedProductId,
    _product_type: input.productType,
    _purchase_token: input.purchaseToken,
    _order_id: input.orderId ?? verified?.orderId ?? null,
    _purchase_state: purchaseState,
    _acknowledged: Boolean(verified?.acknowledgementState === 1 || verified?.acknowledgementState === "ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED"),
    _consumed: input.productType === "inapp" ? Boolean(verified?.consumptionState === 1) : false,
    _expires_at: expiresAt,
    _credits: credits,
    _plan: plan?.plan ?? null,
    _monthly_credits: plan?.monthly ?? null,
    _daily_credits: plan?.daily ?? null,
    _credit_type: input.productType === "subs" ? "subscription" : "topup",
    _credit_bucket: input.productType === "subs" ? "monthly" : "topup",
    _credit_source: input.productType === "subs" ? "google_play_purchase_or_renewal" : "google_play_topup",
    _credit_reference_id: referenceId,
    _raw_response: { ...verified, source: input.source, quantity: requestedQuantity, totalAmount: input.totalAmount ?? null, expectedAmount: expectedTopUpAmount },
    _purchase_time: purchaseTime,
    _quantity: requestedQuantity,
  });
  await storePaymentAudit(admin, input.purchaseToken, requestedQuantity, input.totalAmount ?? null);
  console.log("DB RESULT:", data, error);

  if (error || data?.error) {
    console.log("WHY CREDITS NOT ADDED:", {
      purchaseToken: input.purchaseToken,
      reason: error?.message ?? data?.error,
      dbResult: data,
      dbError: error,
    });
    console.error("payment DB insert/update failed", { purchaseToken: input.purchaseToken, error: error?.message ?? data?.error, productId: input.productId, orderId: input.orderId });
    const finalResult = structuredPaymentResult({ success: false, error: "Credit update failed. Please retry.", retryable: true });
    console.log("FINAL RESPONSE", finalResult);
    return finalResult;
  }

  if (data?.pending || data?.pendingVerification || Number(data?.creditsAdded ?? data?.credits_added ?? 0) === 0) {
    console.log("WHY PURCHASE IS PENDING OR ZERO CREDIT:", {
      purchaseToken: input.purchaseToken,
      status: data?.status,
      pending: data?.pending,
      pendingVerification: data?.pendingVerification,
      alreadyProcessed: data?.alreadyProcessed,
      duplicate: data?.duplicate,
      creditsAdded: data?.creditsAdded ?? data?.credits_added,
      error: data?.error,
    });
  }

  console.log("payment DB insert/update success", { purchaseToken: input.purchaseToken, productId: input.productId, creditsAdded: data?.creditsAdded ?? data?.credits_added, alreadyProcessed: data?.alreadyProcessed ?? data?.duplicate, ms: Date.now() - startedAt });

  // Server-side environment / test classification — never trust the client.
  // Google Play marks license-tester / sandbox purchases via:
  //   - subscriptionsv2: presence of `testPurchase` object (or empty {})
  //   - products v3:    `purchaseType === 0` (TEST), `=== 1` (PROMO)
  // Anything else is a real production purchase.
  try {
    const isTestSub = input.productType === "subs" && verified?.testPurchase !== undefined;
    const isTestProd = input.productType === "inapp" && Number(verified?.purchaseType) === 0;
    const isPromo = input.productType === "inapp" && Number(verified?.purchaseType) === 1;
    const isTest = Boolean(isTestSub || isTestProd);
    const purchaseType = isTest ? "sandbox" : (isPromo ? "real" : "real");
    const environment = isTest ? "test" : "production";

    await admin.from("purchases").update({
      environment,
      purchase_type: purchaseType,
      is_test: isTest,
      verified_server_side: true,
      platform: "playstore",
      raw_provider_response: verified ?? null,
    }).eq("purchase_token", input.purchaseToken);

    await admin.from("google_play_purchases").update({
      environment,
      purchase_type: purchaseType,
      is_test: isTest,
      verified_server_side: true,
      raw_provider_response: verified ?? null,
    }).eq("purchase_token", input.purchaseToken);

    if (input.productType === "subs") {
      await admin.from("user_subscriptions").update({
        environment,
        is_test: isTest,
        platform: "playstore",
      }).eq("user_id", input.userId);
    }

    if (isTest) {
      console.log("server-side test purchase detected", {
        purchaseToken: input.purchaseToken,
        productId: input.productId,
        userId: input.userId,
      });
    }
  } catch (classifyErr) {
    console.error("environment_classify_failed", {
      purchaseToken: input.purchaseToken,
      error: classifyErr instanceof Error ? classifyErr.message : String(classifyErr),
    });
    // Fraud-safe log
    await admin.from("purchase_fraud_log").insert({
      user_id: input.userId,
      purchase_token: input.purchaseToken,
      product_id: input.productId,
      reason: "environment_classification_failed",
      severity: "warn",
      details: { error: classifyErr instanceof Error ? classifyErr.message : String(classifyErr) },
    }).then(() => {}, () => {});
  }

  // Append immutable ledger entry. Only fires for fresh, non-duplicate grants.
  // Failures here are logged but never block the payment response — reconciliation
  // will surface any missing entries.
  if (
    !data?.alreadyProcessed && !data?.duplicate &&
    Number(data?.creditsAdded ?? data?.credits_added ?? 0) > 0
  ) {
    await recordPurchaseLedger(admin, {
      userId: input.userId,
      purchaseToken: input.purchaseToken,
      productId: input.productId,
      productType: input.productType,
      creditsAdded: Number(data?.creditsAdded ?? data?.credits_added ?? 0),
      bucket: input.productType === "subs" ? "monthly" : "topup",
      source: input.productType === "subs" ? "google_play_purchase_or_renewal" : "google_play_topup",
      referenceId: referenceId,
      orderId: input.orderId ?? verified?.orderId ?? null,
      quantity: requestedQuantity,
      paidAmount: input.totalAmount ?? null,
    });
  }

  const finalResult = input.source === "retry_job" ? { ...data, googleVerifiedNow: true, pendingVerification: false, fallbackCredited: false } : data;
  console.log("FINAL RESPONSE", finalResult);
  return finalResult;
}

export async function handleVerifyPaymentRequest(req: Request) {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return jsonResponse({ success: false, credits_added: 0, error: "Method not allowed" }, 405);

  try {
    const userId = await resolveUserIdFromAuth(req.headers.get("Authorization") ?? "");
    const body = await req.json().catch(() => null);
    const productId = body?.productId ?? body?.payment_id;
    const purchaseToken = body?.purchaseToken ?? body?.payment_id;
    const orderId = body?.orderId ?? body?.order_id ?? null;
    const purchaseTime = body?.purchaseTime ?? body?.purchase_time ?? null;
    const quantity = body?.quantity ?? 1;
    const totalAmount = body?.totalAmount ?? body?.total_amount ?? null;
    const productType = body?.productType;

    if (typeof productId !== "string" || typeof purchaseToken !== "string" || typeof userId !== "string" || !["subs", "inapp"].includes(productType)) {
      console.log("VERIFY REQUEST", { productId, purchaseToken, userId, productType, invalid: true });
      console.log("WHY CREDITS NOT ADDED:", { reason: "Invalid purchase payload", productId, hasPurchaseToken: typeof purchaseToken === "string", userId, productType });
      return jsonResponse(structuredPaymentResult({ success: false, error: "Invalid purchase payload" }), 400);
    }

    if (!productId.trim() || !purchaseToken.trim() || !userId.trim() || productId.length > 160 || purchaseToken.length > 4096) {
      console.log("VERIFY REQUEST", { productId, purchaseToken, userId, productType, invalid: true });
      console.log("WHY CREDITS NOT ADDED:", { reason: "Invalid purchase payload values", productIdLength: productId.length, purchaseTokenLength: purchaseToken.length, userId });
      return jsonResponse(structuredPaymentResult({ success: false, error: "Invalid purchase payload" }), 400);
    }

    const result = await verifyAndProcessGooglePlayPurchase({ userId, productId, quantity, totalAmount, purchaseToken, orderId, purchaseTime, productType, source: "client_verify" });
    console.log("FINAL RESPONSE", result);
    return jsonResponse(result, result.success ? 200 : 400);
  } catch (err) {
    if (err instanceof Response) return err;
    console.error("verify-payment error", err);
    if (isTemporaryGoogleVerificationError(err)) {
      const finalResult = structuredPaymentResult({ success: true, pending: true, pendingVerification: true, status: "pending_verification", creditsAdded: 0, credits_added: 0, error: undefined });
      console.log("WHY PURCHASE IS PENDING:", { reason: "Temporary Google verification error", error: err instanceof Error ? err.message : String(err) });
      console.log("FINAL RESPONSE", finalResult);
      return jsonResponse(finalResult, 200);
    }
    const finalResult = structuredPaymentResult({ success: false, error: getPublicVerificationError(err), retryable: true });
    console.log("WHY CREDITS NOT ADDED:", { reason: getPublicVerificationError(err), error: err instanceof Error ? err.message : String(err) });
    console.log("FINAL RESPONSE", finalResult);
    // Return 202 instead of 500 so the client surfaces "pending verification" UX rather than a hard error toast.
    return jsonResponse(finalResult, 202);
  }
}
