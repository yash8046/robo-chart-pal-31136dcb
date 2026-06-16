// Pings each integrated third-party API and reports up/down + latency + raw body.
// Super-admin only. Reads keys from api_settings (DB) with env fallback.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { getApiSetting } from "../_shared/apiSettings.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-app-version, x-app-build, x-app-platform, x-app-env",
};

type CheckResult = {
  name: string;
  category: string;
  status: "ok" | "fail" | "skipped";
  latency_ms: number;
  http_status?: number;
  endpoint?: string;
  method?: string;
  detail?: string;
  raw_body?: string;
  response_headers?: Record<string, string>;
  error_name?: string;
  error_stack?: string;
};

const RAW_LIMIT = 1500;

function pickHeaders(h: Headers): Record<string, string> {
  const keep = ["content-type", "content-length", "x-request-id", "x-ratelimit-remaining", "x-ratelimit-limit", "retry-after", "server", "date"];
  const out: Record<string, string> = {};
  for (const k of keep) {
    const v = h.get(k);
    if (v) out[k] = v;
  }
  return out;
}

async function probe(opts: {
  name: string;
  category: string;
  endpoint: string;
  method?: string;
  init?: RequestInit;
  okDetail?: (res: Response, body: string) => string;
}): Promise<CheckResult> {
  const method = opts.method || "GET";
  const t = performance.now();
  try {
    const res = await fetch(opts.endpoint, { method, ...(opts.init || {}) });
    const body = await res.text().catch(() => "");
    const ms = Math.round(performance.now() - t);
    return {
      name: opts.name,
      category: opts.category,
      status: res.ok ? "ok" : "fail",
      latency_ms: ms,
      http_status: res.status,
      endpoint: opts.endpoint,
      method,
      detail: res.ok && opts.okDetail ? opts.okDetail(res, body) : (body.slice(0, 200) || res.statusText),
      raw_body: body.slice(0, RAW_LIMIT),
      response_headers: pickHeaders(res.headers),
    };
  } catch (e: any) {
    return {
      name: opts.name,
      category: opts.category,
      status: "fail",
      latency_ms: Math.round(performance.now() - t),
      endpoint: opts.endpoint,
      method,
      detail: String(e?.message || e).slice(0, 300),
      error_name: e?.name,
      error_stack: String(e?.stack || "").slice(0, RAW_LIMIT),
    };
  }
}

const skipped = (name: string, category: string, detail: string): CheckResult =>
  ({ name, category, status: "skipped", latency_ms: 0, detail });

async function checkRazorpay(): Promise<CheckResult> {
  const id = await getApiSetting("RAZORPAY_KEY_ID");
  const secret = await getApiSetting("RAZORPAY_KEY_SECRET");
  if (!id || !secret) return skipped("Razorpay", "razorpay", "Keys not configured");
  return probe({
    name: "Razorpay", category: "razorpay",
    endpoint: "https://api.razorpay.com/v1/payments?count=1",
    init: { headers: { Authorization: `Basic ${btoa(`${id}:${secret}`)}` } },
    okDetail: () => `Mode: ${id.startsWith("rzp_live") ? "LIVE" : "TEST"}`,
  });
}

async function checkGemini(): Promise<CheckResult> {
  const key = await getApiSetting("GOOGLE_AI_API_KEY");
  if (!key) return skipped("Google Gemini", "ai", "Key not configured");
  return probe({
    name: "Google Gemini", category: "ai",
    endpoint: `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(key)}`,
    okDetail: (_, b) => { try { const j = JSON.parse(b); return `${(j.models || []).length} models available`; } catch { return "OK"; } },
  });
}

async function checkLovableAI(): Promise<CheckResult> {
  const key = await getApiSetting("LOVABLE_API_KEY");
  if (!key) return skipped("Lovable AI Gateway", "ai", "Key not configured");
  return probe({
    name: "Lovable AI Gateway", category: "ai",
    endpoint: "https://ai.gateway.lovable.dev/v1/chat/completions",
    method: "POST",
    init: {
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: "google/gemini-2.5-flash-lite", messages: [{ role: "user", content: "ping" }], max_tokens: 1 }),
    },
    okDetail: () => "Chat endpoint reachable",
  });
}

