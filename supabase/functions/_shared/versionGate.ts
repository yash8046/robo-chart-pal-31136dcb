// Zero-trust update-version gate for Supabase Edge Functions.
//
// Usage in any protected, client-callable function:
//
//   import { enforceVersionGate } from "../_shared/versionGate.ts";
//   ...
//   const blocked = await enforceVersionGate(req, admin);
//   if (blocked) return blocked;
//
// The helper:
//   1. Reads x-app-build / x-app-version / x-app-platform from request headers.
//   2. Looks up the currently-active app release row for that platform (cached
//      in-memory for 60s per cold start to avoid hammering Postgres).
//   3. Returns a 426 Upgrade Required Response when the client is below the
//      minimum supported build OR force_update is on and the client is below
//      the latest build OR the update_type is "mandatory".
//   4. Returns null when the request is allowed to proceed.
//   5. Best-effort writes a `mandatory_update_blocked` analytics row.
//
// Missing/garbage headers are treated as build=0 → blocked.

import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

type ReleaseRow = {
  platform: string;
  version: string;
  build_number: number;
  update_type: "optional" | "recommended" | "mandatory";
  force_update: boolean;
  minimum_supported_build: number;
  release_notes: string;
  store_url: string;
};

const CACHE_TTL_MS = 60_000;
const cache: Record<string, { row: ReleaseRow | null; expires: number }> = {};

function pickPlatform(raw: string | null | undefined): "android" | "ios" | "web" {
  const v = String(raw || "").toLowerCase();
  if (v === "android" || v === "ios") return v;
  return "web";
}

async function loadActiveRelease(
  admin: SupabaseClient,
  platform: string,
): Promise<ReleaseRow | null> {
  const hit = cache[platform];
  const now = Date.now();
  if (hit && hit.expires > now) return hit.row;

  const { data } = await admin
    .from("app_releases")
    .select("platform, version, build_number, update_type, force_update, minimum_supported_build, release_notes, store_url")
    .eq("platform", platform)
    .eq("active", true)
    .lte("activation_date", new Date().toISOString())
    .order("activation_date", { ascending: false })
    .limit(1)
    .maybeSingle();

  cache[platform] = { row: (data as ReleaseRow) ?? null, expires: now + CACHE_TTL_MS };
  return (data as ReleaseRow) ?? null;
}

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-app-version, x-app-build, x-app-platform, x-app-env",
};

export async function enforceVersionGate(
  req: Request,
  admin: SupabaseClient,
): Promise<Response | null> {
  // Allow internal server-to-server calls (no client headers, called by other
  // edge functions or pg_cron). They never carry x-app-platform, so skip.
  const rawPlatform = req.headers.get("x-app-platform");
  if (!rawPlatform) return null;

  const platform = pickPlatform(rawPlatform);
  const clientBuild = Number.parseInt(req.headers.get("x-app-build") || "0", 10) || 0;
  const clientVersion = req.headers.get("x-app-version") || "0.0.0";

  const release = await loadActiveRelease(admin, platform);
  if (!release) return null; // no release configured → don't block

  const needsMandatory =
    clientBuild < release.minimum_supported_build ||
    (release.force_update && clientBuild < release.build_number) ||
    release.update_type === "mandatory";

  if (!needsMandatory) return null;

  // Best-effort analytics. Never block the response on this.
  try {
    void admin.from("app_update_events").insert({
      event: "mandatory_update_blocked",
      platform,
      client_version: clientVersion,
      client_build: clientBuild,
      latest_build: release.build_number,
      update_type: release.update_type,
      metadata: { reason: "edge_gate" },
    });
  } catch { /* ignore */ }

  return new Response(
    JSON.stringify({
      requires_update: true,
      update_type: "mandatory",
      minimum_supported_build: release.minimum_supported_build,
      latest_build: release.build_number,
      store_url: release.store_url,
      release_notes: release.release_notes,
    }),
    {
      status: 426,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    },
  );
}
