// user-cadence-policy — single source of truth for per-user quote /
// chain / futures refresh cadence. Mirrors ZeroStake's
// `refreshIntervalInSecs` pattern: client reads this once on boot + on
// plan change, no hardcoded ms per plan.
//
// Guest / Free     → { 5000 ms HTTP poll, no WS streaming }
// Pro / Elite      → {  400 ms (2.5 Hz), WS streaming allowed }
//
// The `fno-stream` function reads the same source (via the shared
// _shared/cadencePolicy.ts module) to clamp WS cadence per user —
// importing from this file directly would re-run this `Deno.serve()`
// at import time and collide on the WS port.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { FREE_POLICY, resolveUserPolicy } from "../_shared/cadencePolicy.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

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
