import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { corsHeaders, fetchPlayPurchaseSnapshot, getGoogleAccessToken, jsonResponse, resolvePlayAccountId, verifyAndProcessGooglePlayPurchase } from "../_shared/google-play-payments.ts";
import { reconcileGooglePlaySubscription } from "../_shared/payments/reconcileGooglePlay.ts";
import { insertEvent } from "../_shared/payments/eventInbox.ts";
import { notifyPaymentEvent, type PaymentEvent } from "../_shared/notify-payment.ts";

const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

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

// REVOKED (12) means refund/chargeback: immediate hard revocation, do not
// wait on Google's expiryTime — the money is gone. Handle inline.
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

function webhookAllowed(req: Request) {
  const expected = Deno.env.get("GOOGLE_PLAY_WEBHOOK_TOKEN");
  if (!expected) {
    console.error("payment webhook rejected: GOOGLE_PLAY_WEBHOOK_TOKEN not configured");
    return false;
  }
  return req.headers.get("x-google-play-webhook-token") === expected;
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
  args: { userId: string; purchaseToken: string; productId: string; notificationType: number; quantity: number; orderId: string | null },
) {
  const label = SUB_NOTIFICATION_TYPES[args.notificationType] ?? `UNKNOWN_${args.notificationType}`;
  console.log("RTDN subscription lifecycle event", {
    type: args.notificationType, label,
    purchaseToken: args.purchaseToken, productId: args.productId, userId: args.userId,
  });

  // REVOKED — refund/chargeback. Immediate hard revocation.
  if (REVOKE_TYPES.has(args.notificationType)) {
    const now = new Date().toISOString();
    await Promise.all([
      admin.from("user_entitlements").update({
        status: "revoked",
        current_period_end: now,
        updated_at: now,
      }).eq("user_id", args.userId),
      admin.from("user_subscriptions").update({
        plan: "starter",
        monthly_credits: 0,
        monthly_credits_used: 0,
        billing_cycle_end: now,
        updated_at: now,
      }).eq("user_id", args.userId),
      admin.from("purchases").update({ status: "revoked", updated_at: now }).eq("purchase_token", args.purchaseToken),
      admin.from("google_play_purchases").update({ purchase_state: "revoked", updated_at: now }).eq("purchase_token", args.purchaseToken),
    ]);
    await notifyPaymentEvent({
      userId: args.userId,
      event: "payment_failed",
      planLabel: args.productId,
      purchaseToken: args.purchaseToken,
      orderId: args.orderId,
      provider: "google_play",
    });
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
        quantity: args.quantity,
        source: "rtdn_webhook",
      });
    } catch (err) {
      console.warn("RTDN reconcile threw — will retry via cron", {
        purchaseToken: args.purchaseToken, err: err instanceof Error ? err.message : String(err),
      });
      // Return 202 so Pub/Sub can redeliver; hourly cron will also catch it.
      return { handled: false, label, retryable: true, error: err instanceof Error ? err.message : String(err) };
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
    if (!webhookAllowed(req)) {
      console.warn("payment webhook rejected: invalid signature token");
      return jsonResponse({ success: false, credits_added: 0, error: "Invalid webhook signature" }, 401);
    }

    const rawBody = await req.json().catch(() => null);
    const payload = decodePubSubBody(rawBody);

    // Test publish ping from Google Pub/Sub
    if (payload?.testNotification) {
      console.log("RTDN test notification received");
      return jsonResponse({ success: true, test: true });
    }

    // Voided purchase notification — refund of a one-time product
    if (payload?.voidedPurchaseNotification) {
      const voided = payload.voidedPurchaseNotification;
      const purchaseToken = voided?.purchaseToken;
      const orderId = voided?.orderId ?? null;
      const productType = voided?.productType === 2 ? "subs" : "inapp";
      console.log("RTDN voided purchase", { purchaseToken, orderId, productType });
      if (purchaseToken) {
        const admin = createClient(supabaseUrl, serviceRoleKey);
        const now = new Date().toISOString();
        await Promise.all([
          admin.from("purchases").update({ status: "voided", updated_at: now }).eq("purchase_token", purchaseToken),
          admin.from("google_play_purchases").update({ purchase_state: "voided", updated_at: now }).eq("purchase_token", purchaseToken),
        ]);
      }
      return jsonResponse({ success: true, voided: true });
    }

    const subNotif = payload?.subscriptionNotification;
    const otpNotif = payload?.oneTimeProductNotification;
    const notification = subNotif ?? otpNotif;
    const productType = subNotif ? "subs" : otpNotif ? "inapp" : null;
    const purchaseToken = notification?.purchaseToken;
    const productId = notification?.subscriptionId ?? notification?.sku ?? notification?.productId;
    const notificationType = Number(notification?.notificationType ?? 0);

    console.log("RTDN received", { productType, productId, notificationType, hasPurchaseToken: Boolean(purchaseToken) });

    if (!productType || typeof productId !== "string" || typeof purchaseToken !== "string") {
      return jsonResponse({ success: false, credits_added: 0, error: "Unsupported webhook payload" }, 400);
    }

    const admin = createClient(supabaseUrl, serviceRoleKey);
    const { data: existing } = await admin
      .from("google_play_purchases")
      .select("user_id, order_id, quantity")
      .eq("purchase_token", purchaseToken)
      .maybeSingle();

    let userId = existing?.user_id as string | undefined;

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
        playSnapshot = await fetchPlayPurchaseSnapshot(accessToken, { productType, productId, purchaseToken });
        const resolved = await resolvePlayAccountId(accessToken, { productType, productId, purchaseToken }, playSnapshot);
        if (resolved) {
          const { data: profile } = await admin
            .from("profiles").select("id").eq("id", resolved).maybeSingle();
          if (profile?.id) {
            userId = profile.id as string;
            console.log("RTDN orphan self-healed via obfuscatedAccountId", { purchaseToken, productId, userId });
          }
        }
      } catch (err) {
        console.warn("RTDN orphan account lookup failed", {
          purchaseToken, err: err instanceof Error ? err.message : String(err),
        });
      }
    }

    if (!userId) {
      console.error("RTDN ORPHAN: no user mapping and no account identifier", {
        productId, purchaseToken, notificationType,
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
          _product_id: productId,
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
      return jsonResponse({ success: false, credits_added: 0, error: "Awaiting app verification to map user", retryable: true }, 202);
    }


    if (productType === "subs") {
      const result = await handleSubscriptionLifecycle(admin, {
        userId,
        purchaseToken,
        productId,
        notificationType,
        quantity: existing?.quantity ?? 1,
        orderId: existing?.order_id ?? null,
      });
      // Ask Pub/Sub to redeliver on transient reconcile failures so we don't
      // silently drop lifecycle events; the hourly cron is the backstop.
      if ((result as any)?.retryable) {
        return jsonResponse({ success: false, ...result }, 503);
      }
      return jsonResponse({ success: true, ...result });
    }


    // One-time product notification — only type 1 (PURCHASED) is sent
    const result = await verifyAndProcessGooglePlayPurchase({
      userId,
      productId,
      quantity: existing?.quantity ?? 1,
      purchaseToken,
      orderId: existing?.order_id ?? null,
      productType,
      source: "webhook",
    });
    return jsonResponse(result, result.success ? 200 : 202);
  } catch (err) {
    console.error("payment webhook error", err);
    return jsonResponse({ success: false, credits_added: 0, error: err instanceof Error ? err.message : "Webhook processing failed", retryable: true }, 500);
  }
});
