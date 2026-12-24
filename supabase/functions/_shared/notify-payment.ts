// Shared helper: emit a payment-lifecycle notification (in-app + push).
// Invoked from razorpay-verify-payment, razorpay-webhook, and payment-webhook
// so every successful subscription / renewal / expiry produces exactly one
// notification per event. Idempotent via dedupe_key on (purchase_token, event).
//
// Uses category='announcement' because that is the only pre-existing enum
// value covering subscription lifecycle in the notifications table constraint.
// Per-event granularity comes from data.event / data.dedupe_key.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

export type PaymentEvent =
  | "subscription_activated"
  | "subscription_renewed"
  | "subscription_cancelled"
  | "subscription_on_hold"
  | "subscription_expired"
  | "payment_failed"
  | "premium_restored"
  | "topup_credited";

interface NotifyArgs {
  userId: string;
  event: PaymentEvent;
  planLabel?: string | null;
  creditsAdded?: number | null;
  purchaseToken?: string | null;
  orderId?: string | null;
  provider?: "razorpay" | "google_play";
}

function copyFor(event: PaymentEvent, plan?: string | null, credits?: number | null) {
  const planTag = plan ? ` (${plan})` : "";
  switch (event) {
    case "subscription_activated":
      return {
        title: "🎉 Premium activated",
        body: `Your Algo Insight subscription${planTag} is live${credits ? ` — ${credits} credits added.` : "."}`,
      };
    case "subscription_renewed":
      return {
        title: "✅ Subscription renewed",
        body: `Your plan${planTag} was renewed successfully${credits ? ` — ${credits} credits added.` : "."}`,
      };
    case "subscription_cancelled":
      return {
        title: "Subscription cancelled",
        body: `Your plan${planTag} will remain active until the end of the current billing cycle.`,
      };
    case "subscription_on_hold":
      return {
        title: "Payment issue on your subscription",
        body: `We couldn't process the latest payment for your plan${planTag}. Update your payment method to keep premium features.`,
      };
    case "subscription_expired":
      return {
        title: "Subscription expired",
        body: `Your plan${planTag} has ended. Reactivate anytime to restore premium features.`,
      };
    case "payment_failed":
      return {
        title: "Payment failed",
        body: `Your last payment${planTag} could not be processed. Please try again.`,
      };
    case "premium_restored":
      return {
        title: "Premium restored",
        body: `We recovered your subscription${planTag}. Welcome back!`,
      };
    case "topup_credited":
      return {
        title: "💳 Credits added",
        body: `${credits ?? 0} credits were added to your account.`,
      };
  }
}

/** Stable, non-reversible reference: a purchase token is a credential. */
async function reference(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest).slice(0, 12)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Fire-and-log a payment notification. Never throws — payment flows must
 * succeed even if push delivery fails.
 */
export async function notifyPaymentEvent(args: NotifyArgs): Promise<void> {
  const { userId, event } = args;
  if (!userId || !event) return;

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const admin = createClient(supabaseUrl, serviceRoleKey);

    const { title, body } = copyFor(event, args.planLabel, args.creditsAdded);
    // Dedupe scope: one row per (user, event, token). Retries and multi-path
    // callers (webhook + client verify + finalize) collapse to a single row
    // via the (user_id, category, data->>'dedupe_key') unique partial index.
    // A Google token stays the same for every renewal, so renewals add the order id.
    const scope = event === "subscription_renewed" && args.provider === "google_play"
      ? `${args.purchaseToken ?? ""}|${args.orderId ?? ""}`
      : args.purchaseToken || args.orderId;
    const dedupeKey = `payment:${event}:${scope ? await reference(scope) : "manual"}`;

    const { error } = await admin.functions.invoke("send-push", {
      body: {
        user_ids: [userId],
        title,
        body,
        category: "announcement",
        phase: event,
        data: {
          type: "payment",
          event,
          provider: args.provider,
          plan: args.planLabel ?? undefined,
          credits_added: args.creditsAdded ?? undefined,
          order_id: args.orderId ?? undefined,
          url: "/profile",
          deep_link: "/profile",
          dedupe_key: dedupeKey,
        },
      },
    });

    if (error) {
      console.warn(`[notify-payment] send-push error event=${event} user=${userId}:`, error);
    } else {
      console.log(`[notify-payment] emitted event=${event} user=${userId} dedupe=${dedupeKey}`);
    }
  } catch (err) {
    console.warn(`[notify-payment] unexpected error event=${event} user=${userId}:`, err);
  }
}
