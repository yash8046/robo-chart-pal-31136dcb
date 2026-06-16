import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-app-version, x-app-build, x-app-platform, x-app-env",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const authHeader = req.headers.get("Authorization") || "";
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: userData, error: userErr } = await userClient.auth.getUser();
    if (userErr || !userData.user) return json({ error: "Unauthorized" }, 401);

    const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
    const { data: isAdmin, error: adminErr } = await admin.rpc("is_admin", { _user_id: userData.user.id });
    if (adminErr || isAdmin !== true) return json({ error: "Forbidden" }, 403);

    const body = await req.json().catch(() => ({}));
    const action = body?.action === "unban" ? "unban" : "ban";
    const userId = String(body?.user_id || body?._user_id || "");
    const reason = typeof body?.reason === "string" && body.reason.trim() ? body.reason.trim() : null;
    const expiresAt = typeof body?.expires_at === "string" && body.expires_at ? body.expires_at : null;
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(userId)) {
      return json({ error: "Invalid user" }, 400);
    }

    if (action === "ban") {
      const { data, error } = await userClient.rpc("admin_ban_user", {
        _user_id: userId,
        _reason: reason,
        _expires_at: expiresAt,
      });
      if (error) return json({ error: error.message }, 400);
      const duration = expiresAt
        ? `${Math.max(60, Math.ceil((new Date(expiresAt).getTime() - Date.now()) / 1000))}s`
        : "876000h";
      const { error: authError } = await admin.auth.admin.updateUserById(userId, { ban_duration: duration } as never);
      if (authError) return json({ error: authError.message, database_banned: true }, 500);
      return json({ ok: true, action, database: data, login_blocked: true });
    }

    const { data, error } = await userClient.rpc("admin_unban_user", { _user_id: userId });
    if (error) return json({ error: error.message }, 400);
    const { error: authError } = await admin.auth.admin.updateUserById(userId, { ban_duration: "none" } as never);
    if (authError) return json({ error: authError.message, database_unbanned: true }, 500);
    return json({ ok: true, action, database: data, login_blocked: false });
  } catch (err) {
    console.error("admin-user-ban error", err);
    return json({ error: err instanceof Error ? err.message : "Unknown error" }, 500);
  }
});