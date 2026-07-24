// Razorpay subscription webhook handler.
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
import { classifyError, nextRetryAt, processRazorpayEvent, resolveUserForSubscription } from "../_shared/payments/razorpayProcessor.ts";
import type { RazorpaySubscription } from "../_shared/payments/razorpay.ts";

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

async function hmacSha256Hex(key: string, msg: string) {
  const enc = new TextEncoder();
  const k = await crypto.subtle.importKey("raw", enc.encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", k, enc.encode(msg));
  return Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

function timingSafeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const secret = Deno.env.get("RAZORPAY_WEBHOOK_SECRET");
    if (!secret) {
      console.error("RAZORPAY_WEBHOOK_SECRET not set");
      return json({ error: "Webhook secret not configured" }, 500);
    }

    // ---- STEP 1: signature verification on RAW body. ----
    const signature = req.headers.get("x-razorpay-signature") || "";
    const raw = await req.text();
    const expected = await hmacSha256Hex(secret, raw);
    if (!signature || !timingSafeEqual(expected, signature)) {
      // Never log signature/secret material.
      console.warn("razorpay webhook signature mismatch");
      return json({ error: "Invalid signature" }, 401);
    }

    let payload: any;
    try { payload = JSON.parse(raw); } catch {
      return json({ error: "Invalid JSON body" }, 400);
    }

    const eventType: string = payload?.event ?? "";
    const subscription: RazorpaySubscription | undefined = payload?.payload?.subscription?.entity;
    const payment = payload?.payload?.payment?.entity;

    // Not a subscription event we handle. Accept + drop (avoids Razorpay retries).
    if (!subscription?.id || !eventType.startsWith("subscription.")) {
      return json({ ok: true, ignored: true, event: eventType });
    }

    // Razorpay webhooks include a stable `id` on the outer object. Fall back
    // to the delivery-scoped header if the payload shape ever changes.
    const providerEventId: string | null =
      (typeof payload?.id === "string" && payload.id) ||
      req.headers.get("x-razorpay-event-id") ||
      null;

    console.log("razorpay webhook received", {
      event: eventType, providerEventId, subId: subscription.id, payId: payment?.id,
    });

    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    // ---- STEP 2: attempt user resolution (may be null on early race). ----
    const { userId: resolvedUserId } = await resolveUserForSubscription(admin, subscription);

    // ---- STEP 3: persist to durable inbox BEFORE any processing. ----
    let inbox;
    try {
      inbox = await insertEvent(admin, {
        provider: "razorpay",
        providerEventId,
        eventType,
        providerSubscriptionId: subscription.id,
        providerPaymentId: payment?.id ?? null,
        userId: resolvedUserId,
        // Minimum payload needed for safe replay: full subscription + payment
        // entity + event type. We do NOT store signatures or secrets.
        payload: {
          event: eventType,
          subscription,
          payment: payment ?? null,
          created_at: payload?.created_at ?? null,
        },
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

    // ---- STEP 4: try to process inline. ----
    if (!resolvedUserId) {
      // Mapping-not-committed race. Park for retry; create-subscription's
      // fast-recovery path or the cron worker will drain it.
      await markRetryPending(admin, inboxId, 1, "mapping_pending", "user_mapping_not_committed");
      console.warn("razorpay webhook parked: mapping pending", {
        subId: subscription.id, event: eventType, inboxId,
      });
      return json({ ok: true, parked: true, reason: "mapping_pending", inboxId });
    }

    const outcome = await processRazorpayEvent(admin, {
      event: eventType,
      subscription,
      payment,
      userId: resolvedUserId,
      source: "webhook",
    });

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
    return json({
      error: err instanceof Error ? err.message : "unknown error",
      category,
      nextRetryAt: nextRetryAt(1),
    }, 500);
  }
});
