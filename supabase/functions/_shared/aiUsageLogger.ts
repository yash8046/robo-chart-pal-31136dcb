// Lightweight fire-and-forget logger for AI usage.
// Inserts into public.ai_usage using the service role key. Never throws.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

export interface AiUsageEvent {
  user_id?: string | null;
  function_name: string;
  model?: string | null;
  mode?: string | null;
  status?: "success" | "error" | "rate_limited" | "credits_exhausted" | "fallback";
  error?: string | null;
  prompt_tokens?: number | null;
  completion_tokens?: number | null;
  total_tokens?: number | null;
  credits_cost?: number | null;
  latency_ms?: number | null;
  metadata?: Record<string, unknown>;
  // Enriched telemetry (Migration 3)
  request_id?: string | null;
  ip_hash?: string | null;
  fingerprint_hash?: string | null;
  ua_hash?: string | null;
  country?: string | null;
  upstream_status?: number | null;
  rate_limit_hit?: boolean | null;
  replayed?: boolean | null;
  cost_estimate_usd?: number | null;
}

let _client: ReturnType<typeof createClient> | null = null;
function client() {
  if (_client) return _client;
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) return null;
  _client = createClient(url, key, { auth: { persistSession: false } });
  return _client;
}

export function logAiUsage(ev: AiUsageEvent): void {
  try {
    const c = client();
    if (!c) return;
    c.from("ai_usage").insert({
      user_id: ev.user_id ?? null,
      function_name: ev.function_name,
      model: ev.model ?? null,
      mode: ev.mode ?? null,
      status: ev.status ?? "success",
      error: ev.error ?? null,
      prompt_tokens: ev.prompt_tokens ?? null,
      completion_tokens: ev.completion_tokens ?? null,
      total_tokens: ev.total_tokens ?? null,
      credits_cost: ev.credits_cost ?? 0,
      latency_ms: ev.latency_ms ?? null,
      metadata: ev.metadata ?? {},
      request_id: ev.request_id ?? null,
      ip_hash: ev.ip_hash ?? null,
      fingerprint_hash: ev.fingerprint_hash ?? null,
      ua_hash: ev.ua_hash ?? null,
      country: ev.country ?? null,
      upstream_status: ev.upstream_status ?? null,
      rate_limit_hit: ev.rate_limit_hit ?? false,
      replayed: ev.replayed ?? false,
      cost_estimate_usd: ev.cost_estimate_usd ?? null,
    }).then(({ error }) => {
      if (error) console.error("[ai_usage] insert failed:", error.message);
    });
  } catch (e) {
    console.error("[ai_usage] logger threw:", e);
  }
}

export async function getUserIdFromAuth(authHeader: string | null): Promise<string | null> {
  if (!authHeader?.startsWith("Bearer ")) return null;
  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  if (!url || !anon) return null;
  try {
    const c = createClient(url, anon, { global: { headers: { Authorization: authHeader } } });
    const { data } = await c.auth.getUser();
    return data?.user?.id ?? null;
  } catch {
    return null;
  }
}
