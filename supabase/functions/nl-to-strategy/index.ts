// NL → StrategyDefinition generator backed by Lovable AI (Gemini).
// Strict JSON-schema output, conservative safety: no live-execution hints,
// no advice — pure backtestable rule synthesis.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { enforceVersionGate } from "../_shared/versionGate.ts";
import { logAiUsage } from "../_shared/aiUsageLogger.ts";
import {
  authenticateRequest,
  getClientFingerprint,
  enforceLimits,
  recordAbuse,
  fetchWithTimeout,
  TimeoutError,
  newRequestId,
  checkDailyTokenQuota,
} from "../_shared/edgeGuard.ts";
import { precheckBalance, consumeAfterSuccess, aiIdempotencyKey } from "../_shared/aiCredits.ts";
import { getAiGatewayBase, getApiSetting } from "../_shared/apiSettings.ts";
import { getAiTierForUser } from "../_shared/aiTier.ts";
import { withWritingQuality } from "../_shared/ai/writingQuality.ts";
import { aiPaused } from "../_shared/featureFlags.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const FN = "nl-to-strategy";
const DEFAULT_MODEL = "google/gemini-3.1-flash-lite";
const COST = 2;

// Hard caps — anything outside is clamped to a safe default so a bad LLM
// response can never produce a destructive/unrunnable strategy.
const ALLOWED_INDICATORS = ["EMA", "SMA", "RSI", "MACD", "BollingerBands", "ATR"] as const;
const ALLOWED_SOURCES = [
  "price", "ema1", "ema2", "sma1", "sma2",
  "rsi", "macd_line", "macd_signal", "macd_histogram",
  "bb_upper", "bb_lower", "bb_middle",
  "value",
] as const;
const ALLOWED_OPERATORS = [">", "<", "crosses_above", "crosses_below"] as const;
const ALLOWED_MARKETS = ["crypto", "stocks", "forex"] as const;

type Cond = {
  id: string;
  left: typeof ALLOWED_SOURCES[number];
  operator: typeof ALLOWED_OPERATORS[number];
  right: typeof ALLOWED_SOURCES[number];
  rightValue?: number;
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status, headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}
function fpToLog(fp: { ipHash: string|null; uaHash: string|null; fingerprintHash: string|null; country: string|null }) {
  return { ip_hash: fp.ipHash, ua_hash: fp.uaHash, fingerprint_hash: fp.fingerprintHash, country: fp.country };
}
function fpToAbuse(fp: { ipHash: string|null; uaHash: string|null; fingerprintHash: string|null; country: string|null }) {
  return { ipHash: fp.ipHash, uaHash: fp.uaHash, fingerprintHash: fp.fingerprintHash, country: fp.country };
}

function clampNum(n: unknown, min: number, max: number, fallback: number): number {
  const x = Number(n);
  if (!isFinite(x)) return fallback;
  return Math.min(max, Math.max(min, x));
}

function sanitizeCondition(raw: any, idx: number): Cond | null {
  if (!raw || typeof raw !== "object") return null;
  const left = ALLOWED_SOURCES.includes(raw.left) ? raw.left : null;
  const right = ALLOWED_SOURCES.includes(raw.right) ? raw.right : null;
  const operator = ALLOWED_OPERATORS.includes(raw.operator) ? raw.operator : null;
  if (!left || !right || !operator) return null;
  const cond: Cond = {
    id: `c${Date.now().toString(36)}${idx}`,
    left, right, operator,
  };
  if (right === "value") cond.rightValue = clampNum(raw.rightValue, -1e6, 1e6, 50);
  return cond;
}

function sanitizeIndicator(raw: any) {
  if (!raw || typeof raw !== "object") return null;
  const type = ALLOWED_INDICATORS.includes(raw.type) ? raw.type : null;
  if (!type) return null;
  const params: Record<string, number> = {};
  switch (type) {
    case "EMA":
    case "SMA":
    case "RSI":
    case "ATR":
      params.period = clampNum(raw.params?.period, 2, 200, type === "RSI" ? 14 : 20);
      break;
    case "MACD":
      params.fastPeriod = clampNum(raw.params?.fastPeriod, 2, 100, 12);
      params.slowPeriod = clampNum(raw.params?.slowPeriod, 3, 200, 26);
      params.signalPeriod = clampNum(raw.params?.signalPeriod, 2, 100, 9);
      break;
    case "BollingerBands":
      params.period = clampNum(raw.params?.period, 5, 200, 20);
      params.stdDev = clampNum(raw.params?.stdDev, 0.5, 5, 2);
      break;
  }
  return { type, params };
}

