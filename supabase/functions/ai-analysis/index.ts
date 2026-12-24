import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { enforceVersionGate } from "../_shared/versionGate.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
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

const FN = "ai-analysis";
const COST = 2;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

function getSupabaseClient() {
  return createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
  );
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}
function fpToLog(fp: any) { return { ip_hash: fp.ipHash, ua_hash: fp.uaHash, fingerprint_hash: fp.fingerprintHash, country: fp.country }; }
function fpToAbuse(fp: any) { return { ipHash: fp.ipHash, uaHash: fp.uaHash, fingerprintHash: fp.fingerprintHash, country: fp.country }; }
function round(n: any, d = 2): number {
  if (typeof n !== "number" || !isFinite(n)) return 0;
  const f = Math.pow(10, d);
  return Math.round(n * f) / f;
}
async function sha1Short(input: string): Promise<string> {
  try {
    const buf = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(input));
    return Array.from(new Uint8Array(buf)).slice(0, 6).map(b => b.toString(16).padStart(2, "0")).join("");
  } catch { return "nohash"; }
}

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

  // 1) Authenticate (server-derived userId only)
  const auth = await authenticateRequest(req, corsHeaders);
  if (!auth.userId || auth.error) {
    recordAbuse({ ...fpToAbuse(fp), eventType: "auth_fail", functionName: FN });
    return auth.error!;
  }
  const userId = auth.userId;

  // 2) Rate limits
  const paused = await aiPaused(corsHeaders);
  if (paused) return paused;
  const blocked = await enforceLimits([
    { scope: `user:${FN}`, key: userId,             max: 20, windowSeconds: 60 },
    { scope: `user:${FN}:burst`, key: userId,       max: 5,  windowSeconds: 10 },
    ...(fp.ipHash ? [{ scope: `ip:${FN}`, key: fp.ipHash, max: 100, windowSeconds: 3600 }] : []),
  ]);
  if (blocked) {
    recordAbuse({ ...fpToAbuse(fp), userId, eventType: "rate_limit_hit", severity: "medium",
      functionName: FN, metadata: { scope: blocked.blocked.scope, ...blocked.result } });
    logAiUsage({ user_id: userId, function_name: FN, status: "rate_limited",
      latency_ms: Date.now() - startedAt, request_id: requestId, rate_limit_hit: true, ...fpToLog(fp) });
    return jsonResponse({ error: "Rate limited. Try again in a moment." }, 429);
  }

  try {
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      recordAbuse({ ...fpToAbuse(fp), userId, eventType: "invalid_payload", functionName: FN });
      return jsonResponse({ error: "Invalid body" }, 400);
    }
    const { indicators, pair, timeframe, ruleSignal, displayCurrencyLabel, displayCurrencySymbol, lang } = body as any;
    if (!pair || typeof pair !== "string" || pair.length > 32) return jsonResponse({ error: "Invalid pair" }, 400);
    if (!timeframe || typeof timeframe !== "string") return jsonResponse({ error: "Invalid timeframe" }, 400);
    if (!ruleSignal || !indicators) return jsonResponse({ error: "Missing indicators/ruleSignal" }, 400);
    const supabase = getSupabaseClient();

    // Resolve target language for the response. Defaults to English.
    const LANG_NAMES: Record<string, string> = {
      en: 'English', hi: 'Hindi', ta: 'Tamil', te: 'Telugu', mr: 'Marathi',
      bn: 'Bengali', gu: 'Gujarati', kn: 'Kannada', ml: 'Malayalam', pa: 'Punjabi',
      de: 'German', es: 'Spanish', pt: 'Portuguese',
    };
    const langCode = typeof lang === 'string' && LANG_NAMES[lang] ? lang : 'en';
    const langName = LANG_NAMES[langCode];

    const isIndian = pair.endsWith('.NS');
    const isCrypto = !isIndian && !pair.includes('/');
    const assetType = isCrypto ? 'crypto' : 'stock';
    const currencyLabel = displayCurrencyLabel || (isIndian ? 'INR (₹)' : 'USD ($)');
    const currencySymbol = displayCurrencySymbol || (currencyLabel.includes('₹') ? '₹' : '$');

    // Resolve user's plan tier — picks model + prompt depth. Free users keep current defaults.
    const tierCfg = await getAiTierForUser(userId);

    // Cache key includes language AND a hash of the indicator snapshot so
    // different market states never collide (and identical states reuse cache).
    const indicatorHash = await sha1Short(JSON.stringify({
      p: round(indicators.price, 2), rsi: round(indicators.rsi, 1),
      macd: round(indicators.macd, 4), s20: round(indicators.sma20, 2),
      s50: round(indicators.sma50, 2), bbU: round(indicators.bbUpper, 2),
      bbL: round(indicators.bbLower, 2), atr: round(indicators.atr, 4),
      adx: round(indicators.adx, 1), rs: ruleSignal.signal,
      rc: round(ruleSignal.confidence, 2),
    }));
    const cacheKey = `${pair}-${timeframe}-${currencySymbol}-${tierCfg.tier}-${langCode}-${indicatorHash}`;
    const { data: cached } = await supabase
      .from('ai_insights_cache')
      .select('result')
      .eq('cache_key', cacheKey)
      .gt('expires_at', new Date().toISOString())
      .single();

    if (cached) {
      console.log(`Cache hit for ${cacheKey}`);
      // A cached analysis is still a paid product: charge the same credits as a
      // fresh generation. We only save the upstream AI call, never the revenue.
      const preCached = await precheckBalance(userId, COST);
      if (!preCached.ok) {
        logAiUsage({ user_id: userId, function_name: FN, mode: assetType, status: "credits_exhausted",
          latency_ms: Date.now() - startedAt, request_id: requestId,
          metadata: { pair, timeframe, cache_hit: true, tier: tierCfg.tier }, ...fpToLog(fp) });
        return jsonResponse({ error: "INSUFFICIENT_CREDITS", credits: preCached.total }, 402);
      }
      const cachedConsume = await consumeAfterSuccess(
        userId, COST, `ai:${FN}`,
        aiIdempotencyKey(`${FN}:cache`, userId, requestId),
        { pair, timeframe, cache_hit: true, request_id: requestId },
      );
      if (!cachedConsume.ok) {
        return jsonResponse({ error: "INSUFFICIENT_CREDITS", credits: cachedConsume.total }, 402);
      }
      logAiUsage({ user_id: userId, function_name: FN, mode: assetType, status: "success",
        latency_ms: Date.now() - startedAt, request_id: requestId, credits_cost: COST,
        replayed: cachedConsume.replayed ?? false,
        metadata: { pair, timeframe, cache_hit: true, tier: tierCfg.tier }, ...fpToLog(fp) });
      // Ensure aiTier is present even when reading a payload written before tiering existed.
      const payload = {
        aiTier: tierCfg.tier, aiTierLabel: tierCfg.label,
        ...(cached.result as Record<string, unknown>),
        cached: true,
        credits_consumed: COST,
        credits_remaining: cachedConsume.total,
        request_id: requestId,
      };
      return new Response(JSON.stringify(payload), {
        headers: { ...corsHeaders, "Content-Type": "application/json", "X-Ai-Tier": tierCfg.tier },
      });
    }

    // Pre-check credits (cache miss → real AI call)
    const pre = await precheckBalance(userId, COST);
    if (!pre.ok) {
      logAiUsage({ user_id: userId, function_name: FN, mode: assetType, status: "credits_exhausted",
        latency_ms: Date.now() - startedAt, request_id: requestId, ...fpToLog(fp) });
      return jsonResponse({ error: "INSUFFICIENT_CREDITS", credits: pre.total }, 402);
    }
    const quota = await checkDailyTokenQuota(userId, 1500);
    if (!quota.allowed) {
      recordAbuse({ ...fpToAbuse(fp), userId, eventType: "token_cap_hit", severity: "medium",
        functionName: FN, metadata: quota });
      return jsonResponse({ error: "DAILY_AI_LIMIT_REACHED" }, 429);
    }

    const LOVABLE_API_KEY = await getApiSetting("LOVABLE_API_KEY");
    if (!LOVABLE_API_KEY) throw new Error("LOVABLE_API_KEY is not configured");
    const AI_GATEWAY_BASE = await getAiGatewayBase();


    const systemPrompt = `You are a financial market data analyst that provides PURELY OBSERVATIONAL and DESCRIPTIVE analysis. You do NOT provide financial advice, predictions, or recommendations.

You MUST respond with ONLY valid JSON, no markdown, no code blocks.

STRICT COMPLIANCE RULES (SEBI & SEC):
- NEVER use "buy", "sell", "hold" as recommendations
- NEVER predict future prices or percentage moves
- NEVER use words like "will", "expected to", "forecast", "target price", "prediction"
- Use ONLY observational language: "may indicate", "suggests", "signals potential", "based on current data"
- All output must be purely informational and non-actionable

Analyze the asset using:
1. Technical indicators provided — describe what they currently show with detailed reasoning
2. General market context awareness for this asset
3. Sentiment observation from public data patterns — explain WHY the sentiment is what it is
4. Current volatility characteristics
5. Support and resistance levels — explain WHAT level, WHY it matters, and on WHAT BASIS (e.g., EMA confluence, Bollinger lower band, historical demand zone, Fibonacci retracement, volume profile)

Sentiment scoring (observational, NOT predictive):
- News Sentiment: 0.5 weight — what current news tone suggests
- Social/Market Sentiment: 0.3 weight — observed public discourse tone
- Technical Indicators: 0.2 weight — what indicators currently show

Indicator Agreement Mapping (replaces "signal"):
- Weighted score > +0.25 → "strong_bullish_indicators"
- +0.1 to +0.25 → "bullish_indicators"
- -0.1 to +0.1 → "mixed_indicators"
- -0.25 to -0.1 → "bearish_indicators"
- < -0.25 → "strong_bearish_indicators"

Key Levels Estimation (based on current volatility, NOT predictions):
- All price values (support, resistance, priceRange) MUST be in the SAME currency as the provided indicator prices (${currencyLabel})
- Observe support/resistance zones from recent price action
- For EACH level, explain the technical basis (e.g., "Support at X based on 50 EMA convergence with lower Bollinger Band and historical demand zone from [date]")
- Report as "levels to watch" NOT "targets"

DETAILED ANALYSIS REQUIREMENTS:
- News sentiment: Provide specific headlines or themes driving the sentiment. Explain WHY the news is positive/negative.
- Support levels: State the exact level, the technical basis (which indicators converge there), and historical significance.
- Resistance levels: Same detail as support — exact level, basis, and why it matters.
- Factors: Each factor should be a complete sentence explaining the observation and its basis.

Volatility Categories:
- Low: ATR/Price < ${assetType === 'crypto' ? '2.5%' : '1.5%'}
- Medium: ${assetType === 'crypto' ? '2.5-5%' : '1.5-3%'}
- High: > ${assetType === 'crypto' ? '5%' : '3%'}

Response format:
{
  "signal": "strong_bullish_indicators" | "bullish_indicators" | "bearish_indicators" | "strong_bearish_indicators" | "mixed_indicators",
  "confidence": 0.0 to 1.0,
  "reasoning": "3-4 sentence DETAILED OBSERVATIONAL analysis. Include what indicators show, what sentiment suggests, and what key levels are being tested. Use uncertainty-safe language.",
  "observedTrend": "upward_momentum" | "downward_momentum" | "consolidating",
  "riskLevel": "low" | "medium" | "high",
  "keyFactors": ["detailed observational factor with basis", "factor 2 with reasoning", "factor 3 with data point"],
  "keyLevels": {
    "supportZone": number,
    "resistanceZone": number,
    "supportBasis": "Explain WHY this is support — e.g., 50 EMA confluence with Bollinger lower band and historical demand zone",
    "resistanceBasis": "Explain WHY this is resistance — e.g., recent swing high aligning with upper Bollinger band and 200 EMA"
  },
  "priceRange": { "low": number, "high": number, "lowPct": number, "highPct": number },
  "indicatorTimeframe": { "minDays": number, "maxDays": number, "label": "e.g. 3 to 5 trading days", "catalyst": null or "specific event" },
  "volatilityCategory": "low" | "medium" | "high",
  "sentiment": {
    "news": { "score": -1.0 to 1.0, "label": "Positive" | "Negative" | "Neutral", "topHeadlines": ["specific headline or theme 1", "headline 2", "headline 3"], "reasoning": "Why this sentiment — what themes or events are driving it" },
    "social": { "score": -1.0 to 1.0, "label": "Positive" | "Negative" | "Neutral", "buzz": "high" | "medium" | "low", "reasoning": "What social discourse suggests" },
    "technical": { "score": -1.0 to 1.0, "label": "Positive" | "Negative" | "Neutral" },
    "finalScore": -1.0 to 1.0,
    "manipulation_warning": null or "string describing suspected unusual activity"
  },
  "positiveFactors": ["detailed bullish factor with basis — e.g., RSI at 45 suggests room for upward movement as it remains in neutral-to-bullish zone", "factor 2", "factor 3"],
  "negativeFactors": ["detailed bearish factor with basis — e.g., MACD histogram declining suggests momentum may be weakening based on last 5 sessions", "factor 2", "factor 3"]
}

IMPORTANT: All reasoning and factors MUST use uncertainty-safe language. Never state anything as certain. Always qualify with "may", "suggests", "based on current data", etc. Each factor MUST explain the basis — not just state a conclusion.`;

    const userPrompt = `Provide an observational analysis of ${pair} on ${timeframe} timeframe.
Asset type: ${assetType}

Current Technical Indicators:
- Price: ${currencySymbol}${indicators.price}
- RSI(14): ${indicators.rsi?.toFixed(2)}
- MACD: ${indicators.macd?.toFixed(4)}, Signal: ${indicators.macdSignal?.toFixed(4)}
- SMA(20): ${currencySymbol}${indicators.sma20?.toFixed(2)}, SMA(50): ${currencySymbol}${indicators.sma50?.toFixed(2)}
- EMA(12): ${currencySymbol}${indicators.ema12?.toFixed(2)}, EMA(26): ${currencySymbol}${indicators.ema26?.toFixed(2)}
- Bollinger Bands: Upper=${currencySymbol}${indicators.bbUpper?.toFixed(2)}, Middle=${currencySymbol}${indicators.bbMiddle?.toFixed(2)}, Lower=${currencySymbol}${indicators.bbLower?.toFixed(2)}
- ATR(14): ${currencySymbol}${indicators.atr?.toFixed(4)}
- Volatility(20): ${indicators.volatility?.toFixed(4)}
- ADX: ${indicators.adx?.toFixed(2) || 'N/A'}
- VWAP: ${currencySymbol}${indicators.vwap?.toFixed(2) || 'N/A'}

Rule-based indicator reading: ${ruleSignal.signal} (agreement: ${(ruleSignal.confidence * 100).toFixed(0)}%)
Indicator observations: ${ruleSignal.reasons.join('; ')}

Instructions:
1. Describe current market context for ${pair} based on available data
2. Observe and report sentiment tone from public information
3. Summarize what technical indicators currently show
4. Identify key support and resistance levels to watch
5. Note observed volatility characteristics
6. Flag any unusual activity patterns
7. DO NOT make predictions, recommendations, or use certainty language
8. All output must be purely descriptive and observational

Provide your observational analysis as JSON.`;

    const baseModel = (await getApiSetting("MODEL_AI_ANALYSIS")) || "google/gemini-3.1-flash-lite";
    const aiModel = tierCfg.model || baseModel;
    // Multilingual override: keep JSON keys, headlines basis strings in English (parsers depend on them),
    // but translate all *human-readable* free text fields into the user's chosen language.
    const langInstruction = langCode === 'en'
      ? ''
      : `\n\nLANGUAGE: All free-text fields ("reasoning", "topHeadlines" items, "buzz", "keyFactors", "positiveFactors", "negativeFactors", "supportBasis", "resistanceBasis", "manipulation_warning", any "reasoning" sub-field, and any "catalyst" string) MUST be written entirely in ${langName}. Keep JSON keys, enum values (signal/observedTrend/riskLevel/volatilityCategory/label), numeric values, currency symbols, ticker symbols, and indicator names (RSI, MACD, EMA, etc.) in English/unchanged. Do not mix English with ${langName} in the same sentence except for those untranslated tokens.`;
    const finalSystemPrompt = withWritingQuality(systemPrompt + tierCfg.promptAddendum + langInstruction);
    let response: Response;
    try {
      const isOpenAi = aiModel.startsWith("openai/");
      const isGemini3 = aiModel.startsWith("google/gemini-3");
      response = await fetchWithTimeout(`${AI_GATEWAY_BASE}/chat/completions`, {
        method: "POST",
        headers: { Authorization: `Bearer ${LOVABLE_API_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          model: aiModel,
          messages: [
            { role: "system", content: finalSystemPrompt },
            { role: "user", content: userPrompt },
          ],
          // Determinism: same indicators → same model output (within model limits).
          temperature: 0,
          top_p: 1,
          seed: 42,
          // Force JSON output → no markdown wrapping, fewer wasted tokens, faster parse
          response_format: { type: "json_object" },
          // Minimal reasoning for reasoning-capable models — cuts latency dramatically
          ...((isOpenAi || isGemini3) ? { reasoning: { effort: "minimal" } } : {}),
        }),
        timeoutMs: tierCfg.tier === "advanced" ? 30000 : 20000,
      });
    } catch (e) {
      const isTimeout = e instanceof TimeoutError;
      logAiUsage({ user_id: userId, function_name: FN, model: aiModel, mode: assetType,
        status: "error", latency_ms: Date.now() - startedAt,
        error: isTimeout ? "timeout" : String(e), request_id: requestId, ...fpToLog(fp) });
      recordAbuse({ ...fpToAbuse(fp), userId, eventType: "upstream_error",
        functionName: FN, severity: "low", metadata: { reason: isTimeout ? "timeout" : "fetch_failed" } });
      const fb = buildFallbackAnalysis(ruleSignal, indicators, assetType);
      const fbPayload = buildResultPayload(ruleSignal, fb, true,
        isTimeout ? "AI request timed out. Showing technical analysis." : "AI service unavailable.");
      return new Response(JSON.stringify(fbPayload), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    if (!response.ok) {
      if (response.status === 429 || response.status === 402) {
        const message = response.status === 402
          ? "AI credits exhausted. Showing technical analysis instead."
          : "AI is rate limited. Showing technical analysis instead.";
        const fallbackAnalysis = buildFallbackAnalysis(ruleSignal, indicators, assetType);
        const fallbackPayload = buildResultPayload(ruleSignal, fallbackAnalysis, true, message);
        logAiUsage({ user_id: userId, function_name: FN, model: aiModel, mode: assetType,
          status: response.status === 402 ? "credits_exhausted" : "rate_limited",
          latency_ms: Date.now() - startedAt, upstream_status: response.status,
          request_id: requestId, metadata: { pair, timeframe }, ...fpToLog(fp) });
        return new Response(JSON.stringify(fallbackPayload), {
          status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const text = await response.text();
      console.error("AI gateway error:", response.status, text);
      logAiUsage({ user_id: userId, function_name: FN, model: aiModel, mode: assetType,
        status: "error", latency_ms: Date.now() - startedAt, error: `gateway ${response.status}`,
        upstream_status: response.status, request_id: requestId, metadata: { pair, timeframe }, ...fpToLog(fp) });
      const fb = buildFallbackAnalysis(ruleSignal, indicators, assetType);
      const fbPayload = buildResultPayload(ruleSignal, fb, true, "AI service error. Showing technical analysis.");
      return new Response(JSON.stringify(fbPayload), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    const data = await response.json();
    const content = data.choices?.[0]?.message?.content;
    const usage = data?.usage || {};

    let aiAnalysis: any;
    let aiUsable = false;
    try {
      const cleaned = (content || "").replace(/```json\n?/g, "").replace(/```\n?/g, "").trim();
      aiAnalysis = JSON.parse(cleaned);
      aiUsable = !!aiAnalysis && typeof aiAnalysis === "object" && !!aiAnalysis.signal;
      // Defense-in-depth: clamp model confidence to a stable band so a single
      // noisy reading can't swing the ensemble score by 20+ points.
      if (aiUsable && typeof aiAnalysis.confidence === "number") {
        const c = aiAnalysis.confidence;
        aiAnalysis.confidence = Math.max(0.4, Math.min(0.85, c));
      }
    } catch {
      console.error("Failed to parse AI response:", content);
      aiAnalysis = buildFallbackAnalysis(ruleSignal, indicators, assetType);
      aiUsable = false;
    }
    console.log(`[ai-analysis] cache_miss key=${cacheKey} aiConf=${aiAnalysis?.confidence} ruleConf=${ruleSignal.confidence} signal=${aiAnalysis?.signal}`);

    // Consume credits ONLY if AI returned a usable, parsed response
    let consumeRes: { ok: boolean; total: number; replayed?: boolean } = { ok: false, total: pre.total };
    if (aiUsable) {
      consumeRes = await consumeAfterSuccess(
        userId, COST, `ai:${FN}`,
        aiIdempotencyKey(FN, userId, requestId),
        { pair, timeframe, model: aiModel, request_id: requestId },
      );
    }

    logAiUsage({ user_id: userId, function_name: FN, model: aiModel, mode: assetType,
      status: aiUsable ? "success" : "fallback", latency_ms: Date.now() - startedAt,
      prompt_tokens: usage.prompt_tokens, completion_tokens: usage.completion_tokens,
      total_tokens: usage.total_tokens, credits_cost: consumeRes.ok ? COST : 0,
      replayed: consumeRes.replayed ?? false, upstream_status: response.status,
      request_id: requestId, metadata: { pair, timeframe }, ...fpToLog(fp) });

    if (!aiAnalysis.sentiment) aiAnalysis.sentiment = buildFallbackSentiment(ruleSignal);
    if (!aiAnalysis.priceRange) aiAnalysis.priceRange = buildFallbackPriceRange(indicators.price, ruleSignal.signal);
    if (!aiAnalysis.indicatorTimeframe && !aiAnalysis.timeHorizon) {
      aiAnalysis.indicatorTimeframe = buildFallbackTimeframe(ruleSignal.signal, assetType);
    }
    if (!aiAnalysis.volatilityCategory) aiAnalysis.volatilityCategory = "medium";

    const resultPayload = { ...buildResultPayload(ruleSignal, aiAnalysis, !aiUsable), aiTier: tierCfg.tier, aiTierLabel: tierCfg.label };

    if (aiUsable) {
      const { error: cacheErr } = await supabase
        .from("ai_insights_cache")
        .upsert({
          cache_key: cacheKey, pair, timeframe, result: resultPayload,
          created_at: new Date().toISOString(),
          expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
        }, { onConflict: "cache_key" });
      if (cacheErr) console.error("Cache write error:", cacheErr);
    }

    const ens = (resultPayload as any)?.ensembleSignal;
    console.log(`[ai-analysis] returning key=${cacheKey} finalConf=${ens?.confidence} method=${ens?.method}`);

    return new Response(JSON.stringify({
      ...resultPayload,
      credits_consumed: consumeRes.ok ? COST : 0,
      credits_remaining: consumeRes.total,
      request_id: requestId,
    }), { headers: { ...corsHeaders, "Content-Type": "application/json", "X-Ai-Tier": tierCfg.tier } });


  } catch (e) {
    console.error("Analysis error:", e);
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : "Unknown error" }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});

function normalizeSignal(signal: string): string {
  // Map compliant signals back to legacy format for ensemble computation
  const map: Record<string, string> = {
    'strong_bullish_indicators': 'buy',
    'bullish_indicators': 'buy',
    'strong_bearish_indicators': 'sell',
    'bearish_indicators': 'sell',
    'mixed_indicators': 'hold',
    'strong_buy': 'buy',
    'strong_sell': 'sell',
  };
  return map[signal] || signal;
}

function buildFallbackPriceRange(price: number, signal: string) {
  // Observed volatility range based on recent data, not predictions
  const volatilityMap: Record<string, [number, number]> = {
    buy: [0, 3], strong_buy: [1, 5], hold: [-1, 1], sell: [-3, 0], strong_sell: [-5, -1],
    strong_bullish_indicators: [1, 5], bullish_indicators: [0, 3],
    mixed_indicators: [-1, 1], bearish_indicators: [-3, 0], strong_bearish_indicators: [-5, -1],
  };
  const [lowPct, highPct] = volatilityMap[signal] || [-1, 1];
  return {
    low: price * (1 + lowPct / 100),
    high: price * (1 + highPct / 100),
    lowPct,
    highPct,
  };
}

function buildFallbackTimeframe(signal: string, assetType: string) {
  const baseDays = 4;
  const multiplier = assetType === 'crypto' ? 0.7 : 1.0;
  const minDays = Math.ceil(baseDays * multiplier * 1.2);
  const maxDays = Math.ceil(baseDays * multiplier * 1.4) + 2;
  return {
    minDays,
    maxDays,
    label: `${minDays} to ${maxDays} trading days`,
    catalyst: null,
  };
}

function buildFallbackSentiment(ruleSignal: { signal: string; confidence: number }) {
  const techScore = ruleSignal.signal === 'buy' ? 0.3 : ruleSignal.signal === 'sell' ? -0.3 : 0;
  return {
    news: { score: 0, label: 'Neutral', topHeadlines: ['Insufficient data for sentiment observation'] },
    social: { score: 0, label: 'Neutral', buzz: 'low' },
    technical: { score: techScore, label: techScore > 0 ? 'Positive' : techScore < 0 ? 'Negative' : 'Neutral' },
    finalScore: techScore * 0.2,
    manipulation_warning: null,
  };
}

function buildFallbackAnalysis(ruleSignal: { signal: string; confidence: number; reasons: string[] }, indicators: any, assetType = 'stock') {
  const signalMap: Record<string, string> = {
    buy: 'bullish_indicators', sell: 'bearish_indicators', hold: 'mixed_indicators',
  };
  return {
    signal: signalMap[ruleSignal.signal] || 'mixed_indicators',
    confidence: ruleSignal.confidence,
    reasoning: "Analysis based on technical indicators only. AI model unavailable.",
    observedTrend: ruleSignal.signal === 'buy' ? 'upward_momentum' : ruleSignal.signal === 'sell' ? 'downward_momentum' : 'consolidating',
    riskLevel: 'medium',
    keyFactors: ruleSignal.reasons.slice(0, 3),
    keyLevels: { supportZone: null, resistanceZone: null },
    priceRange: buildFallbackPriceRange(indicators?.price || 0, ruleSignal.signal),
    indicatorTimeframe: buildFallbackTimeframe(ruleSignal.signal, assetType),
    volatilityCategory: 'medium',
    sentiment: buildFallbackSentiment(ruleSignal),
    positiveFactors: ruleSignal.signal === 'buy' ? ruleSignal.reasons.slice(0, 3) : [],
    negativeFactors: ruleSignal.signal === 'sell' ? ruleSignal.reasons.slice(0, 3) : [],
  };
}

function buildResultPayload(
  ruleSignal: { signal: string; confidence: number; reasons: string[] },
  aiAnalysis: any,
  fallback = false,
  fallbackMessage: string | null = null,
) {
  const normalizedSignal = normalizeSignal(aiAnalysis.signal);
  const ensembleSignal = computeEnsemble(ruleSignal, { ...aiAnalysis, signal: normalizedSignal });

  return {
    ruleBasedSignal: ruleSignal,
    fallback,
    fallbackMessage,
    aiSignal: {
      signal: aiAnalysis.signal,
      confidence: aiAnalysis.confidence,
      reasoning: aiAnalysis.reasoning,
      predictedMove: aiAnalysis.observedTrend === 'upward_momentum' ? 'up' : aiAnalysis.observedTrend === 'downward_momentum' ? 'down' : 'sideways',
      riskLevel: aiAnalysis.riskLevel,
      keyFactors: aiAnalysis.keyFactors || [],
      targetPrice: aiAnalysis.keyLevels?.resistanceZone || null,
      stopLoss: aiAnalysis.keyLevels?.supportZone || null,
    },
    ensembleSignal: {
      ...ensembleSignal,
      detailedSignal: aiAnalysis.signal,
    },
    sentiment: aiAnalysis.sentiment,
    positiveFactors: aiAnalysis.positiveFactors || [],
    negativeFactors: aiAnalysis.negativeFactors || [],
    priceRange: aiAnalysis.priceRange,
    timeHorizon: aiAnalysis.indicatorTimeframe || aiAnalysis.timeHorizon || buildFallbackTimeframe(ruleSignal.signal, 'stock'),
    volatilityCategory: aiAnalysis.volatilityCategory,
    timestamp: Date.now(),
  };
}

function computeEnsemble(
  rule: { signal: string; confidence: number; reasons: string[] },
  ai: { signal: string; confidence: number; reasoning: string; keyFactors?: string[] }
) {
  // Rule-based deterministic indicators dominate. AI enriches the narrative
  // but cannot swing the score by more than a few points on its own.
  // (User-explicit 2026-06: stability > model conviction for trading analytics.)
  const ruleWeight = 0.75;
  const aiWeight = 0.25;

  if (rule.signal === ai.signal) {
    return {
      signal: rule.signal,
      confidence: Math.min(0.97, rule.confidence * ruleWeight + ai.confidence * aiWeight + 0.1),
      method: 'consensus',
      reasoning: ai.reasoning,
      factors: [...(ai.keyFactors || []), ...rule.reasons.slice(0, 2)],
    };
  }

  const ruleScore = rule.confidence * ruleWeight;
  const aiScore = ai.confidence * aiWeight;

  if (ruleScore > aiScore) {
    return {
      signal: rule.signal,
      confidence: Math.max(0.3, rule.confidence - 0.15),
      method: 'indicator_weight',
      reasoning: `Indicator-based observation prevails. ${rule.reasons[0]}`,
      factors: rule.reasons,
    };
  }

  return {
    signal: ai.signal,
    confidence: Math.max(0.3, ai.confidence - 0.15),
    method: 'model_weight',
    reasoning: ai.reasoning,
    factors: ai.keyFactors || [],
  };
}
