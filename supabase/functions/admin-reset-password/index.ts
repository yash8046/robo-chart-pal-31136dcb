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

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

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
    const userId = String(body?.user_id || "");
    const mode = body?.mode === "set_password" ? "set_password" : "send_email";
    const redirectTo = typeof body?.redirect_to === "string" && body.redirect_to ? body.redirect_to : undefined;

    if (!UUID_RE.test(userId)) return json({ error: "Invalid user" }, 400);

    // Lookup target email
    const { data: target, error: targetErr } = await admin.auth.admin.getUserById(userId);
    if (targetErr || !target?.user?.email) return json({ error: "User not found" }, 404);
    const email = target.user.email;

    if (mode === "set_password") {
      const newPassword = typeof body?.new_password === "string" ? body.new_password : "";
      if (newPassword.length < 8) return json({ error: "Password must be at least 8 characters" }, 400);
      const { error: updErr } = await admin.auth.admin.updateUserById(userId, { password: newPassword });
      if (updErr) return json({ error: updErr.message }, 400);
      return json({ ok: true, mode, email });
    }

    // send_email: generate a recovery link via Supabase Auth (uses configured email templates)
    const { data: linkData, error: linkErr } = await admin.auth.admin.generateLink({
      type: "recovery",
      email,
      options: redirectTo ? { redirectTo } : undefined,
    });
    if (linkErr) return json({ error: linkErr.message }, 400);
    return json({ ok: true, mode, email, action_link: linkData?.properties?.action_link ?? null });
  } catch (err) {
    console.error("admin-reset-password error", err);
    return json({ error: err instanceof Error ? err.message : "Unknown error" }, 500);
  }
});
