import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { corsHeaders, fetchPlayPurchaseSnapshot, getGoogleAccessToken, jsonResponse, maskToken, resolvePlayAccountId, verifyAndProcessGooglePlayPurchase } from "../_shared/google-play-payments.ts";
import { verifyGoogleOidcToken } from "../_shared/auth/googleOidc.ts";
import { voidGooglePlayPurchase } from "../_shared/payments/googlePlayRefunds.ts";
import { reconcileGooglePlaySubscription } from "../_shared/payments/reconcileGooglePlay.ts";
import { insertEvent } from "../_shared/payments/eventInbox.ts";
import { notifyPaymentEvent, type PaymentEvent } from "../_shared/notify-payment.ts";
import { isDefinitiveGoogleRejection } from "../_shared/payments/googlePlayPolicy.ts";

const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const PACKAGE_NAME = "com.algo.insight";

// Google RTDN subscriptionNotificationType values
// https://developer.android.com/google/play/billing/rtdn-reference#sub
const SUB_NOTIFICATION_TYPES: Record<number, string> = {
  1: "RECOVERED",
  2: "RENEWED",
  3: "CANCELED",
  4: "PURCHASED",
  5: "ON_HOLD",
  6: "IN_GRACE_PERIOD",
  7: "RESTARTED",
  8: "PRICE_CHANGE_CONFIRMED",
  9: "DEFERRED",
  10: "PAUSED",
  11: "PAUSE_SCHEDULE_CHANGED",
  12: "REVOKED",
  13: "EXPIRED",
};

// Types where RTDN is the sole trigger — we still verify with Google before
// mutating state. This set includes every event that changes entitlement
// meaningfully; RTDN is a nudge, not the source of truth.
const RECONCILE_TYPES = new Set([1, 2, 3, 4, 5, 6, 7, 10, 13]);

// REVOKED (12) means refund/chargeback: end this purchase's plan now, do not
// wait on Google's expiryTime — the money is gone.
const REVOKE_TYPES = new Set([12]);

function decodePubSubBody(body: any) {
  const encoded = body?.message?.data;
  if (!encoded || typeof encoded !== "string") return body;
  try {
    return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0))));
  } catch {
    return body;
  }
}

/**
 * Two accepted proofs:
 *  1. Pub/Sub's Google-signed OIDC token, matched to this push subscription's
 *     audience and service account (GOOGLE_PLAY_PUBSUB_AUDIENCE and
 *     GOOGLE_PLAY_PUBSUB_SERVICE_ACCOUNT). This is what Google Play uses.
 *  2. The shared secret header, for a relay that can set custom headers.
 */
async function webhookAllowed(req: Request): Promise<boolean> {
  const secret = Deno.env.get("GOOGLE_PLAY_WEBHOOK_TOKEN") ?? "";
  const presented = req.headers.get("x-google-play-webhook-token") ?? "";
  if (secret && presented.length === secret.length) {
    let diff = 0;
    for (let i = 0; i < secret.length; i++) diff |= secret.charCodeAt(i) ^ presented.charCodeAt(i);
    if (diff === 0) return true;
  }

  const audience = Deno.env.get("GOOGLE_PLAY_PUBSUB_AUDIENCE") ?? "";
  const email = Deno.env.get("GOOGLE_PLAY_PUBSUB_SERVICE_ACCOUNT") ?? "";
  const bearer = (req.headers.get("Authorization") ?? "").match(/^Bearer\s+(.+)$/i)?.[1];
  if (audience && email) return bearer ? await verifyGoogleOidcToken(bearer, { audience, email }) : false;
  if (!secret) console.error("payment webhook rejected: no webhook authentication is configured");
  return false;
}

function rtdnEventToPaymentEvent(notificationType: number): PaymentEvent | null {
  switch (notificationType) {
    case 1: return "premium_restored";           // RECOVERED
    case 2: return "subscription_renewed";       // RENEWED
    case 3: return "subscription_cancelled";     // CANCELED (still entitled until expiry)
    case 4: return "subscription_activated";     // PURCHASED
    case 5: return "subscription_on_hold";       // ON_HOLD
    case 6: return "subscription_on_hold";       // IN_GRACE_PERIOD → notify as at-risk
    case 7: return "subscription_activated";     // RESTARTED
    case 10: return "subscription_on_hold";      // PAUSED
    case 13: return null;                         // EXPIRED — reconciler decides
    default: return null;
  }
}

