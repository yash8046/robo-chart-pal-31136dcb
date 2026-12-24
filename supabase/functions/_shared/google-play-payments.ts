import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { purchaseIdempotencyKey, requestHash } from "./idempotency.ts";
import {
  GooglePlayApiError,
  isDefinitiveGoogleRejection,
  isTemporaryGoogleError,
  maskToken,
  playAccountId,
  productStanding,
  PRODUCT_TO_PLAN,
  resolveVerifiedSubscription,
  subscriptionStanding,
  verifiedQuantity,
} from "./payments/googlePlayPolicy.ts";

export { maskToken, PRODUCT_TO_PLAN };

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
        tokenRef: maskToken(args.purchaseToken),
        error: error?.message ?? (data as { error?: string })?.error,
      });
    } else if ((data as { replayed?: boolean })?.replayed) {
      console.log("ledger_replayed", { tokenRef: maskToken(args.purchaseToken) });
    }
  } catch (err) {
    console.error("ledger_record_threw", {
      tokenRef: maskToken(args.purchaseToken),
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

export const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version, x-google-play-webhook-token",
};

const PACKAGE_NAME = "com.algo.insight";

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

export async function getGoogleAccessToken() {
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
  if (!resp.ok) throw new GooglePlayApiError("auth", resp.status, await resp.text());
  const data = await resp.json();
  return data.access_token as string;
}

export async function verifySubscription(accessToken: string, purchaseToken: string) {
  const resp = await fetch(`https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${PACKAGE_NAME}/purchases/subscriptionsv2/tokens/${encodeURIComponent(purchaseToken)}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!resp.ok) throw new GooglePlayApiError("subscription verification", resp.status, await resp.text());
  const verified = await resp.json();
  return verified;
}

/** Raw Play purchase state, used for orphan recovery + unattributed revenue. */
export async function fetchPlayPurchaseSnapshot(
  accessToken: string,
  input: { productType: "subs" | "inapp"; productId: string; purchaseToken: string },
): Promise<Record<string, unknown>> {
  const url = input.productType === "subs"
    ? `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${PACKAGE_NAME}/purchases/subscriptionsv2/tokens/${encodeURIComponent(input.purchaseToken)}`
    : `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${PACKAGE_NAME}/purchases/products/${encodeURIComponent(input.productId)}/tokens/${encodeURIComponent(input.purchaseToken)}`;
  const resp = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` } });
  if (!resp.ok) throw new GooglePlayApiError("purchase lookup", resp.status, await resp.text());
  return await resp.json();
}

/**
 * Resolve the app user id that the client attached to the Play purchase as
 * `obfuscatedAccountId`. This is the recovery path for purchases whose
 * client-side verification never reached us: Google still knows who bought,
 * so an orphaned purchase can be self-healed instead of being lost.
 * Returns null for legacy purchases that carry no account identifier.
 */
export async function resolvePlayAccountId(
  accessToken: string,
  input: { productType: "subs" | "inapp"; productId: string; purchaseToken: string },
  snapshot?: Record<string, unknown>,
): Promise<string | null> {
  return playAccountId(input.productType, snapshot ?? await fetchPlayPurchaseSnapshot(accessToken, input));
}

