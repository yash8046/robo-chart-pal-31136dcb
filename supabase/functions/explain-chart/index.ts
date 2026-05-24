import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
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
import { getApiSetting } from "../_shared/apiSettings.ts";
import { getAiTierForUser } from "../_shared/aiTier.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const FN = "explain-chart";
const DEFAULT_MODEL = "google/gemini-3-flash-preview";
const COST = 1;

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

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

    const LOVABLE_API_KEY = Deno.env.get("LOVABLE_API_KEY");
    if (!LOVABLE_API_KEY) return jsonResponse({ error: "AI service not configured" }, 503);

    // Plan tier → model + prompt depth. Free keeps the existing default.
    const tierCfg = await getAiTierForUser(userId);
    const effectiveModel = tierCfg.model || MODEL;
    const wordCap = tierCfg.tier === 'advanced' ? 600 : tierCfg.tier === 'standard' ? 400 : 200;

    const indicatorContext = indicators
      ? `Current indicators: RSI=${indicators.rsi ?? "N/A"}, MACD=${indicators.macd ?? "N/A"}.`
      : "";

    const tierExtraSections = tierCfg.tier === 'advanced'
      ? `\n5. Pattern Recognition — explicitly name any candlestick or chart patterns suggested by the indicator state\n6. Multi-Timeframe Context — how the higher timeframe bias likely interacts\n7. Volatility & Risk Envelope — describe current ATR-implied range\n8. Watch-list — 3 specific things that would invalidate the read`
      : tierCfg.tier === 'standard'
      ? `\n5. Pattern Recognition — name any candlestick or chart patterns suggested\n6. Volatility note — describe current ATR-implied range`
      : '';

    const systemPrompt = `You are a financial educator explaining chart patterns to beginners.
You must:
- Explain what the chart is showing in plain, simple English
- Describe the current trend (bullish, bearish, or sideways)
- Explain any notable patterns visible
- Describe what key indicators suggest about momentum
- Mention support and resistance concepts if relevant
- Keep it under ${wordCap} words
- Use sections with clear headings
- NEVER give buy/sell advice or price predictions
- NEVER say "buy now", "sell immediately", or "guaranteed"
- Always remind this is educational, not financial advice

Format with ** for headings and clear paragraphs separated by double newlines.${tierCfg.promptAddendum}`;

    const tfLabel = safeTimeframe ?? "current";
    const dateLabel = safeDate ?? new Date().toISOString().slice(0, 10);
    const userPrompt = `Explain the current chart for ${symbol} (${mode === "stocks" ? "Indian Stock Market" : "Cryptocurrency"}).
Timeframe in view: ${tfLabel} candles. Trading day in IST: ${dateLabel}.
Scope your entire analysis to this specific date and timeframe — do not reference older periods or broader history unless directly relevant to today's ${tfLabel} structure. ${indicatorContext}

Provide a beginner-friendly explanation covering:
1. Current Trend - What direction is the price moving on the ${tfLabel} chart today (${dateLabel})?
2. Key Observations - What stands out on this ${tfLabel} chart for today?
3. Indicator Insights - What do the indicators suggest about momentum on this timeframe?
4. Important Levels - Any notable intraday support/resistance areas for the ${tfLabel} view?${tierExtraSections}

Keep it educational and easy to understand.`;

    // 5) Call AI gateway with timeout
    let response: Response;
    try {
      const isOpenAi = effectiveModel.startsWith("openai/");
      const isGemini3 = effectiveModel.startsWith("google/gemini-3");
      response = await fetchWithTimeout("https://ai.gateway.lovable.dev/v1/chat/completions", {
        method: "POST",
        headers: { Authorization: `Bearer ${LOVABLE_API_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          model: effectiveModel,
          messages: [
            { role: "system", content: systemPrompt },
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
