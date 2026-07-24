// _shared/payments/eventInbox.ts
//
// Thin data-layer helpers for the durable webhook inbox
// (`public.billing_provider_events`). Keeps webhook + retry worker aligned
// on the exact same status transitions so a valid provider event can never
// be lost.
//
// State machine:
//   received → processing → processed
//                       ↘ retry_pending → processing → ...
//                                    ↘ failed_permanent (after MAX_ATTEMPTS)
//
// Duplicate provider event ids are dropped by the UNIQUE(provider,
// provider_event_id) index — attempts to insert return `alreadyExists: true`
// and the caller can safely 200 back to the provider.

import type { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { MAX_ATTEMPTS, nextRetryAt, type ErrorCategory } from "./razorpayProcessor.ts";

type Admin = ReturnType<typeof createClient>;

export type InboxRow = {
  id: string;
  provider: "razorpay" | "google_play";
  provider_event_id: string | null;
  event_type: string;
  provider_subscription_id: string | null;
  provider_payment_id: string | null;
  user_id: string | null;
  status: "received" | "processing" | "processed" | "retry_pending" | "failed_permanent";
  attempt_count: number;
  next_retry_at: string | null;
  received_at: string;
  processed_at: string | null;
  last_error: string | null;
  last_error_category: ErrorCategory | null;
  payload: Record<string, unknown>;
};

export type InsertEventInput = {
  provider: InboxRow["provider"];
  providerEventId: string | null;
  eventType: string;
  providerSubscriptionId?: string | null;
  providerPaymentId?: string | null;
  userId?: string | null;
  payload: Record<string, unknown>;
};

export type InsertEventResult = {
  row: InboxRow | null;
  alreadyExists: boolean;
};

/**
 * Insert an event into the inbox. On UNIQUE(provider, provider_event_id)
 * conflict, returns `alreadyExists: true` and the caller MUST 200 back —
 * the earlier delivery is authoritative.
 */
export async function insertEvent(admin: Admin, input: InsertEventInput): Promise<InsertEventResult> {
  const row = {
    provider: input.provider,
    provider_event_id: input.providerEventId,
    event_type: input.eventType,
    provider_subscription_id: input.providerSubscriptionId ?? null,
    provider_payment_id: input.providerPaymentId ?? null,
    user_id: input.userId ?? null,
    status: "received",
    payload: input.payload,
  };

  // Only enforce duplicate detection when we actually have a provider event id.
  if (input.providerEventId) {
    const { data, error } = await admin
      .from("billing_provider_events")
      .insert(row)
      .select("*")
      .maybeSingle();
    if (error) {
      // 23505 = unique violation
      if ((error as any).code === "23505") {
        const { data: existing } = await admin
          .from("billing_provider_events")
          .select("*")
          .eq("provider", input.provider)
          .eq("provider_event_id", input.providerEventId)
          .maybeSingle();
        return { row: (existing as InboxRow) ?? null, alreadyExists: true };
      }
      throw error;
    }
    return { row: (data as InboxRow) ?? null, alreadyExists: false };
  }

  const { data, error } = await admin
    .from("billing_provider_events")
    .insert(row)
    .select("*")
    .maybeSingle();
  if (error) throw error;
  return { row: (data as InboxRow) ?? null, alreadyExists: false };
}

export async function markProcessed(admin: Admin, id: string, _notes?: Record<string, unknown>) {
  await admin.from("billing_provider_events")
    .update({
      status: "processed",
      processed_at: new Date().toISOString(),
      last_error: null,
      last_error_category: null,
      next_retry_at: null,
    })
    .eq("id", id);
}


export async function markRetryPending(
  admin: Admin,
  id: string,
  attempt: number,
  category: ErrorCategory,
  error: string,
) {
  // Phase E: `mapping_pending` means either the user_subscriptions row hasn't
  // committed yet (create-subscription race) OR the plan_id has no local
  // mapping. In BOTH cases the successful charge must be preserved until ops
  // resolves the missing side — we never want MAX_ATTEMPTS to drop real
  // money. Cap the backoff at 24h but keep retrying indefinitely so a mapping
  // added days later still replays cleanly through the cycle-idempotent
  // pipeline.
  const isMappingPending = category === "mapping_pending";
  if (!isMappingPending && attempt >= MAX_ATTEMPTS) {
    await admin.from("billing_provider_events")
      .update({
        status: "failed_permanent",
        last_error: truncate(error),
        last_error_category: category,
        next_retry_at: null,
      })
      .eq("id", id);
    return;
  }
  await admin.from("billing_provider_events")
    .update({
      status: "retry_pending",
      next_retry_at: nextRetryAt(attempt),
      last_error: truncate(error),
      last_error_category: category,
    })
    .eq("id", id);
}

export async function markPermanent(admin: Admin, id: string, error: string) {
  await admin.from("billing_provider_events")
    .update({
      status: "failed_permanent",
      last_error: truncate(error),
      last_error_category: "non_retryable",
      next_retry_at: null,
    })
    .eq("id", id);
}

/**
 * Atomic claim-a-batch helper. Backed by `public.claim_billing_events`,
 * which uses FOR UPDATE SKIP LOCKED so parallel workers don't collide.
 */
export async function claimBatch(admin: Admin, limit: number): Promise<InboxRow[]> {
  const { data, error } = await admin.rpc("claim_billing_events", { _limit: limit });
  if (error) throw error;
  return (data as InboxRow[]) ?? [];
}

/**
 * Called by razorpay-create-subscription after the mapping row is committed.
 * Any inbox events parked in `retry_pending` for this subscription id become
 * immediately eligible, and the caller can invoke the worker in the
 * background to drain them without making the client wait.
 */
export async function wakeSubscriptionRetries(
  admin: Admin,
  provider: InboxRow["provider"],
  providerSubscriptionId: string,
) {
  await admin.from("billing_provider_events")
    .update({ next_retry_at: new Date().toISOString() })
    .eq("provider", provider)
    .eq("provider_subscription_id", providerSubscriptionId)
    .eq("status", "retry_pending");
}

function truncate(s: string, n = 2000) {
  if (!s) return s;
  return s.length > n ? s.slice(0, n) : s;
}