async function handleSubscriptionLifecycle(
  admin: ReturnType<typeof createClient>,
  args: { userId: string; purchaseToken: string; productId: string; notificationType: number; orderId: string | null },
) {
  const label = SUB_NOTIFICATION_TYPES[args.notificationType] ?? `UNKNOWN_${args.notificationType}`;
  console.log("RTDN subscription lifecycle event", {
    type: args.notificationType, label,
    tokenRef: maskToken(args.purchaseToken), productId: args.productId, userId: args.userId,
  });

  // REVOKED — refund/chargeback.
  if (REVOKE_TYPES.has(args.notificationType)) {
    const voided = await voidGooglePlayPurchase(admin, args.purchaseToken);
    if (!voided.ok) return { handled: false, label, retryable: true, error: voided.error };
    if (voided.status === "voided") {
      await notifyPaymentEvent({
        userId: args.userId,
        event: "subscription_expired",
        planLabel: args.productId,
        purchaseToken: args.purchaseToken,
        orderId: args.orderId,
        provider: "google_play",
      });
    }
    return { handled: true, label, terminated: true };
  }

  // Every other lifecycle event: verify with Google, then apply.
  // RTDN is only a trigger — the reconciler decides based on authoritative
  // subscriptionState + expiryTime. This is the ONLY path allowed to alter
  // grace / on_hold / cancelled / expired for a Play subscription.
  if (RECONCILE_TYPES.has(args.notificationType)) {
    let reconcile;
    try {
      reconcile = await reconcileGooglePlaySubscription(admin, {
        userId: args.userId,
        purchaseToken: args.purchaseToken,
        productId: args.productId,
        orderId: args.orderId,
        source: "rtdn_webhook",
      });
    } catch (err) {
      const definitive = isDefinitiveGoogleRejection(err);
      console.warn("RTDN reconcile threw", {
        tokenRef: maskToken(args.purchaseToken), definitive, err: err instanceof Error ? err.message : String(err),
      });
      // Transient: 503 makes Pub/Sub redeliver, and the hourly cron backs it up.
      return { handled: false, label, retryable: !definitive, error: "reconcile_failed" };
    }
    if (!reconcile.ok) {
      console.warn("RTDN reconcile not applied", { tokenRef: maskToken(args.purchaseToken), error: reconcile.error });
      const permanent = /^unknown_product|owned_by_other_user/.test(reconcile.error ?? "");
      return { handled: permanent, label, retryable: !permanent, error: reconcile.error };
    }

    // Only notify on meaningful transitions. Duplicate deliveries and
    // grace-period extensions of the same cycle do not renotify.
    const paymentEvt = rtdnEventToPaymentEvent(args.notificationType);
    const grantedCredits = Boolean(reconcile.granted_credits);
    const cycleChanged = Boolean(reconcile.cycle_changed);
    const shouldNotify =
      paymentEvt &&
      (
        // New paid cycle → renewal/activation notice
        grantedCredits || cycleChanged ||
        // Lifecycle state changes are always worth informing about
        [3, 5, 6, 10].includes(args.notificationType)
      );

    if (shouldNotify && paymentEvt) {
      await notifyPaymentEvent({
        userId: args.userId,
        event: paymentEvt,
        planLabel: args.productId,
        creditsAdded: reconcile.credits_added ?? null,
        purchaseToken: args.purchaseToken,
        orderId: args.orderId,
        provider: "google_play",
      });
    }

    // EXPIRED and reconciler kept premium (grace/hold/cancel with future
    // expiry): swallow the expiry notification — user is still Premium.
    if (args.notificationType === 13 && !reconcile.kept_premium) {
      await notifyPaymentEvent({
        userId: args.userId,
        event: "subscription_expired",
        planLabel: args.productId,
        purchaseToken: args.purchaseToken,
        orderId: args.orderId,
        provider: "google_play",
      });
    }

    return { handled: true, label, reconcile };
  }

  // 8 (price change), 9 (deferred), 11 (pause schedule): no entitlement
  // impact — just log.
  return { handled: true, label, noOp: true };
}


Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return jsonResponse({ success: false, credits_added: 0, error: "Method not allowed" }, 405);

  try {
    if (!(await webhookAllowed(req))) {
      console.warn("payment webhook rejected: authentication failed");
      return jsonResponse({ success: false, credits_added: 0, error: "Invalid webhook signature" }, 401);
    }

    const rawBody = await req.json().catch(() => null);
    const payload = decodePubSubBody(rawBody);

    if (payload?.packageName && payload.packageName !== PACKAGE_NAME) {
      console.warn("payment webhook ignored: other package", { packageName: payload.packageName });
      return jsonResponse({ success: true, ignored: true });
    }

    // Test publish ping from Google Pub/Sub
    if (payload?.testNotification) {
      console.log("RTDN test notification received");
      return jsonResponse({ success: true, test: true });
    }

    // Voided purchase notification — refund, chargeback or revocation of any
    // purchase, one-time or subscription.
    if (payload?.voidedPurchaseNotification) {
      const purchaseToken = payload.voidedPurchaseNotification?.purchaseToken;
      if (typeof purchaseToken !== "string" || !purchaseToken) {
        return jsonResponse({ success: true, ignored: true });
      }
      const voided = await voidGooglePlayPurchase(createClient(supabaseUrl, serviceRoleKey), purchaseToken);
      console.log("RTDN voided purchase", { tokenRef: maskToken(purchaseToken), status: voided.status, error: voided.error });
      return jsonResponse({ success: voided.ok, voided: true, status: voided.status }, voided.ok ? 200 : 503);
    }

    const subNotif = payload?.subscriptionNotification;
    const otpNotif = payload?.oneTimeProductNotification;
    const notification = subNotif ?? otpNotif;
    const productType = subNotif ? "subs" : otpNotif ? "inapp" : null;
    const purchaseToken = notification?.purchaseToken;
    const notificationType = Number(notification?.notificationType ?? 0);

    if (!productType || typeof purchaseToken !== "string" || !purchaseToken) {
      // A notification kind this handler does not use. Acknowledge it, or
      // Pub/Sub would redeliver it for days.
      console.log("RTDN ignored", { keys: Object.keys(payload ?? {}) });
      return jsonResponse({ success: true, ignored: true });
    }

    const admin = createClient(supabaseUrl, serviceRoleKey);
    const { data: existing, error: lookupError } = await admin
      .from("google_play_purchases")
      .select("user_id, order_id, product_id")
      .eq("purchase_token", purchaseToken)
      .maybeSingle();
    if (lookupError) return jsonResponse({ success: false, credits_added: 0, error: "lookup_failed", retryable: true }, 503);

    let userId = existing?.user_id as string | undefined;
    // Subscription notifications carry no product id: use our record, else
    // Google's line item below.
    let productId: string | undefined = notification?.subscriptionId ?? notification?.sku ?? existing?.product_id;
    console.log("RTDN received", { productType, productId, notificationType, tokenRef: maskToken(purchaseToken) });

    // ---- Orphan recovery -------------------------------------------------
    // A purchase can exist on Google Play with NO local mapping when the
    // client-side verify call never reached us (app killed, offline, crash).
    // Previously the notification was dropped and the money was silently
    // unattributed. Now: ask Google who bought it (obfuscatedAccountId that
    // the app attaches to every billing flow), self-heal the mapping, and if
    // that is impossible, park the event durably instead of losing it.
    let playSnapshot: Record<string, unknown> | null = null;
    if (!userId) {
      try {
        const accessToken = await getGoogleAccessToken();
        const lookup = { productType, productId: productId ?? "", purchaseToken } as const;
        playSnapshot = await fetchPlayPurchaseSnapshot(accessToken, lookup);
        productId = productId ?? (playSnapshot as any)?.lineItems?.[0]?.productId;
        const resolved = await resolvePlayAccountId(accessToken, lookup, playSnapshot);
        if (resolved) {
          const { data: profile } = await admin
            .from("profiles").select("id").eq("id", resolved).maybeSingle();
          if (profile?.id) {
            userId = profile.id as string;
            console.log("RTDN orphan self-healed via obfuscatedAccountId", { tokenRef: maskToken(purchaseToken), productId, userId });
          }
        }
      } catch (err) {
        console.warn("RTDN orphan account lookup failed", {
          tokenRef: maskToken(purchaseToken), err: err instanceof Error ? err.message : String(err),
        });
        // Google could not be asked: let Pub/Sub deliver this again.
        if (!isDefinitiveGoogleRejection(err)) {
          return jsonResponse({ success: false, credits_added: 0, error: "lookup_failed", retryable: true }, 503);
        }
      }
    }

    if (!userId) {
      console.error("RTDN ORPHAN: no user mapping and no account identifier", {
        productId, tokenRef: maskToken(purchaseToken), notificationType,
      });
      const snap = (playSnapshot ?? {}) as any;
      const lineItem = Array.isArray(snap.lineItems) ? snap.lineItems[0] : undefined;
      // 1) Durably record the orphan so it is recoverable by support / restore.
      try {
        await insertEvent(admin, {
          provider: "google_play",
          providerEventId: `orphan:${purchaseToken}:${notificationType}`,
          eventType: `rtdn_${notificationType}`,
          providerSubscriptionId: productId,
          payload: { productType, productId, purchaseToken, notificationType, reason: "unmapped_purchase" },
        });
      } catch (err) {
        console.warn("orphan inbox insert failed", err instanceof Error ? err.message : String(err));
      }
      // 2) Book the money as UNATTRIBUTED revenue so the admin panel shows it
      //    instead of silently under-reporting real Play income.
      try {
        await admin.rpc("record_orphan_play_purchase", {
          _purchase_token: purchaseToken,
          _product_id: productId ?? "unknown",
          _product_type: productType,
          _order_id: snap.latestOrderId ?? snap.orderId ?? null,
          _notification_type: notificationType,
          _region_code: snap.regionCode ?? null,
          _purchase_time: snap.startTime ?? (snap.purchaseTimeMillis ? new Date(Number(snap.purchaseTimeMillis)).toISOString() : null),
          _expiry_time: lineItem?.expiryTime ?? null,
          _play_state: snap.subscriptionState ?? null,
          _raw: snap,
        });
      } catch (err) {
        console.warn("orphan revenue record failed", err instanceof Error ? err.message : String(err));
      }
      // Acknowledged: the orphan is stored above and claimed when the app verifies it.
      return jsonResponse({ success: false, credits_added: 0, error: "Awaiting app verification to map user" }, 202);
    }


    if (!productId) return jsonResponse({ success: true, ignored: true, reason: "no_product" });

    if (productType === "subs") {
      const result = await handleSubscriptionLifecycle(admin, {
        userId,
        purchaseToken,
        productId,
        notificationType,
        orderId: existing?.order_id ?? null,
      });
      // Ask Pub/Sub to redeliver on transient reconcile failures so we don't
      // silently drop lifecycle events; the hourly cron is the backstop.
      if ((result as any)?.retryable) {
        return jsonResponse({ success: false, ...result }, 503);
      }
      return jsonResponse({ success: true, ...result });
    }


    // One-time product: 1 = purchased, 2 = pending purchase cancelled. Google's
    // record decides either way; a cancelled purchase is simply not granted.
    try {
      const result = await verifyAndProcessGooglePlayPurchase({
        userId,
        productId,
        purchaseToken,
        orderId: existing?.order_id ?? null,
        productType,
        source: "webhook",
      });
      const retry = !result.success && result.retryable === true;
      return jsonResponse({ success: Boolean(result.success), status: result.status ?? null }, retry ? 503 : 200);
    } catch (err) {
      if (!isDefinitiveGoogleRejection(err)) throw err;
      return jsonResponse({ success: false, status: "verification_rejected" });
    }
  } catch (err) {
    console.error("payment webhook error", err);
    return jsonResponse({ success: false, credits_added: 0, error: "Webhook processing failed", retryable: true }, 500);
  }
});