async function checkOpenAI(): Promise<CheckResult> {
  const key = await getApiSetting("OPENAI_API_KEY");
  if (!key) return skipped("OpenAI", "ai", "Key not configured");
  return probe({
    name: "OpenAI", category: "ai",
    endpoint: "https://api.openai.com/v1/models",
    init: { headers: { Authorization: `Bearer ${key}` } },
    okDetail: (_, b) => { try { const j = JSON.parse(b); return `${(j.data || []).length} models`; } catch { return "OK"; } },
  });
}

async function checkResend(): Promise<CheckResult> {
  const key = await getApiSetting("RESEND_API_KEY");
  if (!key) return skipped("Resend", "email", "Key not configured");
  return probe({
    name: "Resend", category: "email",
    endpoint: "https://api.resend.com/domains",
    init: { headers: { Authorization: `Bearer ${key}` } },
    okDetail: (_, b) => { try { const j = JSON.parse(b); return `${(j.data || []).length} domain(s)`; } catch { return "OK"; } },
  });
}

async function checkYahoo(): Promise<CheckResult> {
  return probe({
    name: "Yahoo Finance", category: "market",
    endpoint: "https://query1.finance.yahoo.com/v8/finance/chart/AAPL?range=1d&interval=1d",
    init: { headers: { "User-Agent": "Mozilla/5.0" } },
    okDetail: () => "Chart endpoint reachable",
  });
}

async function checkBinance(): Promise<CheckResult> {
  return probe({
    name: "Binance", category: "market",
    endpoint: "https://api.binance.com/api/v3/ping",
    okDetail: () => "Ping OK",
  });
}

async function checkFirebase(): Promise<CheckResult> {
  const json = await getApiSetting("FIREBASE_SERVICE_ACCOUNT_JSON");
  if (!json) return skipped("Firebase (FCM)", "push", "Service account not configured");
  try {
    const parsed = JSON.parse(json);
    const ok = !!(parsed.client_email && parsed.private_key && parsed.project_id);
    return {
      name: "Firebase (FCM)", category: "push",
      status: ok ? "ok" : "fail",
      latency_ms: 0,
      detail: ok ? `Project: ${parsed.project_id}` : "Missing client_email / private_key / project_id",
      raw_body: JSON.stringify({
        type: parsed.type,
        project_id: parsed.project_id,
        client_email: parsed.client_email,
        private_key_id: parsed.private_key_id,
        private_key: parsed.private_key ? `[${parsed.private_key.length} chars]` : null,
      }, null, 2),
    };
  } catch (e: any) {
    return { name: "Firebase (FCM)", category: "push", status: "fail", latency_ms: 0, detail: "Invalid JSON", error_name: e?.name, error_stack: String(e?.stack || "").slice(0, RAW_LIMIT) };
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: req.headers.get("Authorization") || "" } },
    });
    const { data: userData } = await userClient.auth.getUser();
    if (!userData.user) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }
    const admin = createClient(supabaseUrl, serviceKey);
    const { data: banned } = await admin.rpc("is_user_banned", { _user_id: userData.user.id });
    if (banned === true) {
      return new Response(JSON.stringify({ error: "Account suspended", code: "account_banned" }), { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }
    const { data: roleRow } = await admin
      .from("user_roles").select("role")
      .eq("user_id", userData.user.id).eq("role", "super_admin").maybeSingle();
    if (!roleRow) {
      return new Response(JSON.stringify({ error: "Forbidden" }), { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    const checks = await Promise.all([
      checkRazorpay(), checkLovableAI(), checkGemini(), checkOpenAI(),
      checkResend(), checkYahoo(), checkBinance(), checkFirebase(),
    ]);

    return new Response(JSON.stringify({ checks, generated_at: new Date().toISOString() }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    return new Response(JSON.stringify({ error: String(e) }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }
});
