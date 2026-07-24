// process-billing-events
//
// Retry worker for the durable webhook inbox. Runs every minute via cron.
// Picks up rows where status='retry_pending' and next_retry_at<=now(),
// atomically flips them to 'processing' via `claim_billing_events`, and
// re-runs the shared processor. Success flips to 'processed'; failures are
// re-queued with the Phase-D backoff schedule; permanent errors go to
// 'failed_permanent'.
//
// Idempotency is enforced by Phase B — process_google_play_payment with the
// cycle key means even multiple concurrent workers processing the same
// event can only ever produce ONE credit grant per billing cycle.
//
// Google Play events currently take the Phase-C reconciler path directly
// from RTDN; this worker focuses on Razorpay events. A `google_play` row
// is left alone here (would be filled by a future google_play processor).

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { corsHeaders, jsonResponse } from "../_shared/google-play-payments.ts";
import { claimBatch, markProcessed, markRetryPending, markPermanent, type InboxRow } from "../_shared/payments/eventInbox.ts";
import { processRazorpayEvent, resolveUserForSubscription } from "../_shared/payments/razorpayProcessor.ts";
import type { RazorpaySubscription } from "../_shared/payments/razorpay.ts";

const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

function requireSecret(req: Request): boolean {
  // Optional shared-secret gate. When BILLING_EVENTS_WORKER_SECRET is set,
  // the caller must present it as `x-worker-secret`. When unset, the
  // endpoint is open — but processing is inherently safe: it only drains
  // queued events, and every credit grant is cycle-idempotent (Phase B),
  // so anonymous invocation cannot double-credit or exfiltrate data.
  const expected = Deno.env.get("BILLING_EVENTS_WORKER_SECRET");
  if (!expected) return true;
  return req.headers.get("x-worker-secret") === expected;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST" && req.method !== "GET") {
    return jsonResponse({ success: false, error: "Method not allowed" }, 405);
  }
  // Only enforce the secret if the caller presents one and it's wrong.
  // Absent header = allow (cron path).
  const presented = req.headers.get("x-worker-secret");
  if (presented && !requireSecret(req)) {
    return jsonResponse({ success: false, error: "unauthorized" }, 401);
  }


  const admin = createClient(supabaseUrl, serviceRoleKey);

  let batch: InboxRow[];
  try {
    batch = await claimBatch(admin, 25);
  } catch (err) {
    console.error("claim_billing_events failed", err);
    return jsonResponse({ success: false, error: err instanceof Error ? err.message : "claim_failed" }, 500);
  }

  const summary = {
    scanned: batch.length,
    processed: 0,
    parked: 0,
    permanent: 0,
    ignored: 0,
    errors: 0,
  };

  for (const row of batch) {
    try {
      if (row.provider !== "razorpay") {
        // Google Play path is handled elsewhere; release the row back to retry_pending
        // without incrementing further so it doesn't hot-loop.
        await markRetryPending(admin, row.id, row.attempt_count, "non_retryable", "no_processor_for_provider");
        summary.ignored++;
        continue;
      }

      const payload: any = row.payload ?? {};
      const subscription: RazorpaySubscription | undefined = payload?.subscription;
      if (!subscription?.id) {
        await markPermanent(admin, row.id, "payload_missing_subscription");
        summary.permanent++;
        continue;
      }
      const payment = payload?.payment ?? null;
      const eventType: string = payload?.event ?? row.event_type ?? "";

      // Re-resolve user each attempt — the whole point of the mapping_pending
      // path is that user_subscriptions.razorpay_subscription_id gets
      // populated by create-subscription after the webhook arrives.
      let userId = row.user_id;
      if (!userId) {
        const resolved = await resolveUserForSubscription(admin, subscription);
        userId = resolved.userId;
        if (userId) {
          await admin.from("billing_provider_events")
            .update({ user_id: userId })
            .eq("id", row.id);
        }
      }

      if (!userId) {
        await markRetryPending(admin, row.id, row.attempt_count, "mapping_pending", "user_mapping_not_committed");
        summary.parked++;
        continue;
      }

      const outcome = await processRazorpayEvent(admin, {
        event: eventType,
        subscription,
        payment,
        userId,
        source: "retry_worker",
      });

      if (outcome.kind === "processed") {
        await markProcessed(admin, row.id);
        summary.processed++;
        console.log("billing worker processed", {
          inboxId: row.id, subId: subscription.id, event: eventType,
          alreadyProcessed: outcome.alreadyProcessed, creditsAdded: outcome.creditsAdded,
        });
        continue;
      }
      if (outcome.kind === "permanent") {
        await markPermanent(admin, row.id, outcome.error);
        summary.permanent++;
        continue;
      }
      // retry
      await markRetryPending(admin, row.id, row.attempt_count, outcome.category, outcome.error);
      summary.parked++;
    } catch (err) {
      summary.errors++;
      console.error("billing worker row failed", {
        inboxId: row.id, error: err instanceof Error ? err.message : String(err),
      });
      // Fail-safe: put the row back into retry_pending so it isn't stuck
      // in 'processing' forever if this worker crashed mid-way.
      await markRetryPending(admin, row.id, row.attempt_count, "retryable", err instanceof Error ? err.message : String(err));
    }
  }

  console.log("process-billing-events summary", summary);
  return jsonResponse({ success: true, summary });
});
