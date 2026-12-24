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

const FN = "compare-charts";
const DEFAULT_MODEL = "google/gemini-3.1-flash-lite";
const COST = 2; // comparison costs slightly more than single explain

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
  const MODEL = (await getApiSetting("MODEL_COMPARE_CHARTS")) || DEFAULT_MODEL;

  const auth = await authenticateRequest(req, corsHeaders);
  if (!auth.userId || auth.error) {
    recordAbuse({ ...fpToAbuse(fp), eventType: "auth_fail", functionName: FN });
    return auth.error!;
  }
  const userId = auth.userId;

  const paused = await aiPaused(corsHeaders);
  if (paused) return paused;
  const blocked = await enforceLimits([
    { scope: `user:${FN}`, key: userId, max: 15, windowSeconds: 60 },
    { scope: `user:${FN}:burst`, key: userId, max: 4, windowSeconds: 10 },
    ...(fp.ipHash ? [{ scope: `ip:${FN}`, key: fp.ipHash, max: 80, windowSeconds: 3600 }] : []),
  ]);
  if (blocked) {
    logAiUsage({ user_id: userId, function_name: FN, model: MODEL, status: "rate_limited",
      latency_ms: Date.now() - startedAt, request_id: requestId, rate_limit_hit: true, ...fpToLog(fp) });
    return jsonResponse({ error: "Rate limited. Try again in a moment." }, 429);
  }

  try {
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return jsonResponse({ error: "Invalid body" }, 400);
    }
    const { a, b, timeframe } = body as any;
    const isSide = (s: any) =>
      s && typeof s.symbol === "string" && s.symbol.length <= 64 &&
      (s.mode === "stocks" || s.mode === "crypto");
    if (!isSide(a) || !isSide(b)) {
      return jsonResponse({ error: "Invalid sides" }, 400);
    }
    const safeTimeframe = typeof timeframe === "string" && timeframe.length <= 8 ? timeframe : "current";

    const pre = await precheckBalance(userId, COST);
    if (!pre.ok) {
      return jsonResponse({ error: "INSUFFICIENT_CREDITS", credits: pre.total }, 402);
    }

    const quota = await checkDailyTokenQuota(userId, 1200);
    if (!quota.allowed) return jsonResponse({ error: "DAILY_AI_LIMIT_REACHED" }, 429);

    const LOVABLE_API_KEY = await getApiSetting("LOVABLE_API_KEY");
    const AI_GATEWAY_BASE = await getAiGatewayBase();
    if (!LOVABLE_API_KEY) return jsonResponse({ error: "AI service not configured" }, 503);

    const tierCfg = await getAiTierForUser(userId);
    const effectiveModel = tierCfg.model || MODEL;
    const wordCap = tierCfg.tier === 'advanced' ? 550 : tierCfg.tier === 'standard' ? 380 : 220;

    const systemPrompt = `You are a financial educator comparing two charts side-by-side for beginners.

FORMAT RULES — strict:
- SCANNABLE bullet points only, NOT paragraphs.
- Each section starts with a bold heading wrapped in ** **.
- Under each heading, 2-4 short bullets prefixed with "- ".
- Each bullet starts with a SHORT key phrase in **bold** (3-6 words), a dash, then a one-line explanation. Example: "- **A is stronger** — A is making higher highs while B drifts sideways."
- One line per bullet. No prose blocks.
- Total under ${wordCap} words.

CONTENT RULES:
- Compare both on the SAME timeframe & SAME IST trading day.
- Use only observational bias language: BULLISH BIAS, BEARISH BIAS, NEUTRAL. Never "buy", "sell", "go long", "short", "enter", "exit" as recommendations.
- No predictions, no targets, no entry/stop prices, no guarantees. Observational, educational only.${tierCfg.promptAddendum}`;

    const aLabel = `${a.symbol} (${a.mode === "stocks" ? "Stock" : "Crypto"})`;
    const bLabel = `${b.symbol} (${b.mode === "stocks" ? "Stock" : "Crypto"})`;
    const userPrompt = `Compare these two charts on the ${safeTimeframe} timeframe:
A: ${aLabel}
B: ${bLabel}

Use these sections in order, each as bullet points (key phrase — short explanation):

**TL;DR**
- 3 bullets: which side is stronger, who has better momentum, the one watch-out.

**Trend Comparison**
- 1 bullet for A, 1 bullet for B on ${safeTimeframe} direction & strength.

**Momentum & Volatility**
- 2-3 bullets on which is moving harder vs calmer.

**Relative Strength**
- 2-3 bullets on which structure is currently stronger and why.

**Correlation Read**
- 1-2 bullets on whether they move together, inverse, or independently right now.

**Key Levels to Watch**
- 1 bullet for A, 1 bullet for B with intraday S/R.

**Educational Takeaway**
- 1-2 bullets on what a beginner can learn from watching both side-by-side.

Frame any directional language as observational bullish/bearish bias only — education, never advice. Do not tell the user to buy, sell, enter, or exit.`;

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
          ...((isOpenAi || isGemini3) ? { reasoning: { effort: "minimal" } } : {}),
        }),
        timeoutMs: tierCfg.tier === 'advanced' ? 28000 : 20000,
      });
    } catch (e) {
      const isTimeout = e instanceof TimeoutError;
      logAiUsage({ user_id: userId, function_name: FN, model: MODEL, status: "error",
        latency_ms: Date.now() - startedAt, error: isTimeout ? "timeout" : String(e),
        request_id: requestId, ...fpToLog(fp) });
      return jsonResponse({ error: isTimeout ? "AI request timed out" : "AI service unavailable" }, 504);
    }

    if (!response.ok) {
      if (response.status === 429) return jsonResponse({ error: "AI provider rate limited. Try again." }, 429);
      if (response.status === 402) {
        return jsonResponse({ error: "AI_CREDITS_EXHAUSTED",
          message: "AI provider credits exhausted. Please contact support.", fallback: false }, 200);
      }
      return jsonResponse({ error: "AI service temporarily unavailable" }, 502);
    }

    const data = await response.json();
    const explanation = data?.choices?.[0]?.message?.content;
    const usage = data?.usage || {};

    if (!explanation || typeof explanation !== "string" || explanation.trim().length < 40) {
      return jsonResponse({ error: "AI returned no usable response" }, 502);
    }

    const consume = await consumeAfterSuccess(
      userId, COST, `ai:${FN}`,
      aiIdempotencyKey(FN, userId, requestId),
      { a: a.symbol, b: b.symbol, model: MODEL, request_id: requestId },
    );

    logAiUsage({
      user_id: userId, function_name: FN, model: MODEL,
      status: "success", latency_ms: Date.now() - startedAt,
      prompt_tokens: usage.prompt_tokens, completion_tokens: usage.completion_tokens,
      total_tokens: usage.total_tokens, credits_cost: consume.ok ? COST : 0,
      replayed: consume.replayed ?? false,
      request_id: requestId, upstream_status: response.status,
      metadata: { a: a.symbol, b: b.symbol }, ...fpToLog(fp),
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
    console.error("compare-charts error:", e);
    return jsonResponse({ error: "Internal error" }, 500);
  }
});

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
