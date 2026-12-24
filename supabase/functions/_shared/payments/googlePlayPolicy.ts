// Pure Google Play decisions: which product was bought, how many, and whether
// a failed lookup is worth retrying. No Deno or network imports, so Vitest can
// exercise them directly (src/test/payments/googlePlayPolicy.test.ts).
//
// Rule for this file: every value that decides what a user receives comes from
// Google's response. The client's claim is only a hint for finding it.

export type PlanSpec = { plan: string; monthly: number; daily: number };

// Daily top-ups were retired with the daily-rewards sunset; `daily` stays 0 so
// the shared RPC signature (_daily_credits) keeps working.
export const PRODUCT_TO_PLAN: Record<string, PlanSpec> = {
  algo_99: { plan: "starter_plus", monthly: 20, daily: 0 },
  algo_299: { plan: "trader", monthly: 100, daily: 0 },
  algo_499: { plan: "pro", monthly: 250, daily: 0 },
  algo_99_yearly: { plan: "starter_plus", monthly: 20, daily: 0 },
  algo_299_yearly: { plan: "trader", monthly: 100, daily: 0 },
  algo_499_yearly: { plan: "pro", monthly: 250, daily: 0 },
  base_yearly: { plan: "starter_plus", monthly: 20, daily: 0 },
  pro_yearly: { plan: "trader", monthly: 100, daily: 0 },
  elite_yearly: { plan: "pro", monthly: 250, daily: 0 },
};

/** Log-safe reference to a purchase token (never log the full credential). */
export function maskToken(t: unknown): string {
  const v = typeof t === "string" ? t : "";
  return v ? `${v.slice(0, 6)}…(${v.length})` : "none";
}

/** A failed Play Developer API (or Google auth) call, with its HTTP status. */
export class GooglePlayApiError extends Error {
  constructor(readonly operation: string, readonly status: number, body = "") {
    super(`Google ${operation} failed: ${status} ${body.slice(0, 500)}`);
    this.name = "GooglePlayApiError";
  }
}

/** Google answered, and the answer is that this token is not a usable purchase. */
export function isDefinitiveGoogleRejection(err: unknown): boolean {
  return err instanceof GooglePlayApiError && [400, 404, 410].includes(err.status) && err.operation !== "auth";
}

/** Google could not be asked (outage, quota, credentials, network): retry later. */
export function isTemporaryGoogleError(err: unknown): boolean {
  if (err instanceof GooglePlayApiError) return !isDefinitiveGoogleRejection(err);
  const message = err instanceof Error ? err.message : String(err ?? "");
  return /GOOGLE_PLAY_SERVICE_ACCOUNT_JSON|network|fetch failed|timed? ?out|connection|dns|temporarily unavailable/i.test(message);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- answer of the Google API, checked field by field
type Json = any;

export type VerifiedSubscription = {
  productId: string;
  plan: PlanSpec;
  lineItem: Json;
  expiresAt: string | null;
};

/**
 * The subscription Google says this token paid for. `claimedProductId` only
 * selects between line items Google itself returned; it can never introduce a
 * product, so a token for the cheapest plan cannot be redeemed as the dearest.
 */
export function resolveVerifiedSubscription(verified: Json, claimedProductId?: string | null): VerifiedSubscription | null {
  const items: Json[] = (Array.isArray(verified?.lineItems) ? verified.lineItems : [])
    .filter((item: Json) => typeof item?.productId === "string" && PRODUCT_TO_PLAN[item.productId]);
  if (items.length === 0) return null;
  const expiry = (item: Json) => Date.parse(item?.expiryTime ?? "") || 0;
  const lineItem = items.find((item) => item.productId === claimedProductId)
    ?? [...items].sort((a, b) => expiry(b) - expiry(a))[0];
  return {
    productId: lineItem.productId,
    plan: PRODUCT_TO_PLAN[lineItem.productId],
    lineItem,
    expiresAt: lineItem.expiryTime ?? null,
  };
}

/** Units bought. Google omits `quantity` when it is 1, so absence means one. */
export function verifiedQuantity(verified: Json): number {
  const quantity = Number(verified?.quantity ?? 1);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100) throw new Error("Invalid purchase quantity");
  return quantity;
}

export type SubscriptionStanding = "entitled" | "ended" | "waiting";

/**
 * entitled: grant or keep the plan. ended: the store will not revive this
 * period, stop retrying. waiting: payment pending, held or paused.
 */
export function subscriptionStanding(state: string, expiresAt: string | null, now = Date.now()): SubscriptionStanding {
  const lapsed = expiresAt !== null && Date.parse(expiresAt) <= now;
  if (["SUBSCRIPTION_STATE_ACTIVE", "SUBSCRIPTION_STATE_IN_GRACE_PERIOD", "SUBSCRIPTION_STATE_CANCELED"].includes(state)) {
    return lapsed ? "ended" : "entitled";
  }
  if (["SUBSCRIPTION_STATE_EXPIRED", "SUBSCRIPTION_STATE_PENDING_PURCHASE_CANCELED"].includes(state)) return "ended";
  return "waiting";
}

export type ProductStanding = "purchased" | "cancelled" | "pending";

/** products.get purchaseState: 0 purchased, 1 cancelled, 2 pending. */
export function productStanding(verified: Json): ProductStanding {
  const raw = verified?.purchaseState;
  if (raw === 0 || raw === "0" || raw === "PURCHASED") return "purchased";
  if (raw === 2 || raw === "2" || raw === "PENDING") return "pending";
  return "cancelled";
}

/** The app account attached to the purchase, or null for legacy purchases. */
export function playAccountId(productType: "subs" | "inapp", verified: Json): string | null {
  const raw = productType === "subs"
    ? verified?.externalAccountIdentifiers?.obfuscatedExternalAccountId
    : verified?.obfuscatedExternalAccountId;
  // Legacy in-app purchases encoded quantity here ("qty_…"), never a user id.
  return typeof raw === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(raw)
    ? raw.toLowerCase()
    : null;
}
