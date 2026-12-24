/**
 * Apple App Store (StoreKit 2 + App Store Server API v1) payment verification.
 *
 * Mirrors the safety model of `google-play-payments.ts`:
 *  - The CLIENT is never trusted. It sends only a transactionId; the authoritative
 *    transaction state is re-fetched from Apple's App Store Server API.
 *  - Every JWS we consume is signature-verified (ES256 over the x5c leaf cert).
 *  - Bundle id, revocation and expiry are validated server-side.
 *  - Cross-account replays return a structured conflict instead of double crediting.
 *  - Crediting is delegated to the idempotent `process_apple_payment` RPC, which is
 *    keyed on transaction_id, so replays / restores are always no-ops.
 *
 * Existing Google Play and Razorpay flows are untouched.
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { corsHeaders, jsonResponse, PRODUCT_TO_PLAN } from "./google-play-payments.ts";
import { findAppleSubscription } from "./payments/applePolicy.ts";

export { corsHeaders, jsonResponse };

const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;

const PROD_API = "https://api.storekit.itunes.apple.com";
const SANDBOX_API = "https://api.storekit-sandbox.itunes.apple.com";

/** Consumable credit packs (same economics as Play top-ups). */
export const APPLE_TOPUP_CREDITS: Record<string, number> = {
  credits_25: 25,
  credits_60: 60,
  credits_150: 150,
};

const TOPUP_ALIASES: Record<string, string> = {
  credits_25: "credits_25",
  algo_credits_25: "credits_25",
  credits_60: "credits_60",
  algo_credits_60: "credits_60",
  credits_150: "credits_150",
  algo_credits_150: "credits_150",
};

export function canonicalAppleTopUp(productId: string): string | null {
  const canonical = TOPUP_ALIASES[productId] ?? productId;
  return APPLE_TOPUP_CREDITS[canonical] ? canonical : null;
}

export function applePlanFor(productId: string) {
  return PRODUCT_TO_PLAN[productId] ?? null;
}

// ───────────────────────── base64 / DER helpers ─────────────────────────