/** Purchases Google refunded, charged back or revoked in the last `days` days. */
export async function listVoidedPurchases(accessToken: string, days = 7): Promise<Array<{ purchaseToken: string; orderId?: string }>> {
  const voided: Array<{ purchaseToken: string; orderId?: string }> = [];
  let pageToken = "";
  for (let page = 0; page < 10; page += 1) {
    const query = new URLSearchParams({ startTime: String(Date.now() - days * 24 * 60 * 60 * 1000), type: "1", maxResults: "1000" });
    if (pageToken) query.set("token", pageToken);
    const resp = await fetch(`https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${PACKAGE_NAME}/purchases/voidedpurchases?${query}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!resp.ok) throw new GooglePlayApiError("voided purchases list", resp.status, await resp.text());
    const data = await resp.json();
    voided.push(...(data?.voidedPurchases ?? []));
    pageToken = data?.tokenPagination?.nextPageToken ?? "";
    if (!pageToken) break;
  }
  return voided;
}

async function verifyProduct(accessToken: string, productId: string, purchaseToken: string) {
  const resp = await fetch(`https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${PACKAGE_NAME}/purchases/products/${encodeURIComponent(productId)}/tokens/${encodeURIComponent(purchaseToken)}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!resp.ok) throw new GooglePlayApiError(`top-up verification (${productId})`, resp.status, await resp.text());
  const verified = await resp.json();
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
        console.log("subscription already acknowledged", { productId, tokenRef: maskToken(purchaseToken) });
        return true;
      }
      console.warn("subscription acknowledge failed", { productId, tokenRef: maskToken(purchaseToken), status: resp.status, body: txt });
      return false;
    }
    console.log("subscription acknowledged server-side", { productId, tokenRef: maskToken(purchaseToken) });
    return true;
  } catch (err) {
    console.warn("subscription acknowledge threw", { productId, tokenRef: maskToken(purchaseToken), error: err instanceof Error ? err.message : String(err) });
    return false;
  }
}

/**
 * Credit packs must be acknowledged within three days or Google refunds them.
 * The app consumes the pack (which also acknowledges it), but it may never be
 * reopened, so the grant acknowledges it here. Consuming afterwards still works.
 */
