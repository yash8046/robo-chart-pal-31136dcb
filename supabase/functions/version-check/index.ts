// Public endpoint — returns the active app release row for the requested
// platform. Read-only, no auth required. RLS already permits public SELECT
// on app_releases.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-app-version, x-app-build, x-app-platform, x-app-env",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
};

function pickPlatform(raw: unknown): "android" | "ios" | "web" {
  const v = String(raw || "").toLowerCase();
  if (v === "android" || v === "ios" || v === "web") return v;
  return "web";
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
  const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const admin = createClient(SUPABASE_URL, SERVICE_ROLE, { auth: { persistSession: false } });

  let body: any = {};
  if (req.method === "POST") {
    try { body = await req.json(); } catch { /* ignore */ }
  }
  const platform = pickPlatform(
    body.platform ?? req.headers.get("x-app-platform") ?? new URL(req.url).searchParams.get("platform"),
  );

  const { data, error } = await admin
    .from("app_releases")
    .select("id, platform, version, build_number, update_type, force_update, minimum_supported_build, release_notes, activation_date, store_url, updated_at")
    .eq("platform", platform)
    .eq("active", true)
    .lte("activation_date", new Date().toISOString())
    .order("activation_date", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    return new Response(JSON.stringify({ release: null, error: error.message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  return new Response(JSON.stringify({ release: data ?? null, server_time: new Date().toISOString() }), {
    headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
});