function b64uToBytes(input: string): Uint8Array {
  const b64 = input.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(input.length / 4) * 4, "=");
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function b64ToBytes(input: string): Uint8Array {
  const bin = atob(input.replace(/\s/g, ""));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function b64url(input: ArrayBuffer | string) {
  const bytes = typeof input === "string" ? new TextEncoder().encode(input) : new Uint8Array(input);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function pkcs8FromPem(pem: string): ArrayBuffer {
  const body = pem
    .replace(/-----BEGIN [A-Z ]+-----/g, "")
    .replace(/-----END [A-Z ]+-----/g, "")
    .replace(/\s/g, "");
  return b64ToBytes(body).buffer;
}

/**
 * Extract the DER SubjectPublicKeyInfo from an X.509 certificate without a full
 * ASN.1 library: walk the TLV tree down to tbsCertificate → SPKI.
 */
function spkiFromCertificate(der: Uint8Array): ArrayBuffer {
  let pos = 0;
  const readLen = () => {
    let len = der[pos++];
    if (len & 0x80) {
      const n = len & 0x7f;
      len = 0;
      for (let i = 0; i < n; i++) len = (len << 8) | der[pos++];
    }
    return len;
  };
  // Certificate SEQUENCE
  if (der[pos++] !== 0x30) throw new Error("bad certificate");
  readLen();
  // tbsCertificate SEQUENCE
  if (der[pos++] !== 0x30) throw new Error("bad tbsCertificate");
  const tbsLen = readLen();
  const tbsEnd = pos + tbsLen;
  const children: { start: number; end: number; tag: number }[] = [];
  while (pos < tbsEnd) {
    const start = pos;
    const tag = der[pos++];
    const len = readLen();
    pos += len;
    children.push({ start, end: pos, tag });
  }
  // [0] version (optional), serial, sigAlg, issuer, validity, subject, SPKI
  const hasVersion = children[0]?.tag === 0xa0;
  const spki = children[hasVersion ? 6 : 5];
  if (!spki) throw new Error("SPKI not found in certificate");
  return der.slice(spki.start, spki.end).buffer;
}

// ───────────────────────── JWS handling ─────────────────────────

export type AppleJwsHeader = { alg: string; x5c?: string[] };

export function decodeJwsPayload<T = Record<string, unknown>>(jws: string): T {
  const parts = jws.split(".");
  if (parts.length !== 3) throw new Error("Malformed Apple JWS");
  return JSON.parse(new TextDecoder().decode(b64uToBytes(parts[1]))) as T;
}

/** Parse the top-level pieces of an X.509 certificate. Exported for tests. */
export function parseCertificate(der: Uint8Array) {
  let pos = 0;
  const readLen = () => {
    let len = der[pos++];
    if (len & 0x80) {
      const n = len & 0x7f;
      len = 0;
      for (let i = 0; i < n; i++) len = (len << 8) | der[pos++];
    }
    return len;
  };
  if (der[pos++] !== 0x30) throw new Error("bad certificate");
  readLen();
  const tbsStart = pos;
  if (der[pos++] !== 0x30) throw new Error("bad tbsCertificate");
  const tbsLen = readLen();
  pos += tbsLen;
  const tbs = der.slice(tbsStart, pos);
  // signatureAlgorithm
  if (der[pos++] !== 0x30) throw new Error("bad signatureAlgorithm");
  // NOTE: must read the length into a local first. `pos += readLen()` reads the
  // OLD `pos` before readLen() advances it, landing one byte short — that bug
  // made every Apple certificate fail with "unexpected unused bits".
  const algLen = readLen();
  const sigAlg = der.slice(pos, pos + algLen);
  pos += algLen;
  // signatureValue BIT STRING
  if (der[pos++] !== 0x03) throw new Error("bad signatureValue");
  const sigLen = readLen();
  const unused = der[pos++];
  if (unused !== 0) throw new Error("unexpected unused bits");
  const signature = der.slice(pos, pos + sigLen - 1);
  // ecdsa-with-SHA384 = 1.2.840.10045.4.3.3, ecdsa-with-SHA256 = 1.2.840.10045.4.3.2
  const sigHash: "SHA-256" | "SHA-384" = containsBytes(sigAlg, [0x2a, 0x86, 0x48, 0xce, 0x3d, 0x04, 0x03, 0x03])
    ? "SHA-384"
    : "SHA-256";
  return { tbs, signature, sigHash, spki: spkiFromCertificate(der) };
}

const P256_OID = [0x2a, 0x86, 0x48, 0xce, 0x3d, 0x03, 0x01, 0x07];
const P384_OID = [0x2b, 0x81, 0x04, 0x00, 0x22];

function containsBytes(haystack: Uint8Array, needle: number[]) {
  outer: for (let i = 0; i + needle.length <= haystack.length; i++) {
    for (let j = 0; j < needle.length; j++) if (haystack[i + j] !== needle[j]) continue outer;
    return true;
  }
  return false;
}

function curveOfSpki(spki: ArrayBuffer): "P-256" | "P-384" {
  const bytes = new Uint8Array(spki);
  if (containsBytes(bytes, P384_OID)) return "P-384";
  if (containsBytes(bytes, P256_OID)) return "P-256";
  throw new Error("unsupported EC curve");
}

/** Convert a DER ECDSA signature (SEQUENCE { r, s }) to raw r||s for WebCrypto. */
function derSigToRaw(der: Uint8Array, size: number): Uint8Array {
  let pos = 0;
  if (der[pos++] !== 0x30) throw new Error("bad ecdsa signature");
  let len = der[pos++];
  if (len & 0x80) {
    const n = len & 0x7f;
    len = 0;
    for (let i = 0; i < n; i++) len = (len << 8) | der[pos++];
  }
  const readInt = () => {
    if (der[pos++] !== 0x02) throw new Error("bad ecdsa integer");
    const l = der[pos++];
    let v = der.slice(pos, pos + l);
    pos += l;
    while (v.length > size && v[0] === 0) v = v.slice(1);
    const out = new Uint8Array(size);
    out.set(v, size - v.length);
    return out;
  };
  const r = readInt();
  const s = readInt();
  const raw = new Uint8Array(size * 2);
  raw.set(r, 0);
  raw.set(s, size);
  return raw;
}

async function importEcPublicKey(spki: ArrayBuffer, curve: "P-256" | "P-384") {
  return await crypto.subtle.importKey("spki", spki, { name: "ECDSA", namedCurve: curve }, false, ["verify"]);
}

/**
 * SHA-256 of the SubjectPublicKeyInfo of Apple Root CA - G3
 * (certificate SHA-256 63:34:3A:BF:B8:9A:6A:03:EB:B5:7E:9B:3F:5F:A7:BE:7C:4F:5C:75:6F:30:17:B3:A8:C4:88:C3:65:3E:91:79,
 * downloaded from https://www.apple.com/certificateauthority/AppleRootCA-G3.cer).
 * Hard-pinned so verification never depends on a network fetch and never fails open.
 */
export const APPLE_ROOT_G3_SPKI_SHA256 = "9b219d0fbff36a5fb32090571906bceea68617c833a3f61b81e962a8e64db8af";

async function sha256Hex(buf: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", buf);
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Verify an Apple-signed JWS (`signedTransactionInfo`, `signedRenewalInfo`,
 * `signedPayload`). Following Apple's documented verification protocol:
 *   1. alg must be ES256 (no "none"/RSA downgrade),
 *   2. the x5c chain must be leaf → intermediate → Apple Root CA - G3,
 *   3. every certificate must be signed by the next one in the chain,
 *   4. the root must match the pinned Apple Root CA - G3 key,
 *   5. the JWS signature must validate against the leaf certificate key.
 */
export function verifyAppleJws(jws: string): Promise<boolean> {
  return verifyJwsAgainstRoot(jws, APPLE_ROOT_G3_SPKI_SHA256);
}

/** Same as verifyAppleJws with an explicit root pin (tests use a synthetic root). */
export async function verifyJwsAgainstRoot(jws: string, expectedRootSpkiSha256: string): Promise<boolean> {
  try {
    const [rawHeader, rawPayload, rawSig] = jws.split(".");
    if (!rawHeader || !rawPayload || !rawSig) return false;
    const header = JSON.parse(new TextDecoder().decode(b64uToBytes(rawHeader))) as AppleJwsHeader;
    if (header.alg !== "ES256") return false;
    const chain = header.x5c ?? [];
    if (chain.length !== 3) {
      console.warn("apple_jws_unexpected_chain_length", { length: chain.length });
      return false;
    }

    const certs = chain.map((c) => parseCertificate(b64ToBytes(c)));

    // 4 (checked first, cheapest): the root must be the pinned Apple root.
    const actualRoot = await sha256Hex(certs[2].spki);
    if (actualRoot !== expectedRootSpkiSha256) {
      console.warn("apple_jws_root_mismatch");
      return false;
    }

    // 2/3: each cert is signed by its issuer (the next cert in the chain).
    for (let i = 0; i < certs.length - 1; i++) {
      const issuer = certs[i + 1];
      const curve = curveOfSpki(issuer.spki);
      const size = curve === "P-384" ? 48 : 32;
      const key = await importEcPublicKey(issuer.spki, curve);
      const ok = await crypto.subtle.verify(
        { name: "ECDSA", hash: certs[i].sigHash },
        key,
        derSigToRaw(certs[i].signature, size),
        certs[i].tbs,
      );
      if (!ok) {
        console.warn("apple_jws_chain_link_invalid", { index: i });
        return false;
      }
    }

    // 5: the payload signature itself.
    const leafCurve = curveOfSpki(certs[0].spki);
    const leafKey = await importEcPublicKey(certs[0].spki, leafCurve);
    return await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      leafKey,
      b64uToBytes(rawSig),
      new TextEncoder().encode(`${rawHeader}.${rawPayload}`),
    );
  } catch (err) {
    console.error("apple_jws_verify_threw", { error: err instanceof Error ? err.message : String(err) });
    return false;
  }
}


// ───────────────────────── App Store Server API ─────────────────────────

let cachedToken: { token: string; exp: number } | null = null;

export async function getAppleApiToken(): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  if (cachedToken && cachedToken.exp - 60 > now) return cachedToken.token;

  const issuerId = Deno.env.get("APPLE_ISSUER_ID");
  const keyId = Deno.env.get("APPLE_KEY_ID");
  const privateKey = Deno.env.get("APPLE_PRIVATE_KEY");
  const bundleId = Deno.env.get("APPLE_BUNDLE_ID");
  if (!issuerId || !keyId || !privateKey || !bundleId) {
    throw new Error("Apple App Store credentials are not configured");
  }

  const exp = now + 1800; // Apple max is 60 min; keep it short.
  const header = b64url(JSON.stringify({ alg: "ES256", kid: keyId, typ: "JWT" }));
  const payload = b64url(JSON.stringify({
    iss: issuerId,
    iat: now,
    exp,
    aud: "appstoreconnect-v1",
    bid: bundleId,
  }));
  const key = await crypto.subtle.importKey(
    "pkcs8",
    pkcs8FromPem(privateKey),
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    key,
    new TextEncoder().encode(`${header}.${payload}`),
  );
  const token = `${header}.${payload}.${b64url(sig)}`;
  cachedToken = { token, exp };
  return token;
}

/** A failed App Store Server API call, with its HTTP status. */
export class AppleApiError extends Error {
  constructor(path: string, readonly status: number, body: string) {
    super(`Apple API ${path} failed: ${status} ${body.slice(0, 300)}`);
    this.name = "AppleApiError";
  }
}

async function appleApiGet(path: string): Promise<{ data: any; environment: "Production" | "Sandbox" }> {
  const token = await getAppleApiToken();
  // Apple protocol: always query Production first, fall back to Sandbox on 404.
  for (const [base, environment] of [[PROD_API, "Production"], [SANDBOX_API, "Sandbox"]] as const) {
    const resp = await fetch(`${base}${path}`, { headers: { Authorization: `Bearer ${token}` } });
    if (resp.status === 404 || resp.status === 400) {
      const body = await resp.text();
      if (environment === "Production" && /4040010|4040005|TransactionId not found|not found/i.test(body)) continue;
      throw new AppleApiError(path, resp.status, body);
    }
    // Production answers 401 (not 404) for TestFlight/sandbox transactions while
    // the same key works on Sandbox (live-verified 2026-10-17). Falling through is
    // safe: the returned JWS is signature-verified and its signed `environment` is used.
    if (resp.status === 401 && environment === "Production") {
      await resp.text();
      continue;
    }
    if (!resp.ok) throw new AppleApiError(path, resp.status, await resp.text());
    return { data: await resp.json(), environment };
  }
  throw new Error(`Apple API ${path} failed: transaction not found in Production or Sandbox`);
}

export type AppleTransaction = {
  transactionId: string;
  originalTransactionId: string;
  bundleId: string;
  productId: string;
  type: string;
  purchaseDate?: number;
  originalPurchaseDate?: number;
  expiresDate?: number;
  quantity?: number;
  inAppOwnershipType?: string;
  environment?: string;
  revocationDate?: number;
  revocationReason?: number;
  appAccountToken?: string;
  offerType?: number;
  storefront?: string;
  price?: number;
  currency?: string;
};

export async function lookupAppleTransaction(transactionId: string): Promise<AppleTransaction> {
  const { data, environment } = await appleApiGet(`/inApps/v1/transactions/${encodeURIComponent(transactionId)}`);
  const jws = data?.signedTransactionInfo;
  if (typeof jws !== "string") throw new Error("Apple API returned no signedTransactionInfo");
  if (!(await verifyAppleJws(jws))) throw new Error("Apple transaction signature verification failed");
  const tx = decodeJwsPayload<AppleTransaction>(jws);
  return { ...tx, environment: tx.environment ?? environment };
}

export type AppleSubscriptionStatus = {
  status: number;
  transaction: AppleTransaction | null;
  autoRenew: boolean;
  autoRenewProductId?: string | null;
  gracePeriodExpiresDate?: number | null;
  environment: string;
};

export async function lookupAppleSubscription(originalTransactionId: string): Promise<AppleSubscriptionStatus | null> {
  const { data, environment } = await appleApiGet(
    `/inApps/v1/subscriptions/${encodeURIComponent(originalTransactionId)}`,
  );
  const item = findAppleSubscription(data, originalTransactionId) as any;
  if (!item) return null;
  let transaction: AppleTransaction | null = null;
  if (typeof item.signedTransactionInfo === "string" && await verifyAppleJws(item.signedTransactionInfo)) {
    transaction = decodeJwsPayload<AppleTransaction>(item.signedTransactionInfo);
  }
  let autoRenew = true;
  let autoRenewProductId: string | null = null;
  let gracePeriodExpiresDate: number | null = null;
  if (typeof item.signedRenewalInfo === "string" && await verifyAppleJws(item.signedRenewalInfo)) {
    const renewal = decodeJwsPayload<any>(item.signedRenewalInfo);
    autoRenew = Number(renewal?.autoRenewStatus ?? 1) === 1;
    autoRenewProductId = renewal?.autoRenewProductId ?? null;
    gracePeriodExpiresDate = renewal?.gracePeriodExpiresDate ?? null;
  }
  return {
    status: Number(item.status ?? 0),
    transaction,
    autoRenew,
    autoRenewProductId,
    gracePeriodExpiresDate,
    environment: data?.environment ?? environment,
  };
}

// ───────────────────────── verification pipeline ─────────────────────────

function structuredAppleResult(overrides: Record<string, unknown> = {}) {
  return {
    success: false,
    alreadyProcessed: false,
    creditsAdded: 0,
    credits_added: 0,
    ...overrides,
  };
}

function isTemporaryAppleError(err: unknown) {
  if (err instanceof AppleApiError) return err.status === 401 || err.status === 429 || err.status >= 500;
  return /not configured|network|fetch failed|timed? ?out|connection/i.test(err instanceof Error ? err.message : String(err || ""));
}

async function withAppleRetry<T>(label: string, transactionId: string, fn: () => Promise<T>): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      console.warn("apple verification retry", { label, transactionId, attempt, error: err instanceof Error ? err.message : String(err) });
      if (!isTemporaryAppleError(err) || attempt === 3) break;
      await new Promise((r) => setTimeout(r, 1000 * attempt));
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Apple verification failed");
}