function sanitizeStrategy(raw: any, fallbackName: string) {
  const out: any = {
    name: typeof raw?.name === "string" && raw.name.trim() ? raw.name.trim().slice(0, 80) : fallbackName,
    description: typeof raw?.description === "string" ? raw.description.trim().slice(0, 280) : "Generated from prompt",
    market: ALLOWED_MARKETS.includes(raw?.market) ? raw.market : "stocks",
    indicators: Array.isArray(raw?.indicators)
      ? raw.indicators.map(sanitizeIndicator).filter(Boolean).slice(0, 6)
      : [],
    entryConditions: Array.isArray(raw?.entryConditions)
      ? raw.entryConditions.map((c: any, i: number) => sanitizeCondition(c, i)).filter(Boolean).slice(0, 6)
      : [],
    exitConditions: Array.isArray(raw?.exitConditions)
      ? raw.exitConditions.map((c: any, i: number) => sanitizeCondition(c, i + 100)).filter(Boolean).slice(0, 6)
      : [],
    entryLogic: raw?.entryLogic === "OR" ? "OR" : "AND",
    exitLogic: raw?.exitLogic === "OR" ? "OR" : "AND",
    stopLoss: {
      type: raw?.stopLoss?.type === "atr" ? "atr" : "percentage",
      value: clampNum(raw?.stopLoss?.value, 0.1, 50, 2),
    },
    takeProfit: {
      type: raw?.takeProfit?.type === "rr_ratio" ? "rr_ratio" : "percentage",
      value: clampNum(raw?.takeProfit?.value, 0.1, 100, 4),
    },
    initialCapital: clampNum(raw?.initialCapital, 1000, 10_000_000, 100_000),
    positionSizePct: clampNum(raw?.positionSizePct, 1, 100, 20),
    commissionPct: clampNum(raw?.commissionPct, 0, 1, 0.001),
    slippagePct: clampNum(raw?.slippagePct, 0, 0.05, 0.0005),
  };
  if (out.entryConditions.length === 0) {
    out.entryConditions = [{ id: "c_default_entry", left: "price", operator: ">", right: "sma1" }];
    if (!out.indicators.some((i: any) => i.type === "SMA")) {
      out.indicators.unshift({ type: "SMA", params: { period: 20 } });
    }
  }
  return out;
}

