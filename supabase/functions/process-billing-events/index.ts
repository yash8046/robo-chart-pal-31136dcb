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
// Google Play notifications never enter this inbox: payment-webhook reconciles
// them directly.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { corsHeaders, jsonResponse } from "../_shared/google-play-payments.ts";
import { isTrustedJobCaller } from "../_shared/auth/cronGuard.ts";
import { claimBatch, markProcessed, markRetryPending, markPermanent, type InboxRow } from "../_shared/payments/eventInbox.ts";
import { isHandledRazorpayEvent, processRazorpayPayload, type RazorpayEventPayload } from "../_shared/payments/razorpayProcessor.ts";

const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST" && req.method !== "GET") {
    return jsonResponse({ success: false, error: "Method not allowed" }, 405);
  }
  if (!(await isTrustedJobCaller(req))) {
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
        // Google Play notifications are handled by payment-webhook directly.
        await markPermanent(admin, row.id, "no_processor_for_provider");
        summary.ignored++;
        continue;
      }

      const event = { ...(row.payload as RazorpayEventPayload), event: String(row.payload?.event ?? row.event_type ?? "") };
      if (!isHandledRazorpayEvent(event)) {
        await markPermanent(admin, row.id, "payload_incomplete");
        summary.permanent++;
        continue;
      }
      // The owner is resolved again on every attempt: the account mapping may
      // have been written after the webhook arrived.
      const outcome = await processRazorpayPayload(admin, event, "retry_worker");

      if (outcome.kind === "processed") {
        await markProcessed(admin, row.id);
        summary.processed++;
        console.log("billing worker processed", {
          inboxId: row.id, subId: event.subscription?.id, event: event.event,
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
