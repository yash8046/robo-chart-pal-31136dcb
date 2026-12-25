// Shared helper: emit a payment-lifecycle notification (in-app + push).
// Invoked from razorpay-verify-payment, razorpay-webhook, and payment-webhook
// so every successful subscription / renewal / expiry produces exactly one
// notification per event. Idempotent via dedupe_key on (purchase_token, event).
//
// Uses category='announcement' because that is the only pre-existing enum
// value covering subscription lifecycle in the notifications table constraint.
// Per-event granularity comes from data.event / data.dedupe_key.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { planName } from "./notificationCopy.ts";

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

export function paymentCopy(event: PaymentEvent, plan?: string | null, credits?: number | null) {
  // Callers pass product ids such as "algo_299". The customer knows the plan as "Pro".
  const name = planName(plan);
  const your = name ? `Your ${name} plan` : "Your plan";
  const added = credits ? ` ${credits} credits were added.` : "";
  switch (event) {
    case "subscription_activated":
      return { title: name ? `${name} plan is active` : "Your plan is active", body: `All its features are ready to use.${added}` };
    case "subscription_renewed":
      return { title: "Plan renewed", body: `${your} was renewed.${added}` };
    case "subscription_cancelled":
      return { title: "Renewal is off", body: `${your} stays active until the end of the period you paid for.` };
    case "subscription_on_hold":
      return { title: "Payment did not go through", body: `${your} is on hold. Check your payment method to keep it.` };
    case "subscription_expired":
      return { title: `${your} has ended`, body: "You are on the free plan now. Your trades and history are still there." };
    case "payment_failed":
      return { title: "Payment failed", body: `The last payment${name ? ` for ${name}` : ""} did not go through. Please try again.` };
    case "premium_restored":
      return { title: "Plan restored", body: `${your} is active again.` };
    case "topup_credited":
      return { title: "Credits added", body: `${credits ?? 0} credits are in your account.` };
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

    const { title, body } = paymentCopy(event, args.planLabel, args.creditsAdded);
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
          url: "/credits",
          deep_link: "/credits",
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
