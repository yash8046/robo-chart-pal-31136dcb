// One-shot test push helper. Hardcoded to a single test user.
// Safe because it pushes to ONE specific user_id only and uses
// the service-role key from edge env (never echoed).
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

// Hardcoded test target (yashhh2004@gmail.com)
const TARGET_USER_ID = "bcda3638-bdc8-4d98-8d0a-c7fd9b732a15";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
  const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const admin = createClient(SUPABASE_URL, SERVICE_ROLE, { auth: { persistSession: false } });

  const { data, error } = await admin.functions.invoke("send-push", {
    body: {
      user_ids: [TARGET_USER_ID],
      title: "🔔 Algo Insight Test Push",
      body: "FCM delivery verified ✅ — sent at your request to confirm push pipeline works end-to-end.",
      category: "announcement",
      ignore_daily_cap: true,
      ignore_quiet_hours: true,
      dedupe_key: `manual-test:${new Date().toISOString().slice(0, 16)}`,
      data: { deep_link: "/notifications" },
    },
    headers: { Authorization: `Bearer ${SERVICE_ROLE}` },
  });

  return new Response(JSON.stringify({ ok: !error, data, error: error?.message }), {
    headers: { ...corsHeaders, "Content-Type": "application/json" },
    status: error ? 500 : 200,
  });
});