const SYSTEM_PROMPT = `You convert a trader's natural-language idea into a strict JSON strategy that a backtest engine can execute. You DO NOT give advice — you only translate the user's described rules into the schema.

Output MUST be a single JSON object, no markdown, no commentary, matching this exact shape:
{
  "name": string,
  "description": string,
  "market": "stocks" | "crypto" | "forex",
  "indicators": Array<{ "type": "EMA"|"SMA"|"RSI"|"MACD"|"BollingerBands"|"ATR", "params": Record<string, number> }>,
  "entryConditions": Array<{ "left": Source, "operator": "<"|">"|"crosses_above"|"crosses_below", "right": Source, "rightValue"?: number }>,
  "exitConditions":  Array<{ "left": Source, "operator": "<"|">"|"crosses_above"|"crosses_below", "right": Source, "rightValue"?: number }>,
  "entryLogic": "AND" | "OR",
  "exitLogic":  "AND" | "OR",
  "stopLoss":   { "type": "percentage"|"atr",       "value": number },
  "takeProfit": { "type": "percentage"|"rr_ratio",  "value": number },
  "initialCapital": number, "positionSizePct": number, "commissionPct": number, "slippagePct": number
}

Source = "price" | "ema1" | "ema2" | "sma1" | "sma2" | "rsi" | "macd_line" | "macd_signal" | "macd_histogram" | "bb_upper" | "bb_lower" | "bb_middle" | "value"

RULES:
- Only use indicators, sources, operators from the schema above. Never invent new ones.
- When you add an EMA/SMA, the *first* EMA in indicators[] maps to source "ema1", the second to "ema2" (same for SMA).
- For RSI thresholds, use right="value" with rightValue (e.g. RSI < 30 → { left:"rsi", operator:"<", right:"value", rightValue:30 }).
- Keep indicators ≤ 4, conditions ≤ 4 per side.
- positionSizePct 5–50, commissionPct ≤ 0.005, slippagePct ≤ 0.005, stopLoss.value 0.5–10, takeProfit.value 0.5–20.
- Output ONLY the JSON object. No prose.`;

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  // Zero-trust update gate (server-side enforcement)
  try {
    const _gateAdmin = (await import("https://esm.sh/@supabase/supabase-js@2.45.4")).createClient(
      Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
      { auth: { persistSession: false } });
    const _blocked = await enforceVersionGate(req, _gateAdmin as any);
    if (_blocked) return _blocked;
  } catch { /* never block on gate errors */ }

  const startedAt = Date.now();
  const requestId = newRequestId();
  const fp = await getClientFingerprint(req);
  const MODEL = (await getApiSetting("MODEL_NL_TO_STRATEGY")) || DEFAULT_MODEL;

  const auth = await authenticateRequest(req, corsHeaders);
  if (!auth.userId || auth.error) {
    recordAbuse({ ...fpToAbuse(fp), eventType: "auth_fail", functionName: FN });
    return auth.error!;
  }
  const userId = auth.userId;

  const paused = await aiPaused(corsHeaders);
  if (paused) return paused;
  const blocked = await enforceLimits([
    { scope: `user:${FN}`, key: userId, max: 12, windowSeconds: 60 },
    { scope: `user:${FN}:burst`, key: userId, max: 3, windowSeconds: 10 },
    ...(fp.ipHash ? [{ scope: `ip:${FN}`, key: fp.ipHash, max: 60, windowSeconds: 3600 }] : []),
  ]);
  if (blocked) {
    recordAbuse({ ...fpToAbuse(fp), userId, eventType: "rate_limit_hit", severity: "medium",
      functionName: FN, metadata: { scope: blocked.blocked.scope, ...blocked.result } });
    logAiUsage({ user_id: userId, function_name: FN, model: MODEL, status: "rate_limited",
      latency_ms: Date.now() - startedAt, request_id: requestId, rate_limit_hit: true, ...fpToLog(fp) });
    return jsonResponse({ error: "Rate limited. Try again in a moment." }, 429);
  }

  try {
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return jsonResponse({ error: "Invalid body" }, 400);
    }
    const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
    const market = ALLOWED_MARKETS.includes(body.market) ? body.market : "stocks";
    if (prompt.length < 8 || prompt.length > 800) {
      return jsonResponse({ error: "Prompt must be between 8 and 800 characters." }, 400);
    }

    const pre = await precheckBalance(userId, COST);
    if (!pre.ok) {
      logAiUsage({ user_id: userId, function_name: FN, model: MODEL, status: "credits_exhausted",
        latency_ms: Date.now() - startedAt, request_id: requestId, ...fpToLog(fp) });
      return jsonResponse({ error: "INSUFFICIENT_CREDITS", credits: pre.total }, 402);
    }

    const quota = await checkDailyTokenQuota(userId, 1200);
    if (!quota.allowed) {
      recordAbuse({ ...fpToAbuse(fp), userId, eventType: "token_cap_hit", severity: "medium",
        functionName: FN, metadata: quota });
      return jsonResponse({ error: "DAILY_AI_LIMIT_REACHED" }, 429);
    }

    const LOVABLE_API_KEY = await getApiSetting("LOVABLE_API_KEY");
    const AI_GATEWAY_BASE = await getAiGatewayBase();
    if (!LOVABLE_API_KEY) return jsonResponse({ error: "AI service not configured" }, 503);

    const tierCfg = await getAiTierForUser(userId);
    const effectiveModel = tierCfg.model || MODEL;

    const userPrompt = `Default market: ${market}.

User's strategy idea:
"""
${prompt}
"""

Return the JSON strategy now.`;

    let response: Response;
    try {
      const isOpenAi = effectiveModel.startsWith("openai/");
      const isGemini3 = effectiveModel.startsWith("google/gemini-3");
      response = await fetchWithTimeout(`${AI_GATEWAY_BASE}/chat/completions`, {
        method: "POST",
        headers: { Authorization: `Bearer ${LOVABLE_API_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          model: effectiveModel,
          messages: [
            { role: "system", content: withWritingQuality(SYSTEM_PROMPT, 'strategy') },
            { role: "user", content: userPrompt },
          ],
          response_format: { type: "json_object" },
          ...((isOpenAi || isGemini3) ? { reasoning: { effort: "minimal" } } : {}),
        }),
        timeoutMs: 22000,
      });
    } catch (e) {
      const isTimeout = e instanceof TimeoutError;
      logAiUsage({ user_id: userId, function_name: FN, model: MODEL, status: "error",
        latency_ms: Date.now() - startedAt, error: isTimeout ? "timeout" : String(e),
        request_id: requestId, ...fpToLog(fp) });
      return jsonResponse({ error: isTimeout ? "AI request timed out" : "AI service unavailable" }, 504);
    }

    if (!response.ok) {
      const status = response.status === 429 ? "rate_limited" : response.status === 402 ? "credits_exhausted" : "error";
      logAiUsage({ user_id: userId, function_name: FN, model: MODEL, status,
        latency_ms: Date.now() - startedAt, error: `gateway ${response.status}`,
        request_id: requestId, upstream_status: response.status, ...fpToLog(fp) });
      if (response.status === 429) return jsonResponse({ error: "AI provider rate limited. Try again." }, 429);
      if (response.status === 402) {
        return jsonResponse({ error: "AI_CREDITS_EXHAUSTED", message: "AI provider credits exhausted." }, 200);
      }
      return jsonResponse({ error: "AI service temporarily unavailable" }, 502);
    }

    const data = await response.json();
    const raw = data?.choices?.[0]?.message?.content;
    const usage = data?.usage || {};
    if (!raw || typeof raw !== "string") {
      return jsonResponse({ error: "AI returned no usable response" }, 502);
    }

    let parsed: any;
    try { parsed = JSON.parse(raw); }
    catch {
      // Try to extract first JSON block as a fallback
      const m = raw.match(/\{[\s\S]*\}/);
      if (m) { try { parsed = JSON.parse(m[0]); } catch { /* ignore */ } }
    }
    if (!parsed || typeof parsed !== "object") {
      return jsonResponse({ error: "AI did not return valid JSON" }, 502);
    }

    const fallbackName = prompt.slice(0, 40).replace(/\s+/g, " ").trim() || "AI Strategy";
    const strategy = sanitizeStrategy({ ...parsed, market: parsed.market || market }, fallbackName);

    const consume = await consumeAfterSuccess(
      userId, COST, `ai:${FN}`,
      aiIdempotencyKey(FN, userId, requestId),
      { prompt_len: prompt.length, model: MODEL, request_id: requestId },
    );

    logAiUsage({
      user_id: userId, function_name: FN, model: MODEL,
      status: "success", latency_ms: Date.now() - startedAt,
      prompt_tokens: usage.prompt_tokens, completion_tokens: usage.completion_tokens,
      total_tokens: usage.total_tokens, credits_cost: consume.ok ? COST : 0,
      replayed: consume.replayed ?? false,
      request_id: requestId, upstream_status: response.status,
      metadata: { name: strategy.name, market: strategy.market }, ...fpToLog(fp),
    });

    return new Response(JSON.stringify({
      strategy,
      aiTier: tierCfg.tier,
      credits_remaining: consume.total,
      credits_consumed: consume.ok ? COST : 0,
      request_id: requestId,
    }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (e) {
    console.error("nl-to-strategy error:", e);
    logAiUsage({ user_id: userId, function_name: FN, model: MODEL, status: "error",
      latency_ms: Date.now() - startedAt, error: e instanceof Error ? e.message : "unknown",
      request_id: requestId, ...fpToLog(fp) });
    return jsonResponse({ error: "Internal error" }, 500);
  }
});
