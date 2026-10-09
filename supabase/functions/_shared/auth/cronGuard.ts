// _shared/auth/cronGuard.ts
// Gate for scheduler-only / backend-only jobs. Accepts either:
//   1. the project service-role key (Authorization: Bearer … or apikey), or
//   2. an `x-cron-secret` header matching api_settings.cron_secret
//      (the value pg_cron reads via public.get_cron_secret()).
// Anything else — anonymous callers and ordinary signed-in users — is rejected.
import { createClient } from "npm:@supabase/supabase-js@2";

let cachedSecret: { value: string | null; at: number } | null = null;
const SECRET_TTL_MS = 5 * 60 * 1000;

async function loadCronSecret(): Promise<string | null> {
  if (cachedSecret && Date.now() - cachedSecret.at < SECRET_TTL_MS) return cachedSecret.value;
  const url = Deno.env.get("SUPABASE_URL")!;
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const admin = createClient(url, key, { auth: { persistSession: false } });
  const { data, error } = await admin.from("api_settings").select("value").eq("key", "cron_secret").maybeSingle();
  if (error) {
    console.error("[cronGuard] cron secret lookup failed", error.message);
    return null; // fail closed; do not cache failures
  }
  const value = typeof data?.value === "string" && data.value.length >= 16 ? data.value : null;
  cachedSecret = { value, at: Date.now() };
  return value;
}

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Returns true when the request comes from the scheduler or a service-role backend. */
export async function isTrustedJobCaller(req: Request): Promise<boolean> {
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const bearer = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  const apikey = (req.headers.get("apikey") ?? "").trim();
  if (serviceKey && ((bearer && safeEqual(bearer, serviceKey)) || (apikey && safeEqual(apikey, serviceKey)))) {
    return true;
  }
  const provided = (req.headers.get("x-cron-secret") ?? "").trim();
  if (!provided) return false;
  const expected = await loadCronSecret();
  return !!expected && safeEqual(provided, expected);
}

/** Returns a 401 Response for untrusted callers, or null when the caller is trusted. */
export async function rejectUntrustedJobCaller(
  req: Request,
  headers: Record<string, string>,
): Promise<Response | null> {
  if (await isTrustedJobCaller(req)) return null;
  return new Response(JSON.stringify({ error: "Unauthorized" }), {
    status: 401,
    headers: { ...headers, "Content-Type": "application/json" },
  });
}
