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

    // Require super_admin to delete users (destructive, irreversible).
    const { data: isSuper, error: roleErr } = await admin.rpc("has_role", {
      _user_id: userData.user.id,
      _role: "super_admin",
    });
    if (roleErr || isSuper !== true) return json({ error: "Forbidden — super admin only" }, 403);

    const body = await req.json().catch(() => ({}));
    const userId = String(body?.user_id || "");
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(userId)) {
      return json({ error: "Invalid user" }, 400);
    }
    if (userId === userData.user.id) {
      return json({ error: "You cannot delete your own account from the admin panel." }, 400);
    }

    // Delete the auth user — Postgres FK cascades on public.* tables should
    // clean up associated rows. Anything without a FK cascade is purged below.
    const { error: delErr } = await admin.auth.admin.deleteUser(userId);
    if (delErr) return json({ error: delErr.message }, 500);

    // Best-effort cleanup of tables that may not cascade. Failures here are
    // non-fatal — the auth user is already gone.
    const cleanupTables = [
      "profiles", "user_roles", "user_subscriptions", "user_credit_balances",
      "credit_ledger", "paper_positions", "paper_trades", "limit_orders",
      "crypto_positions", "crypto_trades", "crypto_limit_orders",
      "sip_plans", "watchlist", "notifications", "notification_preferences",
      "device_tokens", "user_levels", "daily_missions", "user_achievements",
    ];
    for (const t of cleanupTables) {
      try { await admin.from(t).delete().eq("user_id", userId); } catch (_) { /* ignore */ }
    }

    // Audit log
    try {
      await admin.from("admin_audit_logs").insert({
        actor_id: userData.user.id,
        action: "user.delete",
        target_type: "user",
        target_id: userId,
        metadata: { reason: body?.reason ?? null },
      });
    } catch (_) { /* ignore */ }

    return json({ ok: true, deleted: userId });
  } catch (err) {
    console.error("admin-user-delete error", err);
    return json({ error: err instanceof Error ? err.message : "Unknown error" }, 500);
  }
});
