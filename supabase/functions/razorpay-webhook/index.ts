// Razorpay webhook: subscription lifecycle, paid credit packs (order.paid) and
// refunds (refund.processed). Enable exactly those events in the dashboard.
//
// Phase D contract:
//   1. Signature verified on the RAW body (HMAC-SHA256 with
//      RAZORPAY_WEBHOOK_SECRET) BEFORE the payload is trusted.
//   2. Every verified event is persisted to the durable inbox
//      `billing_provider_events` (provider='razorpay') with the Razorpay
//      event id as the natural key. Duplicate deliveries collapse via the
//      UNIQUE index and are a no-op.
//   3. Processing is attempted inline. If the local user mapping isn't
//      committed yet (create-subscription race), the event is parked in
//      `retry_pending` — the retry worker AND create-subscription's fast-
//      recovery path will drain it. A valid event cannot silently vanish.
//   4. Credit granting always flows through the shared processor, which
//      uses the Phase-B cycle key `razorpay:<subId>:<currentStartIso>` for
//      exactly-once credit application.
//
// This handler always returns 200 for a verified event we've stored — we
// own retry, not Razorpay. Only signature failures return 401 and only
// internal errors before storage return 500.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { insertEvent, markProcessed, markRetryPending, markPermanent } from "../_shared/payments/eventInbox.ts";
import { classifyError, isHandledRazorpayEvent, nextRetryAt, processRazorpayPayload, resolveUserForSubscription, type RazorpayEventPayload } from "../_shared/payments/razorpayProcessor.ts";
import { signatureMatches } from "../_shared/payments/razorpayPolicy.ts";
import { getApiSetting } from "../_shared/apiSettings.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "content-type, x-razorpay-signature, x-razorpay-event-id",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const secret = await getApiSetting("RAZORPAY_WEBHOOK_SECRET");
    if (!secret) {
      console.error("RAZORPAY_WEBHOOK_SECRET not set");
      return json({ error: "Webhook secret not configured" }, 500);
    }

    // ---- STEP 1: signature verification on RAW body. ----
    const raw = await req.text();
    if (!(await signatureMatches(secret, raw, req.headers.get("x-razorpay-signature")))) {
      // Never log signature/secret material.
      console.warn("razorpay webhook signature mismatch");
      return json({ error: "Invalid signature" }, 401);
    }

    let payload: any;
    try { payload = JSON.parse(raw); } catch {
      return json({ error: "Invalid JSON body" }, 400);
    }

    const event: RazorpayEventPayload = {
      event: String(payload?.event ?? ""),
      subscription: payload?.payload?.subscription?.entity ?? null,
      payment: payload?.payload?.payment?.entity ?? null,
      order: payload?.payload?.order?.entity ?? null,
    };
    if (!isHandledRazorpayEvent(event)) return json({ ok: true, ignored: true, event: event.event });

    // The event id is delivered only in this header and stays the same when
    // Razorpay retries (https://razorpay.com/docs/webhooks/validate-test/).
    const providerEventId = req.headers.get("x-razorpay-event-id");
    console.log("razorpay webhook received", {
      event: event.event, providerEventId, subId: event.subscription?.id, payId: event.payment?.id,
    });

    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    // ---- STEP 2: persist to the durable inbox BEFORE any processing. ----
    // The owner may still be unknown when checkout has only just started.
    const notedUser = event.order?.notes?.user_id;
    const userId = event.subscription
      ? (await resolveUserForSubscription(admin, event.subscription)).userId
      : typeof notedUser === "string" ? notedUser : null;
    let inbox;
    try {
      inbox = await insertEvent(admin, {
        provider: "razorpay",
        providerEventId,
        eventType: event.event,
        providerSubscriptionId: event.subscription?.id ?? null,
        providerPaymentId: event.payment?.id ?? null,
        userId,
        // The entities are all a replay needs. Signatures are never stored.
        payload: { ...event, created_at: payload?.created_at ?? null },
      });
    } catch (err) {
      // Insert failure is the ONLY thing we ask Razorpay to redeliver.
      console.error("razorpay webhook inbox insert failed", err);
      return json({ error: "inbox_insert_failed" }, 500);
    }

    if (inbox.alreadyExists) {
      // Duplicate provider event id → already stored. Idempotent no-op.
      return json({ ok: true, duplicate: true, providerEventId });
    }
    const inboxId = inbox.row!.id;

    // ---- STEP 3: try to process inline. ----
    const outcome = await processRazorpayPayload(admin, event, "webhook");

    if (outcome.kind === "processed") {
      await markProcessed(admin, inboxId);
      return json({
        ok: true, processed: true,
        cycleKey: outcome.cycleKey,
        alreadyProcessed: outcome.alreadyProcessed,
        creditsAdded: outcome.creditsAdded,
      });
    }
    if (outcome.kind === "permanent") {
      await markPermanent(admin, inboxId, outcome.error);
      console.error("razorpay webhook permanent failure", { inboxId, error: outcome.error });
      // Still 200: we own state; nothing for Razorpay to do.
      return json({ ok: true, failed: true, permanent: true, error: outcome.error });
    }
    // retry
    await markRetryPending(admin, inboxId, 1, outcome.category, outcome.error);
    console.warn("razorpay webhook parked for retry", { inboxId, category: outcome.category, error: outcome.error });
    return json({ ok: true, parked: true, category: outcome.category });
  } catch (err) {
    console.error("razorpay-webhook error", err);
    const category = classifyError(err);
    // Unexpected failure BEFORE the event landed in the inbox — return 500
    // so Razorpay redelivers and we get another shot at storing it.
    return json({ error: "webhook_failed", category, nextRetryAt: nextRetryAt(1) }, 500);
  }
});