async function acknowledgeProduct(accessToken: string, productId: string, purchaseToken: string) {
  try {
    const resp = await fetch(
      `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${PACKAGE_NAME}/purchases/products/${encodeURIComponent(productId)}/tokens/${encodeURIComponent(purchaseToken)}:acknowledge`,
      { method: "POST", headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" }, body: "{}" },
    );
    if (!resp.ok) console.warn("top-up acknowledge failed", { productId, tokenRef: maskToken(purchaseToken), status: resp.status });
  } catch (err) {
    console.warn("top-up acknowledge threw", { productId, tokenRef: maskToken(purchaseToken), error: err instanceof Error ? err.message : String(err) });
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
      // Only "this token is not that product" justifies trying the next alias.
      if (!isDefinitiveGoogleRejection(err)) break;
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Google top-up verification failed");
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
  if (/Unknown subscription product|Unknown top-up product|Invalid purchase payload/i.test(message)) return message;
  if (isDefinitiveGoogleRejection(err)) return "Google Play did not recognise this purchase.";
  return "Payment verification failed. Please retry.";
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
      console.warn("payment backend verification retry", { label, tokenRef: maskToken(purchaseToken), attempt, error: err instanceof Error ? err.message : String(err) });
      if (!isTemporaryGoogleError(err) || attempt === 3) break;
      await delay(1000 * attempt);
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Google verification failed");
}

function ownedByAnotherAccount(purchaseToken: string, orderId: string | null, creditedToPurchasingAccount: boolean, expiryDate: string | null = null) {
  // A purchase token belongs to one app account. Surface the conflict so the
  // UI can ask the user to sign in with the original account. When the payer
  // already has the credits, this device may finish (consume) the purchase.
  return structuredPaymentResult({
    success: false,
    status: "purchase_token_owned_by_other_user",
    error: "This purchase is already linked to a different account. Please sign in with that account to restore it.",
    alreadyProcessed: true,
    duplicate: true,
    creditedToPurchasingAccount,
    subscriptionActive: false,
    expiryDate,
    payment_id: purchaseToken,
    order_id: orderId,
  });
}

/** Rows whose credits Google has never confirmed; they must be verified again. */
const UNCONFIRMED_STATES = ["pending_verification", "credited_pending_verification", "verification_rejected"];

/**
 * Answer from our own records only when they are conclusive: a different owner,
 * or a confirmed grant that cannot have changed. A lapsed subscription is
 * checked with Google again, because its renewal may never have reached us.
 */
async function getProcessedPurchase(admin: ReturnType<typeof createClient>, purchaseToken: string, userId: string) {
  const { data: purchase, error: purchaseError } = await admin
    .from("purchases")
    .select("user_id,order_id,type,expiry_time,status")
    .eq("purchase_token", purchaseToken)
    .maybeSingle();
  if (purchaseError) {
    console.error("purchase ledger duplicate lookup failed", { tokenRef: maskToken(purchaseToken), error: purchaseError.message });
  }

  const { data: play, error } = await admin
    .from("google_play_purchases")
    .select("user_id,order_id,purchase_state,expires_at")
    .eq("purchase_token", purchaseToken)
    .maybeSingle();
  if (error) {
    console.error("payment duplicate lookup failed", { tokenRef: maskToken(purchaseToken), error: error.message });
  }

  const orderId = purchase?.order_id ?? play?.order_id ?? null;
  if (purchase && purchase.user_id !== userId) {
    console.warn("payment token owned by different user", { tokenRef: maskToken(purchaseToken), originalUserId: purchase.user_id, requestUserId: userId });
    return ownedByAnotherAccount(purchaseToken, orderId, true, purchase.expiry_time ?? null);
  }
  // An unconfirmed row proves nothing about ownership; Google decides below.
  if (play && play.user_id !== userId && !UNCONFIRMED_STATES.includes(play.purchase_state)) {
    console.warn("payment token owned by different user", { tokenRef: maskToken(purchaseToken), originalUserId: play.user_id, requestUserId: userId });
    return ownedByAnotherAccount(purchaseToken, orderId, false);
  }

  if (!purchase || (play && UNCONFIRMED_STATES.includes(play.purchase_state))) return null;
  const expiry = play?.expires_at ?? purchase.expiry_time ?? null;
  const isSubscription = purchase.type === "subscription";
  const settled = play && ["credits_granted", "duplicate_verified", "active_trial"].includes(play.purchase_state);
  if (isSubscription && (!settled || !expiry || new Date(expiry) <= new Date())) return null;

  console.log("payment duplicate detection", { tokenRef: maskToken(purchaseToken), duplicate: true });
  return structuredPaymentResult({
    success: true,
    status: "already_processed",
    alreadyProcessed: true,
    duplicate: true,
    pendingVerification: false,
    subscriptionActive: isSubscription,
    expiryDate: expiry,
    payment_id: purchaseToken,
    order_id: orderId,
  });
}

/**
 * Google could not confirm the purchase yet. Remember it so the retry worker
 * finishes the job, but grant nothing: an unconfirmed token is only a claim.
 */
async function deferUnverifiedPurchase(admin: ReturnType<typeof createClient>, input: ProcessInput, reason: string, googleUnavailable = false) {
  const { error } = await admin.from("google_play_purchases").upsert({
    user_id: input.userId,
    product_id: input.productId,
    product_type: input.productType,
    purchase_token: input.purchaseToken,
    order_id: input.orderId ?? null,
    purchase_state: "pending_verification",
    acknowledged: false,
    consumed: false,
    quantity: 1,
    raw_response: { source: input.source, pendingVerification: true, reason: reason.slice(0, 500), deferred_at: new Date().toISOString() },
  }, { onConflict: "purchase_token", ignoreDuplicates: true });
  if (error) {
    // Nothing durable was stored: the caller must keep its own copy and retry.
    console.error("payment deferral failed", { tokenRef: maskToken(input.purchaseToken), error: error.message });
    return structuredPaymentResult({ success: false, error: "Payment verification is temporarily unavailable. Please retry shortly.", retryable: true });
  }
  // Rotate the row to the back of the retry queue (oldest updated_at first).
  await admin.from("google_play_purchases").update({ updated_at: new Date().toISOString() })
    .eq("purchase_token", input.purchaseToken).in("purchase_state", UNCONFIRMED_STATES);
  console.log("payment awaiting Google confirmation", { tokenRef: maskToken(input.purchaseToken), userId: input.userId, productId: input.productId, reason: reason.slice(0, 200) });
  return structuredPaymentResult({ success: true, pending: true, pendingVerification: true, status: "pending_verification", googleUnavailable });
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

type ProcessInput = {
  userId: string;
  /** The app's claim. Google's response decides what was actually bought. */
  productId: string;
  purchaseToken: string;
  orderId?: string | null;
  productType: "subs" | "inapp";
  source: "client_verify" | "webhook" | "retry_job";
};

export async function verifyAndProcessGooglePlayPurchase(input: ProcessInput): Promise<Record<string, unknown>> {
  const startedAt = Date.now();
  const tokenRef = maskToken(input.purchaseToken);
  console.log("payment received", { source: input.source, userId: input.userId, productId: input.productId, productType: input.productType, tokenRef });

  const admin = createClient(supabaseUrl, serviceRoleKey);
  if (input.productType === "subs" ? !PRODUCT_TO_PLAN[input.productId] : !isTopUpProduct(input.productId)) {
    throw new Error(input.productType === "subs" ? "Unknown subscription product" : "Unknown top-up product");
  }
  const processed = input.source === "client_verify" ? await getProcessedPurchase(admin, input.purchaseToken, input.userId) : null;
  if (processed) return processed;

  // deno-lint-ignore no-explicit-any
  let verified: any;
  let accessToken: string;
  let topUp: Awaited<ReturnType<typeof verifyTopUpProduct>> | null = null;
  try {
    accessToken = await withGoogleVerificationRetry("access_token", input.purchaseToken, getGoogleAccessToken);
    if (input.productType === "subs") {
      verified = await withGoogleVerificationRetry("subscription", input.purchaseToken, () => verifySubscription(accessToken, input.purchaseToken));
    } else {
      topUp = await withGoogleVerificationRetry("inapp", input.purchaseToken, () => verifyTopUpProduct(accessToken, input.productId, input.purchaseToken));
      verified = topUp.verified;
    }
  } catch (err) {
    console.error("payment Google verification unavailable", { tokenRef, userId: input.userId, productId: input.productId, error: err instanceof Error ? err.message : String(err) });
    if (!isTemporaryGoogleError(err)) throw err;
    return await deferUnverifiedPurchase(admin, input, err instanceof Error ? err.message : String(err), true);
  }

  // The account Google recorded at checkout owns the purchase. If someone else
  // submits it (the buyer switched accounts before verification finished), the
  // payer is credited and the caller is refused. If the paying account was
  // deleted, the purchase may be restored to the buyer's new account.
  const buyer = playAccountId(input.productType, verified);
  if (buyer && buyer !== input.userId.toLowerCase()) {
    const { data: buyerProfile, error: buyerError } = await admin.from("profiles").select("id").eq("id", buyer).maybeSingle();
    if (buyerError) return await deferUnverifiedPurchase(admin, input, `buyer lookup failed: ${buyerError.message}`);
    if (buyerProfile) {
      console.warn("payment belongs to a different app account", { tokenRef, buyer, requestUserId: input.userId });
      const credited: Record<string, unknown> = await verifyAndProcessGooglePlayPurchase({ ...input, userId: buyer });
      return ownedByAnotherAccount(input.purchaseToken, verified?.orderId ?? null, credited.success === true && credited.pending !== true);
    }
  }

  let productId = input.productId;
  let verifiedProductId = input.productId;
  let expiresAt: string | null = null;
  let purchaseTime: string | null = null;
  let purchaseState = "purchased";
  let isTrial = false;
  let quantity = 1;
  let orderId: string | null = null;

  if (input.productType === "subs") {
    const resolved = resolveVerifiedSubscription(verified, input.productId);
    if (!resolved) throw new Error("Unknown subscription product");
    if (resolved.productId !== input.productId) {
      console.warn("payment product corrected to Google's record", { tokenRef, claimed: input.productId, verified: resolved.productId });
    }
    const { lineItem } = resolved;
    productId = verifiedProductId = resolved.productId;
    expiresAt = resolved.expiresAt;
    purchaseTime = normalizePurchaseTime(verified?.startTime);
    orderId = lineItem?.latestSuccessfulOrderId ?? verified?.latestOrderId ?? input.orderId ?? null;
    const subscriptionState = verified?.subscriptionState ?? "";
    const standing = subscriptionStanding(subscriptionState, expiresAt);
    if (standing !== "entitled") {
      console.warn("payment verification rejected", { tokenRef, productId, subscriptionState, expiresAt });
      // Cash and other delayed payments complete later; the retry worker watches them.
      if (subscriptionState === "SUBSCRIPTION_STATE_PENDING") return await deferUnverifiedPurchase(admin, input, subscriptionState);
      return structuredPaymentResult({
        success: false,
        error: "Subscription is not active",
        state: subscriptionState || "expired",
        status: standing === "ended" ? "expired" : "inactive",
        googleVerifiedNow: true,
        retryable: standing === "waiting",
      });
    }
    purchaseState = subscriptionState === "SUBSCRIPTION_STATE_IN_GRACE_PERIOD" ? "grace" : "purchased";

    // Free-trial detection (subscriptionPurchaseV2): default to NOT trial and
    // flip only on a positive signal, so real revenue is never zeroed.
    const recurringUnitsRaw = lineItem?.autoRenewingPlan?.recurringPrice?.units
      ?? lineItem?.prepaidPlan?.recurringPrice?.units
      ?? null;
    const recurringUnitsNum = recurringUnitsRaw !== null ? Number(recurringUnitsRaw) : NaN;
    const offerTags: string[] = Array.isArray(lineItem?.offerDetails?.offerTags) ? lineItem.offerDetails.offerTags : [];
    const offerId: string = lineItem?.offerDetails?.offerId ?? "";
    isTrial = recurringUnitsNum === 0 || offerTags.some((t) => typeof t === "string" && /trial/i.test(t)) || /trial|free/i.test(offerId);
    if (isTrial) console.log("subscription in trial period - activating plan with monthly credits", { tokenRef, productId, recurringUnitsRaw, offerId, offerTags });

    // Server-side acknowledge as safety net. Google revokes unacknowledged subs after 3 days.
    const alreadyAck = verified?.acknowledgementState === 1 || verified?.acknowledgementState === "ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED";
    if (!alreadyAck) await acknowledgeSubscription(accessToken, productId, input.purchaseToken);
  } else {
    productId = topUp!.canonicalProductId;
    verifiedProductId = topUp!.verifiedProductId;
    quantity = verifiedQuantity(verified);
    purchaseTime = normalizePurchaseTime(Number(verified?.purchaseTimeMillis) || null);
    orderId = verified?.orderId ?? input.orderId ?? null;
    const standing = productStanding(verified);
    console.log("payment verification result", { tokenRef, productId, verifiedProductId, purchaseState: verified?.purchaseState, consumptionState: verified?.consumptionState, quantity });
    if (standing === "pending") return await deferUnverifiedPurchase(admin, input, "payment pending at Google");
    if (standing === "cancelled") {
      return structuredPaymentResult({ success: false, error: "Top-up purchase was cancelled or refunded", state: verified?.purchaseState, status: "cancelled", googleVerifiedNow: true, retryable: false });
    }
  }

  console.log("payment verification success", { tokenRef, productId, verifiedProductId, orderId });

  const plan = input.productType === "subs" ? PRODUCT_TO_PLAN[productId] : null;
  const credits = plan ? plan.monthly : getTopUpCredits(productId) * quantity;
  const expectedAmount = plan ? null : getTopUpPrice(productId) * quantity;
  const referenceId = input.productType === "subs" ? `${productId}:${expiresAt ?? input.purchaseToken}` : input.purchaseToken;

  // A row parked by the wrong signed-in account (Google was unreachable, so
  // nothing was granted) moves to the confirmed buyer before the grant.
  await admin.from("google_play_purchases").update({ user_id: input.userId })
    .eq("purchase_token", input.purchaseToken).neq("user_id", input.userId)
    .in("purchase_state", ["pending_verification", "verification_rejected"]);

  const { data, error } = await admin.rpc("process_google_play_payment", {
    _user_id: input.userId,
    _product_id: productId,
    _verified_product_id: verifiedProductId,
    _product_type: input.productType,
    _purchase_token: input.purchaseToken,
    _order_id: orderId,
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
    // `pendingVerification: false` must overwrite a flag stored while Google was unreachable.
    _raw_response: { ...verified, source: input.source, quantity, expectedAmount, isTrial, pendingVerification: false },
    _purchase_time: purchaseTime,
    _quantity: quantity,
  });

  if (error || data?.error) {
    console.error("payment DB insert/update failed", { tokenRef, error: error?.message ?? data?.error, productId, orderId });
    return structuredPaymentResult({ success: false, error: "Credit update failed. Please retry.", retryable: true });
  }
  const alreadyProcessed = Boolean(data?.alreadyProcessed || data?.duplicate);

  if (input.productType === "inapp") {
    await admin.from("google_play_purchases").update({ paid_amount: expectedAmount }).eq("purchase_token", input.purchaseToken);
    if (Number(verified?.acknowledgementState ?? 0) !== 1 && Number(verified?.consumptionState ?? 0) !== 1) {
      await acknowledgeProduct(accessToken, verifiedProductId, input.purchaseToken);
    }
  }

  // Older builds credited before Google confirmed. Google has now confirmed.
  const now = new Date().toISOString();
  await Promise.all([
    admin.from("google_play_purchases").update({ purchase_state: "credits_granted", verified_at: now, updated_at: now })
      .eq("purchase_token", input.purchaseToken).eq("purchase_state", "credited_pending_verification"),
    admin.from("purchases").update({ status: "credited", updated_at: now })
      .eq("purchase_token", input.purchaseToken).eq("status", "credited_pending_verification"),
  ]);

  // Google keeps one token across renewals, so a known token grants nothing
  // above. Store the confirmed expiry, or a restore after a missed renewal
  // would report success and leave the account on the free plan.
  let standing: Record<string, unknown> = {};
  if (input.productType === "subs" && alreadyProcessed) {
    const { data: mark, error: markError } = await admin.rpc("mark_google_play_entitlement_state", {
      _user_id: input.userId,
      _purchase_token: input.purchaseToken,
      _product_id: productId,
      _plan: plan!.plan,
      _google_state: verified?.subscriptionState,
      _expiry_time: expiresAt,
      _auto_renewing: Boolean(verified?.lineItems?.some((item: { autoRenewingPlan?: unknown }) => item?.autoRenewingPlan)),
      _cancel_reason: null,
    });
    if (markError) {
      console.error("payment entitlement refresh failed", { tokenRef, error: markError.message });
      return structuredPaymentResult({ success: false, error: "Subscription update failed. Please retry.", retryable: true });
    }
    standing = { subscriptionActive: Boolean((mark as { kept_premium?: boolean } | null)?.kept_premium), expiryDate: expiresAt };
  }

  console.log("payment DB insert/update success", { tokenRef, productId, creditsAdded: data?.creditsAdded ?? data?.credits_added, alreadyProcessed, ms: Date.now() - startedAt });

  // Server-side environment / test classification — never trust the client.
  // Google Play marks license-tester / sandbox purchases via:
  //   - subscriptionsv2: presence of `testPurchase` object (or empty {})
  //   - products v3:    `purchaseType === 0` (TEST), `=== 1` (PROMO)
  // Anything else is a real production purchase.
  try {
    const isTestSub = input.productType === "subs" && verified?.testPurchase !== undefined;
    const isTestProd = input.productType === "inapp" && Number(verified?.purchaseType) === 0;
    const isTest = Boolean(isTestSub || isTestProd);
    const purchaseType = isTest ? "sandbox" : "real";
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
        tokenRef: maskToken(input.purchaseToken),
        productId,
        userId: input.userId,
      });
    }
  } catch (classifyErr) {
    console.error("environment_classify_failed", {
      tokenRef: maskToken(input.purchaseToken),
      error: classifyErr instanceof Error ? classifyErr.message : String(classifyErr),
    });
    // Fraud-safe log
    await admin.from("purchase_fraud_log").insert({
      user_id: input.userId,
      purchase_token: input.purchaseToken,
      product_id: productId,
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
      productId,
      productType: input.productType,
      creditsAdded: Number(data?.creditsAdded ?? data?.credits_added ?? 0),
      bucket: input.productType === "subs" ? "monthly" : "topup",
      source: input.productType === "subs" ? "google_play_purchase_or_renewal" : "google_play_topup",
      referenceId: referenceId,
      orderId,
      quantity,
      paidAmount: expectedAmount,
    });
  }

  return { ...data, ...standing, productId, plan: plan?.plan ?? null, googleVerifiedNow: true, pendingVerification: false, fallbackCredited: false };
}

