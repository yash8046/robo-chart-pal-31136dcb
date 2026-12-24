// Pings each integrated third-party API and reports up/down and latency.
// Super admin only. Reads keys from api_settings with the environment as fallback.
import { json, serveAdmin } from "../_shared/auth/adminCaller.ts";
import { getAiGatewayBase, getApiSetting, getBinanceBase, getYahooBase } from "../_shared/apiSettings.ts";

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
};

const RAW_LIMIT = 1500;

/** Error bodies and addresses can echo the key they were called with. */
function redact(text: string, secrets: (string | null | undefined)[]): string {
  let out = text;
  for (const secret of secrets) if (secret && secret.length >= 6) out = out.replaceAll(secret, "[hidden]").replaceAll(encodeURIComponent(secret), "[hidden]");
  return out;
}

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
  /** Values that must never reach the browser. */
  secrets?: (string | null | undefined)[];
  okDetail?: (res: Response, body: string) => string;
}): Promise<CheckResult> {
  const method = opts.method || "GET";
  const hide = (text: string) => redact(text, opts.secrets ?? []);
  const t = performance.now();
  try {
    const res = await fetch(opts.endpoint, { method, signal: AbortSignal.timeout(10_000), ...(opts.init || {}) });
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
      // A working provider's answer can hold customer data, so only errors are shown.
      detail: res.ok ? (opts.okDetail?.(res, body) ?? "OK") : (hide(body).slice(0, 200) || res.statusText),
      raw_body: res.ok ? undefined : hide(body).slice(0, RAW_LIMIT),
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
      detail: hide(String(e?.message || e)).slice(0, 300),
      error_name: e?.name,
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
    secrets: [secret],
    okDetail: () => `Mode: ${id.startsWith("rzp_live") ? "LIVE" : "TEST"}`,
  });
}

async function checkGemini(): Promise<CheckResult> {
  const key = await getApiSetting("GOOGLE_AI_API_KEY");
  if (!key) return skipped("Google Gemini", "ai", "Key not configured");
  return probe({
    name: "Google Gemini", category: "ai",
    endpoint: "https://generativelanguage.googleapis.com/v1beta/models",
    init: { headers: { "x-goog-api-key": key } },
    secrets: [key],
    okDetail: (_, b) => { try { const j = JSON.parse(b); return `${(j.models || []).length} models available`; } catch { return "OK"; } },
  });
}

/** Calls the gateway exactly as the AI features do, including an admin override. */
async function checkAiGateway(): Promise<CheckResult> {
  const [base, key] = await Promise.all([getAiGatewayBase(), getApiSetting("LOVABLE_API_KEY")]);
  if (!key) return skipped("AI Gateway", "ai", "Key not configured");
  return probe({
    name: "AI Gateway", category: "ai",
    endpoint: `${base}/chat/completions`,
    method: "POST",
    init: {
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: "google/gemini-3.1-flash-lite", messages: [{ role: "user", content: "ping" }], max_tokens: 1 }),
    },
    secrets: [key],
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
    secrets: [key],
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
    secrets: [key],
    okDetail: (_, b) => { try { const j = JSON.parse(b); return `${(j.data || []).length} domain(s)`; } catch { return "OK"; } },
  });
}

async function checkYahoo(): Promise<CheckResult> {
  return probe({
    name: "Equity market data", category: "market",
    endpoint: `${await getYahooBase()}/v8/finance/chart/AAPL?range=1d&interval=1d`,
    init: { headers: { "User-Agent": "Mozilla/5.0" } },
    okDetail: () => "Chart endpoint reachable",
  });
}

async function checkBinance(): Promise<CheckResult> {
  return probe({
    name: "Crypto market data", category: "market",
    endpoint: `${await getBinanceBase()}/api/v3/ping`,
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
    };
  } catch (e: any) {
    return { name: "Firebase (FCM)", category: "push", status: "fail", latency_ms: 0, detail: "Invalid JSON", error_name: e?.name };
  }
}

serveAdmin("admin-api-health", "super_admin", async () => {
  const checks = await Promise.all([
    checkRazorpay(), checkAiGateway(), checkGemini(), checkOpenAI(),
    checkResend(), checkYahoo(), checkBinance(), checkFirebase(),
  ]);
  return json({ checks, generated_at: new Date().toISOString() });
});
