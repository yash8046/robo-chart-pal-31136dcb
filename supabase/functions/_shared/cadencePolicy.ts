// Shared cadence policy — used by both the user-cadence-policy HTTP
// endpoint and by fno-stream to clamp per-user WS cadence.
//
// Living in _shared because fno-stream importing from another edge
// function's index.ts would re-run that function's `Deno.serve()` at
// import time and collide on the WS port (502 → every ticker WS
// handshake fails silently).

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

export interface CadencePolicy {
  tier: 'guest' | 'free' | 'pro';
  quoteIntervalMs: number;
  chainIntervalMs: number;
  futuresIntervalMs: number;
  streamingAllowed: boolean;
}

export const GUEST_POLICY: CadencePolicy = Object.freeze({
  tier: 'guest',
  quoteIntervalMs: 5000,
  chainIntervalMs: 5000,
  futuresIntervalMs: 5000,
  streamingAllowed: false,
});

export const FREE_POLICY: CadencePolicy = Object.freeze({
  tier: 'free',
  quoteIntervalMs: 5000,
  chainIntervalMs: 5000,
  futuresIntervalMs: 5000,
  streamingAllowed: false,
});

export const PRO_POLICY: CadencePolicy = Object.freeze({
  tier: 'pro',
  quoteIntervalMs: 400,
  chainIntervalMs: 400,
  futuresIntervalMs: 400,
  streamingAllowed: true,
});

export function policyForPlan(plan: string | null | undefined): CadencePolicy {
  if (!plan) return FREE_POLICY;
  if (plan === 'trader' || plan === 'pro') return PRO_POLICY;
  return FREE_POLICY;
}

export async function resolveUserPolicy(userId: string | null): Promise<CadencePolicy> {
  if (!userId) return GUEST_POLICY;
  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false } });
  const { data } = await admin
    .from("user_subscriptions")
    .select("plan,billing_cycle_end")
    .eq("user_id", userId)
    .maybeSingle();
  const plan = data?.plan ?? null;
  const end = data?.billing_cycle_end ? new Date(data.billing_cycle_end) : null;
  // Cancelled pro user whose cycle has ended drops to free until next
  // verified renewal. Prevents keeping realtime after cancellation.
  const expired = end !== null && end.getTime() <= Date.now();
  return policyForPlan(expired ? null : plan);
}
