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

const FN = "explain-chart";
const DEFAULT_MODEL = "google/gemini-3.1-flash-lite";
const COST = 1;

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
  const MODEL = (await getApiSetting("MODEL_EXPLAIN_CHART")) || DEFAULT_MODEL;

  // 1) Authenticate
  const auth = await authenticateRequest(req, corsHeaders);
  if (!auth.userId || auth.error) {
    recordAbuse({ ...fpToAbuse(fp), eventType: "auth_fail", functionName: FN });
    return auth.error!;
  }
  const userId = auth.userId;

  // 2) Rate limits
  const paused = await aiPaused(corsHeaders, "explain_chart_enabled");
  if (paused) return paused;
  const blocked = await enforceLimits([
    { scope: `user:${FN}`, key: userId,             max: 20, windowSeconds: 60 },
    { scope: `user:${FN}:burst`, key: userId,       max: 5,  windowSeconds: 10 },
    ...(fp.ipHash ? [{ scope: `ip:${FN}`, key: fp.ipHash, max: 100, windowSeconds: 3600 }] : []),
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
      recordAbuse({ ...fpToAbuse(fp), userId, eventType: "invalid_payload", functionName: FN });
      return jsonResponse({ error: "Invalid body" }, 400);
    }
    const { symbol, mode, indicators, timeframe, dateContext } = body as any;
    if (!symbol || typeof symbol !== "string" || symbol.length > 64) {
      return jsonResponse({ error: "Invalid symbol" }, 400);
    }
    const safeTimeframe = typeof timeframe === "string" && timeframe.length <= 8 ? timeframe : null;
    const safeDate = typeof dateContext === "string" && /^\d{4}-\d{2}-\d{2}$/.test(dateContext) ? dateContext : null;

    // 3) Pre-check credits (do NOT deduct yet)
    const pre = await precheckBalance(userId, COST);
    if (!pre.ok) {
      logAiUsage({ user_id: userId, function_name: FN, model: MODEL, status: "credits_exhausted",
        latency_ms: Date.now() - startedAt, request_id: requestId, ...fpToLog(fp) });
      return jsonResponse({ error: "INSUFFICIENT_CREDITS", credits: pre.total }, 402);
    }

    // 4) Daily token cap (rough estimate)
    const quota = await checkDailyTokenQuota(userId, 800);
    if (!quota.allowed) {
      recordAbuse({ ...fpToAbuse(fp), userId, eventType: "token_cap_hit", severity: "medium",
        functionName: FN, metadata: quota });
      return jsonResponse({ error: "DAILY_AI_LIMIT_REACHED" }, 429);
    }

    const LOVABLE_API_KEY = await getApiSetting("LOVABLE_API_KEY");
    const AI_GATEWAY_BASE = await getAiGatewayBase();
    if (!LOVABLE_API_KEY) return jsonResponse({ error: "AI service not configured" }, 503);

    // Plan tier → model + prompt depth. Free keeps the existing default.
    const tierCfg = await getAiTierForUser(userId);
    const effectiveModel = tierCfg.model || MODEL;
    const wordCap = tierCfg.tier === 'advanced' ? 600 : tierCfg.tier === 'standard' ? 400 : 200;

    const indicatorContext = indicators
      ? `Current indicators: RSI=${indicators.rsi ?? "N/A"}, MACD=${indicators.macd ?? "N/A"}.`
      : "";

    const tierExtraSections = tierCfg.tier === 'advanced'
      ? `\n**Patterns**\n- name any candlestick/chart pattern visible (1-line each)\n**Higher Timeframe Bias**\n- one line on how the bigger picture frames this view\n**Volatility & Risk**\n- ATR-implied range in one bullet\n**What Would Invalidate This Read**\n- 2-3 short bullets`
      : tierCfg.tier === 'standard'
      ? `\n**Patterns**\n- name any candlestick/chart pattern in 1 bullet each\n**Volatility Note**\n- one bullet on ATR-implied range`
      : '';

    const systemPrompt = `You are a financial educator explaining a chart to a beginner.

FORMAT RULES — follow strictly:
- Output must be SCANNABLE bullet points, NOT paragraphs.
- Start every section with a bold heading wrapped in ** **.
- Under each heading, use 2-4 short bullets prefixed with "- ".
- Each bullet starts with a SHORT key phrase in **bold** (3-6 words), then a dash, then a one-line explanation. Example: "- **Strong uptrend** — price is making higher highs and higher lows on this timeframe."
- No long prose. No multi-sentence bullets. Max 1 line per bullet.
- Total under ${wordCap} words.

CONTENT RULES:
- Use only observational bias language: BULLISH BIAS, BEARISH BIAS, NEUTRAL — never "buy", "sell", "go long", "short", "enter", "exit" as recommendations.
- Never give price predictions, targets, stop losses, entry prices, or any guarantees.
- Never tell the user what to do. Always frame as educational, observational — not financial advice.${tierCfg.promptAddendum}`;

    const tfLabel = safeTimeframe ?? "current";
    const dateLabel = safeDate ?? new Date().toISOString().slice(0, 10);
    const userPrompt = `Explain the chart for ${symbol} (${mode === "stocks" ? "Indian Stock Market" : "Cryptocurrency"}).
Timeframe: ${tfLabel} candles. IST date: ${dateLabel}. ${indicatorContext}
Scope analysis strictly to this timeframe & date.

Use these sections in order, each as bullet points (key phrase — short explanation):

**TL;DR**
- 3 bullets: trend in one phrase, momentum in one phrase, key level in one phrase.

**Current Trend**
- 2-3 bullets on direction and strength on ${tfLabel}.

**Key Observations**
- 2-3 bullets on what stands out today.

**Indicator Insights**
- 2-3 bullets on what momentum indicators suggest.

**Important Levels**
- 2-3 bullets naming intraday support / resistance.${tierExtraSections}

Keep every bullet to ONE short line. No paragraphs.`;

    // 5) Call AI gateway with timeout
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
            { role: "system", content: withWritingQuality(systemPrompt) },
            { role: "user", content: userPrompt },
          ],
          // Minimal reasoning for reasoning-capable models — cuts latency dramatically
          ...((isOpenAi || isGemini3) ? { reasoning: { effort: "minimal" } } : {}),
        }),
        timeoutMs: tierCfg.tier === 'advanced' ? 25000 : 18000,
      });
    } catch (e) {
      const isTimeout = e instanceof TimeoutError;
      logAiUsage({ user_id: userId, function_name: FN, model: MODEL, status: "error",
        latency_ms: Date.now() - startedAt, error: isTimeout ? "timeout" : String(e),
        request_id: requestId, ...fpToLog(fp) });
      recordAbuse({ ...fpToAbuse(fp), userId, eventType: "upstream_error",
        functionName: FN, severity: "low", metadata: { reason: isTimeout ? "timeout" : "fetch_failed" } });
      return jsonResponse({ error: isTimeout ? "AI request timed out" : "AI service unavailable" }, 504);
    }

    if (!response.ok) {
      const status = response.status === 429 ? "rate_limited" : response.status === 402 ? "credits_exhausted" : "error";
      logAiUsage({ user_id: userId, function_name: FN, model: MODEL, status,
        latency_ms: Date.now() - startedAt, error: `gateway ${response.status}`,
        request_id: requestId, upstream_status: response.status, ...fpToLog(fp) });
      if (response.status === 429) return jsonResponse({ error: "AI provider rate limited. Try again." }, 429);
      if (response.status === 402) {
        return jsonResponse({
          error: "AI_CREDITS_EXHAUSTED",
          message: "AI provider credits exhausted. Please contact support.",
          fallback: false,
        }, 200);
      }
      return jsonResponse({ error: "AI service temporarily unavailable" }, 502);
    }

    const data = await response.json();
    const explanation = data?.choices?.[0]?.message?.content;
    const usage = data?.usage || {};

    // 6) Validate response BEFORE consuming
    if (!explanation || typeof explanation !== "string" || explanation.trim().length < 20) {
      logAiUsage({ user_id: userId, function_name: FN, model: MODEL, status: "error",
        latency_ms: Date.now() - startedAt, error: "empty_or_invalid_response",
        request_id: requestId, upstream_status: response.status, ...fpToLog(fp) });
      return jsonResponse({ error: "AI returned no usable response" }, 502);
    }

    // 7) Consume credits AFTER success — idempotent, replay-safe
    const consume = await consumeAfterSuccess(
      userId,
      COST,
      `ai:${FN}`,
      aiIdempotencyKey(FN, userId, requestId),
      { symbol, mode, model: MODEL, request_id: requestId },
    );

    logAiUsage({
      user_id: userId, function_name: FN, model: MODEL, mode: String(mode || ""),
      status: "success", latency_ms: Date.now() - startedAt,
      prompt_tokens: usage.prompt_tokens, completion_tokens: usage.completion_tokens,
      total_tokens: usage.total_tokens, credits_cost: consume.ok ? COST : 0,
      replayed: consume.replayed ?? false,
      request_id: requestId, upstream_status: response.status, metadata: { symbol }, ...fpToLog(fp),
    });

    return new Response(JSON.stringify({
      explanation,
      aiTier: tierCfg.tier,
      aiTierLabel: tierCfg.label,
      credits_remaining: consume.total,
      credits_consumed: consume.ok ? COST : 0,
      request_id: requestId,
    }), { headers: { ...corsHeaders, "Content-Type": "application/json", "X-Ai-Tier": tierCfg.tier } });
  } catch (e) {
    console.error("explain-chart error:", e);
    logAiUsage({ user_id: userId, function_name: FN, model: MODEL, status: "error",
      latency_ms: Date.now() - startedAt, error: e instanceof Error ? e.message : "unknown",
      request_id: requestId, ...fpToLog(fp) });
    return jsonResponse({ error: "Internal error" }, 500);
  }
});

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status, headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}
function fpToLog(fp: { ipHash: string|null; uaHash: string|null; fingerprintHash: string|null; country: string|null }) {
  return {
    ip_hash: fp.ipHash, ua_hash: fp.uaHash, fingerprint_hash: fp.fingerprintHash, country: fp.country,
  };
}
function fpToAbuse(fp: { ipHash: string|null; uaHash: string|null; fingerprintHash: string|null; country: string|null }) {
  return {
    ipHash: fp.ipHash, uaHash: fp.uaHash, fingerprintHash: fp.fingerprintHash, country: fp.country,
  };
}