export async function handleVerifyPaymentRequest(req: Request) {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return jsonResponse({ success: false, credits_added: 0, error: "Method not allowed" }, 405);

  try {
    const userId = await resolveUserIdFromAuth(req.headers.get("Authorization") ?? "");
    const body = await req.json().catch(() => null);
    const productId = body?.productId ?? body?.payment_id;
    const purchaseToken = body?.purchaseToken ?? body?.payment_id;
    const rawOrderId = body?.orderId ?? body?.order_id;
    const orderId = typeof rawOrderId === "string" ? rawOrderId.slice(0, 200) : null;
    // Quantity, amount and purchase time sent by older app builds are ignored:
    // Google's own record of the purchase supplies all three.
    const productType = body?.productType;

    if (typeof productId !== "string" || typeof purchaseToken !== "string" || typeof userId !== "string" || !["subs", "inapp"].includes(productType)) {
      return jsonResponse(structuredPaymentResult({ success: false, error: "Invalid purchase payload" }), 400);
    }

    if (!productId.trim() || !purchaseToken.trim() || !userId.trim() || productId.length > 160 || purchaseToken.length > 4096) {
      return jsonResponse(structuredPaymentResult({ success: false, error: "Invalid purchase payload" }), 400);
    }

    const result = await verifyAndProcessGooglePlayPurchase({ userId, productId, purchaseToken, orderId, productType, source: "client_verify" });

    // P0: notify on first-time credit grant from client-verify path. Dedupe
    // via purchase_token collapses this with the webhook notification.
    try {
      const creditsAdded = Number((result as any)?.creditsAdded ?? (result as any)?.credits_added ?? 0);
      const alreadyProcessed = (result as any)?.alreadyProcessed || (result as any)?.duplicate;
      if ((result as any)?.success && !alreadyProcessed && creditsAdded > 0) {
        const { notifyPaymentEvent } = await import("./notify-payment.ts");
        await notifyPaymentEvent({
          userId,
          event: productType === "subs" ? "subscription_activated" : "topup_credited",
          planLabel: String((result as any)?.productId ?? productId),
          creditsAdded,
          purchaseToken,
          orderId,
          provider: "google_play",
        });
      }
    } catch (notifyErr) {
      console.warn("[verify-payment] notify error (non-fatal)", notifyErr);
    }

    return jsonResponse(result, result.success ? 200 : 400);
  } catch (err) {
    if (err instanceof Response) return err;
    console.error("verify-payment error", err);
    const rejected = isDefinitiveGoogleRejection(err);
    const finalResult = structuredPaymentResult({
      success: false,
      status: rejected ? "verification_rejected" : "retry",
      error: getPublicVerificationError(err),
      retryable: !rejected,
    });
    // Return 202 instead of 500 so the client surfaces "pending verification" UX rather than a hard error toast.
    return jsonResponse(finalResult, rejected ? 400 : 202);
  }
}
