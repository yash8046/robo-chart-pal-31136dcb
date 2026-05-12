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
    // Fire and forget; don't await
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