async function getProcessedApplePurchase(
  admin: ReturnType<typeof createClient>,
  transactionId: string,
  userId: string,
) {
  const { data, error } = await admin
    .from("apple_purchases")
    .select("user_id,transaction_id,purchase_state,expires_at,product_type")
    .eq("transaction_id", transactionId)
    .maybeSingle();
  if (error) {
    console.error("apple duplicate lookup failed", { transactionId, error: error.message });
    return null;
  }
  if (!data) return null;

  if (data.user_id !== userId) {
    console.warn("apple transaction owned by different user", { transactionId, originalUserId: data.user_id, requestUserId: userId });
    return structuredAppleResult({
      status: "transaction_owned_by_other_user",
      error: "This purchase is already linked to a different account. Please sign in with that account to restore it.",
      alreadyProcessed: true,
      duplicate: true,
    });
  }

  if (["refunded", "revoked"].includes(data.purchase_state)) {
    return structuredAppleResult({ status: "revoked", error: "This purchase was refunded or revoked by Apple." });
  }

  // An ended period falls through: Apple may have a newer, unseen renewal.
  const ended = data.product_type === "subs" && data.expires_at && new Date(data.expires_at) <= new Date();
  if (data.purchase_state === "credits_granted" && !ended) {
    return structuredAppleResult({
      success: true,
      status: "already_processed",
      alreadyProcessed: true,
      duplicate: true,
      subscriptionActive: data.product_type === "subs" && Boolean(data.expires_at) && new Date(data.expires_at) > new Date(),
      expiryDate: data.expires_at ?? null,
    });
  }
  return null;
}

