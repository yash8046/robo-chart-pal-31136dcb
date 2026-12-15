// user-cadence-policy — single source of truth for per-user quote /
// chain / futures refresh cadence. Mirrors ZeroStake's
// `refreshIntervalInSecs` pattern: client reads this once on boot + on
// plan change, no hardcoded ms per plan.
//
// Guest / Free     → { 5000 ms HTTP poll, no WS streaming }
// Pro / Elite      → {  400 ms (2.5 Hz), WS streaming allowed }
//
// The `fno-stream` function reads the same source to validate WS
// subscribe requests — a guest that sends `{cadenceMs: 100}` gets
// clamped to 5000 (or 429 if streaming disabled for their tier).

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const GUEST_POLICY = Object.freeze({
  tier: "guest",
  quoteIntervalMs: 5000,
  chainIntervalMs: 5000,
  futuresIntervalMs: 5000,
  streamingAllowed: false,
});

const FREE_POLICY = Object.freeze({
  tier: "free",
  quoteIntervalMs: 5000,
  chainIntervalMs: 5000,
  futuresIntervalMs: 5000,
  streamingAllowed: false,
});

const PRO_POLICY = Object.freeze({
  tier: "pro",
  quoteIntervalMs: 400,
  chainIntervalMs: 400,
  futuresIntervalMs: 400,
  streamingAllowed: true,
});

/** Resolve the effective cadence policy for a user. Called from this
 *  edge function (HTTP) and from fno-stream (WS validation). */
export function policyForPlan(plan: string | null | undefined) {
  if (!plan) return FREE_POLICY;
  if (plan === "trader" || plan === "pro") return PRO_POLICY;
  return FREE_POLICY;
}

export async function resolveUserPolicy(userId: string | null): Promise<typeof GUEST_POLICY> {
  if (!userId) return GUEST_POLICY;
  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false } });
  const { data } = await admin
    .from("user_subscriptions")
    .select("plan,billing_cycle_end")
    .eq("user_id", userId)
    .maybeSingle();
  const plan = data?.plan ?? null;
  const end = data?.billing_cycle_end ? new Date(data.billing_cycle_end) : null;
  // If the cycle has ended, treat as free until the next renewal grants a new
  // period. Prevents a cancelled pro user from keeping realtime after expiry.
  const expired = end !== null && end.getTime() <= Date.now();
  return policyForPlan(expired ? null : plan) as typeof GUEST_POLICY;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "GET" && req.method !== "POST") {
    return new Response(JSON.stringify({ error: "method_not_allowed" }), {
      status: 405,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  try {
    const authHeader = req.headers.get("Authorization");
    let userId: string | null = null;
    if (authHeader?.startsWith("Bearer ")) {
      const token = authHeader.slice(7);
      // anon key means "not signed in" — stay guest.
      if (token !== ANON_KEY) {
        const client = createClient(SUPABASE_URL, ANON_KEY, {
          global: { headers: { Authorization: authHeader } },
          auth: { persistSession: false },
        });
        const { data } = await client.auth.getUser();
        userId = data.user?.id ?? null;
      }
    }

    const policy = await resolveUserPolicy(userId);
    return new Response(JSON.stringify(policy), {
      status: 200,
      headers: {
        ...corsHeaders,
        "Content-Type": "application/json",
        // 5 min client cache; plan changes invalidate via auth refresh.
        "Cache-Control": "private, max-age=300",
      },
    });
  } catch (err) {
    console.error("user-cadence-policy error:", err);
    // Fail open to free — degraded is better than blocked.
    return new Response(JSON.stringify(FREE_POLICY), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
