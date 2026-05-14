// Pings each integrated third-party API and reports up/down + latency.
// Super-admin only. Reads keys from api_settings (DB) with env fallback.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { getApiSetting } from "../_shared/apiSettings.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

type CheckResult = {
  name: string;
  category: string;
  status: "ok" | "fail" | "skipped";
  latency_ms: number;
  http_status?: number;
  detail?: string;
};

async function timed<T>(fn: () => Promise<T>): Promise<{ value: T; ms: number }> {
  const t = performance.now();
  const value = await fn();
  return { value, ms: Math.round(performance.now() - t) };
}

async function checkRazorpay(): Promise<CheckResult> {
  const id = await getApiSetting("RAZORPAY_KEY_ID");
  const secret = await getApiSetting("RAZORPAY_KEY_SECRET");
  if (!id || !secret) return { name: "Razorpay", category: "razorpay", status: "skipped", latency_ms: 0, detail: "Keys not configured" };
  try {
    const { value: res, ms } = await timed(() =>
      fetch("https://api.razorpay.com/v1/payments?count=1", {
        headers: { Authorization: `Basic ${btoa(`${id}:${secret}`)}` },
      })
    );
    return {
      name: "Razorpay", category: "razorpay",
      status: res.ok ? "ok" : "fail",
      latency_ms: ms, http_status: res.status,
      detail: res.ok ? `Mode: ${id.startsWith("rzp_live") ? "LIVE" : "TEST"}` : await res.text().then(t => t.slice(0, 120)),
    };
  } catch (e) {
    return { name: "Razorpay", category: "razorpay", status: "fail", latency_ms: 0, detail: String(e).slice(0, 200) };
  }
}

async function checkGemini(): Promise<CheckResult> {
  const key = await getApiSetting("GOOGLE_AI_API_KEY");
  if (!key) return { name: "Google Gemini", category: "ai", status: "skipped", latency_ms: 0, detail: "Key not configured" };
  try {
    const { value: res, ms } = await timed(() =>
      fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(key)}`)
    );
    return {
      name: "Google Gemini", category: "ai",
      status: res.ok ? "ok" : "fail",
      latency_ms: ms, http_status: res.status,
      detail: res.ok ? "Models endpoint reachable" : (await res.text()).slice(0, 120),
    };
  } catch (e) {
    return { name: "Google Gemini", category: "ai", status: "fail", latency_ms: 0, detail: String(e).slice(0, 200) };
  }
}

async function checkLovableAI(): Promise<CheckResult> {
  const key = await getApiSetting("LOVABLE_API_KEY");
  if (!key) return { name: "Lovable AI Gateway", category: "ai", status: "skipped", latency_ms: 0, detail: "Key not configured" };
  try {
    const { value: res, ms } = await timed(() =>
      fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({ model: "google/gemini-2.5-flash-lite", messages: [{ role: "user", content: "ping" }], max_tokens: 1 }),
      })
    );
    return {
      name: "Lovable AI Gateway", category: "ai",
      status: res.ok ? "ok" : "fail",
      latency_ms: ms, http_status: res.status,
      detail: res.ok ? "Chat endpoint reachable" : (await res.text()).slice(0, 120),
    };
  } catch (e) {
    return { name: "Lovable AI Gateway", category: "ai", status: "fail", latency_ms: 0, detail: String(e).slice(0, 200) };
  }
}

async function checkOpenAI(): Promise<CheckResult> {
  const key = await getApiSetting("OPENAI_API_KEY");
  if (!key) return { name: "OpenAI", category: "ai", status: "skipped", latency_ms: 0, detail: "Key not configured" };
  try {
    const { value: res, ms } = await timed(() =>
      fetch("https://api.openai.com/v1/models", { headers: { Authorization: `Bearer ${key}` } })
    );
    return {
      name: "OpenAI", category: "ai",
      status: res.ok ? "ok" : "fail",
      latency_ms: ms, http_status: res.status,
    };
  } catch (e) {
    return { name: "OpenAI", category: "ai", status: "fail", latency_ms: 0, detail: String(e).slice(0, 200) };
  }
}

async function checkResend(): Promise<CheckResult> {
  const key = await getApiSetting("RESEND_API_KEY");
  if (!key) return { name: "Resend", category: "email", status: "skipped", latency_ms: 0, detail: "Key not configured" };
  try {
    const { value: res, ms } = await timed(() =>
      fetch("https://api.resend.com/domains", { headers: { Authorization: `Bearer ${key}` } })
    );
    return {
      name: "Resend", category: "email",
      status: res.ok ? "ok" : "fail",
      latency_ms: ms, http_status: res.status,
    };
  } catch (e) {
    return { name: "Resend", category: "email", status: "fail", latency_ms: 0, detail: String(e).slice(0, 200) };
  }
}

async function checkYahoo(): Promise<CheckResult> {
  try {
    const { value: res, ms } = await timed(() =>
      fetch("https://query1.finance.yahoo.com/v8/finance/chart/AAPL?range=1d&interval=1d", {
        headers: { "User-Agent": "Mozilla/5.0" },
      })
    );
    return {
      name: "Yahoo Finance", category: "market",
      status: res.ok ? "ok" : "fail",
      latency_ms: ms, http_status: res.status,
    };
  } catch (e) {
    return { name: "Yahoo Finance", category: "market", status: "fail", latency_ms: 0, detail: String(e).slice(0, 200) };
  }
}

async function checkBinance(): Promise<CheckResult> {
  try {
    const { value: res, ms } = await timed(() => fetch("https://api.binance.com/api/v3/ping"));
    return {
      name: "Binance", category: "market",
      status: res.ok ? "ok" : "fail",
      latency_ms: ms, http_status: res.status,
    };
  } catch (e) {
    return { name: "Binance", category: "market", status: "fail", latency_ms: 0, detail: String(e).slice(0, 200) };
  }
}

async function checkFirebase(): Promise<CheckResult> {
  const json = await getApiSetting("FIREBASE_SERVICE_ACCOUNT_JSON");
  if (!json) return { name: "Firebase (FCM)", category: "push", status: "skipped", latency_ms: 0, detail: "Service account not configured" };
  try {
    const parsed = JSON.parse(json);
    return {
      name: "Firebase (FCM)", category: "push",
      status: parsed.client_email && parsed.private_key ? "ok" : "fail",
      latency_ms: 0,
      detail: parsed.project_id ? `Project: ${parsed.project_id}` : "Missing project_id",
    };
  } catch {
    return { name: "Firebase (FCM)", category: "push", status: "fail", latency_ms: 0, detail: "Invalid JSON" };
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
