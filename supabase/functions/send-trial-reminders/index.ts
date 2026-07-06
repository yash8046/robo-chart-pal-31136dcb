// Sends a single push reminder ~24h before a Google Play free trial expires.
// Idempotent per entitlement via trial_reminder_sent_at. Intended to be
// invoked hourly by pg_cron.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function json(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const admin = createClient(supabaseUrl, serviceRoleKey);

  // Window: entitlements whose trial expires in 23–25h and haven't been reminded yet.
  const { data: due, error } = await admin
    .from("user_entitlements")
    .select("id, user_id, plan, trial_ends_at")
    .eq("status", "trial")
    .is("trial_reminder_sent_at", null)
    .gte("trial_ends_at", new Date(Date.now() + 23 * 60 * 60 * 1000).toISOString())
    .lte("trial_ends_at", new Date(Date.now() + 25 * 60 * 60 * 1000).toISOString())
    .limit(500);

  if (error) {
    console.error("trial reminder query failed", { error: error.message });
    return json({ success: false, error: error.message }, 500);
  }

  let queued = 0;
  for (const row of due ?? []) {
    const { data: tokens } = await admin
      .from("device_tokens")
      .select("id, platform")
      .eq("user_id", row.user_id)
      .in("platform", ["android", "ios"]);

    for (const tok of tokens ?? []) {
      const { error: insErr } = await admin.from("pending_push_notifications").insert({
        token_id: tok.id,
        title: "Your Algo Insight trial ends tomorrow",
        body: "Keep unlimited insights, backtests, and premium analytics — no interruption when your trial ends.",
        data: { type: "trial_ending", plan: row.plan, trial_ends_at: row.trial_ends_at },
      });
      if (!insErr) queued += 1;
    }

    await admin.from("user_entitlements").update({ trial_reminder_sent_at: new Date().toISOString() }).eq("id", row.id);
  }

  return json({ success: true, checked: due?.length ?? 0, notifications_queued: queued });
});