export async function verifyAndProcessApplePurchase(input: {
  userId: string;
  transactionId: string;
  source: "client_verify" | "notification" | "reconcile";
}) {
  const startedAt = Date.now();
  const admin = createClient(supabaseUrl, serviceRoleKey);
  const bundleId = Deno.env.get("APPLE_BUNDLE_ID");

  console.log("apple payment received", { source: input.source, userId: input.userId, transactionId: input.transactionId });

  const processed = input.source === "client_verify"
    ? await getProcessedApplePurchase(admin, input.transactionId, input.userId)
    : null;
  if (processed) return processed;

  let tx: AppleTransaction;
  try {
    tx = await withAppleRetry("transaction", input.transactionId, () => lookupAppleTransaction(input.transactionId));
  } catch (err) {
    console.error("apple verification unavailable", { transactionId: input.transactionId, error: err instanceof Error ? err.message : String(err) });
    // Never credit on unverified data — Apple protocol requires server-side
    // validation. The client keeps the transaction unfinished and retries.
    return structuredAppleResult({
      status: "verification_unavailable",
      error: "Purchase verification is temporarily unavailable. We'll retry automatically.",
      retryable: true,
    });
  }

  // StoreKit often re-delivers an older period of a subscription (sandbox renews
  // every few minutes). If that period has ended, ask Apple for the latest signed
  // period of the same subscription and grant that one instead of rejecting.
  if (tx.type === "Auto-Renewable Subscription" && tx.expiresDate && tx.expiresDate <= Date.now()) {
    try {
      const latest = await lookupAppleSubscription(tx.originalTransactionId ?? tx.transactionId);
      const lt = latest?.transaction;
      if (
        lt && (latest!.status === 1 || latest!.status === 4) && !lt.revocationDate &&
        lt.expiresDate && lt.expiresDate > Date.now() &&
        (lt.originalTransactionId ?? lt.transactionId) === (tx.originalTransactionId ?? tx.transactionId)
      ) {
        console.log("apple expired period replaced by latest", { from: tx.transactionId, to: lt.transactionId });
        tx = { ...lt, environment: lt.environment ?? latest!.environment };
      }
    } catch (err) {
      console.warn("apple latest-period lookup failed", { transactionId: tx.transactionId, error: err instanceof Error ? err.message : String(err) });
    }
  }

  if (!bundleId || tx.bundleId !== bundleId) {
    console.warn("apple bundle mismatch", { transactionId: input.transactionId, got: tx.bundleId });
    return structuredAppleResult({ status: "bundle_mismatch", error: "Invalid purchase for this app." });
  }
  if (tx.revocationDate) {
    return structuredAppleResult({ status: "revoked", error: "This purchase was refunded or revoked by Apple." });
  }
  // Family Sharing: only the purchaser may claim credits.
  if (tx.inAppOwnershipType && tx.inAppOwnershipType !== "PURCHASED") {
    return structuredAppleResult({ status: "not_purchaser", error: "Shared purchases cannot be redeemed for credits." });
  }
  // appAccountToken is the Apple equivalent of Play's obfuscatedAccountId: the app
  // sets it to the signed-in user's id at purchase time, and Apple signs it. It is
  // the authoritative owner. If a different account later submits the transaction
  // (e.g. user switched accounts before verification succeeded), credit the
  // account that actually paid instead of dropping the purchase.
  let ownerUserId = input.userId;
  let creditedOtherAccount = false;
  if (tx.appAccountToken && tx.appAccountToken.toLowerCase() !== input.userId.toLowerCase()) {
    const token = tx.appAccountToken.toLowerCase();
    const { data: owner } = /^[0-9a-f-]{36}$/.test(token)
      ? await admin.from("profiles").select("id").eq("id", token).maybeSingle()
      : { data: null };
    console.warn("apple appAccountToken mismatch", { transactionId: input.transactionId, ownerFound: Boolean(owner), userId: input.userId });
    if (!owner) {
      return structuredAppleResult({
        status: "transaction_owned_by_other_user",
        error: "This purchase is linked to a different account. Please sign in with that account to restore it.",
      });
    }
    ownerUserId = token;
    creditedOtherAccount = true;
  }

  const isSubscription = tx.type === "Auto-Renewable Subscription";
  const productType: "subs" | "inapp" = isSubscription ? "subs" : "inapp";
  const plan = isSubscription ? applePlanFor(tx.productId) : null;
  const canonicalTopUp = isSubscription ? null : canonicalAppleTopUp(tx.productId);

  if (isSubscription && !plan) {
    return structuredAppleResult({ status: "unknown_product", error: "Unknown subscription product." });
  }
  if (!isSubscription && !canonicalTopUp) {
    return structuredAppleResult({ status: "unknown_product", error: "Unknown credit pack." });
  }

  const quantity = Math.max(1, Math.min(100, Math.floor(Number(tx.quantity) || 1)));
  const credits = isSubscription ? plan!.monthly : APPLE_TOPUP_CREDITS[canonicalTopUp!] * quantity;
  const expiresAt = tx.expiresDate ? new Date(tx.expiresDate).toISOString() : null;
  const purchaseTime = tx.purchaseDate ? new Date(tx.purchaseDate).toISOString() : new Date().toISOString();

  if (isSubscription && expiresAt && new Date(expiresAt) <= new Date()) {
    return structuredAppleResult({ status: "expired", error: "This subscription period has already ended.", expiryDate: expiresAt });
  }

  const { data, error } = await admin.rpc("process_apple_payment", {
    _user_id: ownerUserId,
    _product_id: tx.productId,
    _product_type: productType,
    _transaction_id: tx.transactionId,
    _original_transaction_id: tx.originalTransactionId ?? tx.transactionId,
    _expires_at: expiresAt,
    _credits: credits,
    _plan: plan?.plan ?? null,
    _monthly_credits: plan?.monthly ?? null,
    _daily_credits: plan?.daily ?? null,
    _credit_bucket: isSubscription ? "monthly" : "topup",
    _credit_source: isSubscription ? "apple_purchase_or_renewal" : "apple_topup",
    _environment: tx.environment ?? null,
    _raw: { ...tx, source: input.source, quantity },
    _purchase_time: purchaseTime,
  });

  const granted = data as { error?: string; creditsAdded?: number; credits_added?: number } | null;
  if (granted?.error === "purchase_refunded") {
    return structuredAppleResult({ status: "revoked", error: "This purchase was refunded or revoked by Apple." });
  }
  if (error || granted?.error) {
    console.error("apple payment DB write failed", { transactionId: tx.transactionId, error: error?.message ?? granted?.error });
    return structuredAppleResult({ error: "Credit update failed. Please retry.", retryable: true });
  }

  console.log("apple payment success", {
    transactionId: tx.transactionId,
    productId: tx.productId,
    creditsAdded: granted?.creditsAdded ?? granted?.credits_added,
    environment: tx.environment,
    ms: Date.now() - startedAt,
  });

  if (creditedOtherAccount) {
    // Terminal for this device (lets StoreKit finish it); credits went to the payer.
    return structuredAppleResult({
      status: "transaction_owned_by_other_user",
      creditedToPurchasingAccount: true,
      error: "These credits were added to the account that was signed in when you bought them.",
    });
  }
  return data as Record<string, unknown>;
}

// ───────────────────────── auth helper ─────────────────────────

export async function resolveAppleRequestUser(authHeader: string | null): Promise<string> {
  if (!authHeader?.startsWith("Bearer ")) {
    throw jsonResponse({ error: "Unauthorized", success: false, credits_added: 0 }, 401);
  }
  const userClient = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: authHeader } } });
  const { data, error } = await userClient.auth.getUser();
  if (error || !data?.user?.id) throw jsonResponse({ error: "Invalid session", success: false, credits_added: 0 }, 401);
  const admin = createClient(supabaseUrl, serviceRoleKey);
  const { data: banned } = await admin.rpc("is_user_banned", { _user_id: data.user.id });
  if (banned === true) throw jsonResponse({ error: "Account suspended", code: "account_banned", success: false }, 403);
  return data.user.id;
}

export function appleAdmin() {
  return createClient(supabaseUrl, serviceRoleKey);
}
