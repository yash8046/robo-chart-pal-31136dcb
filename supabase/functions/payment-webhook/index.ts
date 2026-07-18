import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { corsHeaders, jsonResponse, verifyAndProcessGooglePlayPurchase } from "../_shared/google-play-payments.ts";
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

// Types that should re-run verification and grant credits
const REVERIFY_TYPES = new Set([1, 2, 4, 7]);
// Types that should terminate the entitlement immediately
const TERMINATE_TYPES = new Set([12, 13]);
// Types that should mark entitlement as cancelled-but-still-active until expiry
const SOFT_CANCEL_TYPES = new Set([3]);
// Types that should mark entitlement as on-hold/grace
const HOLD_TYPES = new Set([5, 6, 10]);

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
  // Fail closed: without a configured secret the webhook is rejected. Prevents
  // an anonymous caller from injecting fake RTDN payloads during a misconfig.
  if (!expected) {
    console.error("payment webhook rejected: GOOGLE_PLAY_WEBHOOK_TOKEN not configured");
    return false;
  }
  return req.headers.get("x-google-play-webhook-token") === expected;
}

async function handleSubscriptionLifecycle(
  admin: ReturnType<typeof createClient>,
  args: { userId: string; purchaseToken: string; productId: string; notificationType: number; quantity: number; orderId: string | null },
) {
  const label = SUB_NOTIFICATION_TYPES[args.notificationType] ?? `UNKNOWN_${args.notificationType}`;
  console.log("RTDN subscription lifecycle event", { type: args.notificationType, label, purchaseToken: args.purchaseToken, productId: args.productId, userId: args.userId });

  if (REVERIFY_TYPES.has(args.notificationType)) {
    const result = await verifyAndProcessGooglePlayPurchase({
      userId: args.userId,
      productId: args.productId,
      quantity: args.quantity ?? 1,
      purchaseToken: args.purchaseToken,
      orderId: args.orderId,
      productType: "subs",
      source: "webhook",
    });
    // P0: notify on successful subscription lifecycle events.
    if (result?.success) {
      const evt: PaymentEvent =
        args.notificationType === 1 ? "premium_restored" :   // RECOVERED
        args.notificationType === 2 ? "subscription_renewed" : // RENEWED
        args.notificationType === 4 ? "subscription_activated" : // PURCHASED
        "subscription_activated"; // RESTARTED (7)
      await notifyPaymentEvent({
        userId: args.userId,
        event: evt,
        planLabel: args.productId,
        creditsAdded: (result as any)?.credits_added ?? null,
        purchaseToken: args.purchaseToken,
        orderId: args.orderId,
        provider: "google_play",
      });
    }
    return { handled: true, label, result };
  }

  if (TERMINATE_TYPES.has(args.notificationType)) {
    // Revoke entitlement & subscription immediately (refund / fraud / chargeback / expiry).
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
    // P0: 12=REVOKED (refund/chargeback treated as payment_failed to convey urgency), 13=EXPIRED.
    await notifyPaymentEvent({
      userId: args.userId,
      event: args.notificationType === 12 ? "payment_failed" : "subscription_expired",
      planLabel: args.productId,
      purchaseToken: args.purchaseToken,
      orderId: args.orderId,
      provider: "google_play",
    });
    return { handled: true, label, terminated: true };
  }

  if (SOFT_CANCEL_TYPES.has(args.notificationType)) {
    // User cancelled but plan stays active until expiry. Just flag status.
    const now = new Date().toISOString();
    await admin.from("user_entitlements").update({
      status: "cancelled",
      updated_at: now,
    }).eq("user_id", args.userId);
    await notifyPaymentEvent({
      userId: args.userId,
      event: "subscription_cancelled",
      planLabel: args.productId,
      purchaseToken: args.purchaseToken,
      orderId: args.orderId,
      provider: "google_play",
    });
    return { handled: true, label, softCancelled: true };
  }

  if (HOLD_TYPES.has(args.notificationType)) {
    const now = new Date().toISOString();
    const status = args.notificationType === 6 ? "grace" : args.notificationType === 10 ? "paused" : "on_hold";
    await admin.from("user_entitlements").update({ status, updated_at: now }).eq("user_id", args.userId);
    await notifyPaymentEvent({
      userId: args.userId,
      event: "subscription_on_hold",
      planLabel: args.productId,
      purchaseToken: args.purchaseToken,
      orderId: args.orderId,
      provider: "google_play",
    });
    return { handled: true, label, status };
  }

  // 8 (price change), 9 (deferred), 11 (pause schedule), unknown: just log.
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

    const userId = existing?.user_id as string | undefined;
    if (!userId) {
      console.warn("RTDN pending: no user mapping for purchase token", { productId, purchaseToken, notificationType });
      // Park the notification for the next client-side verification to pick it up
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
