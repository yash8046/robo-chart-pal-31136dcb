// Returns masked previews of env-var fallbacks for api_settings keys.
// Super-admin only. Never returns full secret values.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-app-version, x-app-build, x-app-platform, x-app-env",
};

function maskValue(v: string, isSecret: boolean): string {
  if (!v) return "";
  if (!isSecret) return v;
  const tail = v.slice(-4);
  const dots = "•".repeat(Math.max(4, Math.min(20, v.length - 4)));
  return `${dots}${tail}`;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const authHeader = req.headers.get("Authorization") || "";
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: userData, error: userErr } = await userClient.auth.getUser();
    if (userErr || !userData.user) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const admin = createClient(supabaseUrl, serviceKey);
    const { data: banned } = await admin.rpc("is_user_banned", { _user_id: userData.user.id });
    if (banned === true) {
      return new Response(JSON.stringify({ error: "Account suspended", code: "account_banned" }), {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const { data: roleRow } = await admin
      .from("user_roles")
      .select("role")
      .eq("user_id", userData.user.id)
      .eq("role", "super_admin")
      .maybeSingle();

    if (!roleRow) {
      return new Response(JSON.stringify({ error: "Forbidden" }), {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const url = new URL(req.url);
    const revealKey = url.searchParams.get("reveal");

    // Single-key reveal: returns plaintext for that one key only, audit-logged.
    if (revealKey) {
      const { data: row } = await admin
        .from("api_settings")
        .select("key, is_secret")
        .eq("key", revealKey)
        .maybeSingle();
      if (!row) {
        return new Response(JSON.stringify({ error: "Unknown key" }), {
          status: 404,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const value = Deno.env.get(revealKey) || "";
      await admin.from("admin_audit_logs").insert({
        action: "api_settings.reveal_env",
        target_type: "api_setting",
        target_id: revealKey,
        actor_id: userData.user.id,
        metadata: { has_value: !!value },
      });
      return new Response(JSON.stringify({ key: revealKey, value }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { data: settings } = await admin
      .from("api_settings")
      .select("key, is_secret");

    const result: Record<string, { has_env: boolean; masked: string; length: number }> = {};
    for (const s of settings || []) {
      const v = Deno.env.get(s.key) || "";
      result[s.key] = {
        has_env: !!v,
        masked: maskValue(v, s.is_secret),
        length: v.length,
      };
    }

    return new Response(JSON.stringify({ env: result }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    return new Response(JSON.stringify({ error: String(e) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
