// Pure App Store decisions, free of Deno and network imports so Vitest can
// exercise them (src/test/payments/applePolicy.test.ts).

export type AppleState = "active" | "expired" | "billing_retry" | "grace" | "revoked";

/** Apple subscription status codes → our internal entitlement states. */
export function mapAppleStatus(status: number): AppleState {
  switch (status) {
    case 1: return "active";
    case 2: return "expired";
    case 3: return "billing_retry";
    case 4: return "grace";
    case 5: return "revoked";
    default: return "expired";
  }
}

/**
 * credit: grant the transaction. refund_pack: take a credit pack back.
 * refund_subscription / unrefund_subscription: a period was refunded, or the
 * refund was reversed. sync: re-read the subscription from Apple.
 */
export type AppleAction = "credit" | "refund_pack" | "refund_subscription" | "unrefund_subscription" | "sync" | "ignore";

export function appleNotificationAction(type: string, subtype: string | undefined, transactionType: string | undefined): AppleAction {
  const isSubscription = transactionType === "Auto-Renewable Subscription";
  switch (type) {
    case "SUBSCRIBED":
    case "DID_RENEW":
    case "OFFER_REDEEMED":
    case "ONE_TIME_CHARGE":
      return "credit";
    // An upgrade starts a new paid period at once; a downgrade waits for renewal.
    case "DID_CHANGE_RENEWAL_PREF":
      return subtype === "UPGRADE" ? "credit" : "ignore";
    case "REFUND":
    case "REVOKE":
      return isSubscription ? "refund_subscription" : "refund_pack";
    case "REFUND_REVERSED":
      return isSubscription ? "unrefund_subscription" : "ignore";
    case "EXPIRED":
    case "GRACE_PERIOD_EXPIRED":
    case "DID_CHANGE_RENEWAL_STATUS":
    case "DID_FAIL_TO_RENEW":
    case "RENEWAL_EXTENDED":
      return isSubscription ? "sync" : "ignore";
    default:
      return "ignore";
  }
}

export type AppleLiveSubscription = {
  status: number;
  transaction: { expiresDate?: number; revocationDate?: number } | null;
  gracePeriodExpiresDate?: number | null;
};

/** What a subscription is worth right now, from Apple's own current answer. */
export function appleStanding(live: AppleLiveSubscription): { state: AppleState; expiresAt: string | null } {
  const iso = (ms?: number | null) => (ms ? new Date(ms).toISOString() : null);
  const tx = live.transaction;
  if (tx?.revocationDate) return { state: "revoked", expiresAt: iso(tx.revocationDate) };
  const state = mapAppleStatus(live.status);
  // The paid period is already over during a grace period; access runs until
  // the grace end Apple states in the renewal info.
  return { state, expiresAt: iso(state === "grace" ? live.gracePeriodExpiresDate ?? tx?.expiresDate : tx?.expiresDate) };
}

type StatusResponse = { data?: { lastTransactions?: { originalTransactionId?: string; status?: number }[] }[] };

/** The entry for this exact subscription; Apple lists every group the customer has. */
export function findAppleSubscription<T extends StatusResponse>(response: T | null | undefined, originalTransactionId: string) {
  const items = (response?.data ?? []).flatMap((group) => group.lastTransactions ?? []);
  return items.find((item) => item.originalTransactionId === originalTransactionId) ?? (items.length === 1 ? items[0] : null);
}
