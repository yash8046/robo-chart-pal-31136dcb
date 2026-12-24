// Called by the Android client after consumeAsync (top-ups) or after Google
// acknowledgement is confirmed (subs). Writes back consumed=true / acknowledged=true
// and stamps consumed_at + finalized_at so the DB has durable proof the token was
// finalized on-device, matching what Google Play Console shows.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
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
  if (req.method !== "POST") return json({ success: false, error: "Method not allowed" }, 405);

  const authHeader = req.headers.get("Authorization") ?? "";
  if (!authHeader.startsWith("Bearer ")) return json({ success: false, error: "Unauthorized" }, 401);

  const userClient = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: authHeader } } });
  const { data: userData, error: userErr } = await userClient.auth.getUser();
  if (userErr || !userData?.user?.id) return json({ success: false, error: "Invalid session" }, 401);
  const userId = userData.user.id;

  const body = await req.json().catch(() => null);
  const purchaseToken: string | undefined = body?.purchaseToken;
  const consumed: boolean = body?.consumed !== false;
  const acknowledged: boolean = body?.acknowledged !== false;
  if (!purchaseToken || typeof purchaseToken !== "string") return json({ success: false, error: "purchaseToken required" }, 400);

  const admin = createClient(supabaseUrl, serviceRoleKey);
  // The RPC checks ownership only for user sessions, and this call is made with
  // the service role, so the owner is checked here.
  const { data: row, error: rowError } = await admin
    .from("google_play_purchases").select("user_id").eq("purchase_token", purchaseToken).maybeSingle();
  if (rowError) return json({ success: false, error: "Could not finalize the purchase. Please retry.", retryable: true }, 500);
  if (!row || row.user_id !== userId) return json({ success: false, error: "not_found" }, 404);

  const { data, error } = await admin.rpc("finalize_google_play_purchase", {
    _user_id: userId,
    _purchase_token: purchaseToken,
    _consumed: consumed,
    _acknowledged: acknowledged,
  });

  if (error) {
    console.error("finalize_google_play_purchase rpc failed", { userId, tokenRef: `${purchaseToken.slice(0, 6)}…`, error: error.message });
    return json({ success: false, error: "Could not finalize the purchase. Please retry.", retryable: true }, 500);
  }

  return json(data as Record<string, unknown>);
});
