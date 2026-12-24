// Switches from the admin Feature flags page, checked on the server. The app checks
// them as well, but only to hide buttons: an old or changed app must not get past them.
import { adminClient } from "./edgeGuard.ts";

const TTL_MS = 30_000;
const cache = new Map<string, { at: number; on: boolean }>();

/** Whether a flag is on. `fallback` counts when it does not exist or cannot be read. */
export async function featureOn(key: string, fallback: boolean): Promise<boolean> {
  const known = cache.get(key);
  if (known && Date.now() - known.at < TTL_MS) return known.on;
  const { data, error } = await adminClient().from("feature_flags").select("enabled").eq("key", key).maybeSingle();
  if (error) {
    console.warn(`[featureFlags] ${key} could not be read`, error.message);
    return known?.on ?? fallback;
  }
  const on = data?.enabled ?? fallback;
  cache.set(key, { at: Date.now(), on });
  return on;
}

/** Answer to send while AI is paused, or null. `ownFlag` switches off a single feature. */
export async function aiPaused(corsHeaders: Record<string, string>, ownFlag?: string): Promise<Response | null> {
  const [killed, enabled] = await Promise.all([
    featureOn("ai_global_kill", false),
    ownFlag ? featureOn(ownFlag, true) : true,
  ]);
  if (!killed && enabled) return null;
  return new Response(
    JSON.stringify({ error: "AI_PAUSED", message: "AI features are paused right now. Please try again later." }),
    { status: 423, headers: { ...corsHeaders, "Content-Type": "application/json" } },
  );
}
