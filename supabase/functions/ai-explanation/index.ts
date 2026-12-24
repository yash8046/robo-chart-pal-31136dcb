// =============================================================================
// AI EXPLANATION LAYER — text only, never produces numbers.
// =============================================================================
// Takes deterministic factor scores and indicator snapshot, returns:
//   { summary, keyDrivers[], riskFactors[], commentary }
// Strict compliance: NEUTRAL/BULLISH/BEARISH BIAS only. No buy/sell, no targets,
// no stop losses, no profit promises.
// =============================================================================

import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { authenticateRequest, enforceLimits } from "../_shared/edgeGuard.ts";
import { withWritingQuality } from "../_shared/ai/writingQuality.ts";
import { aiPaused } from "../_shared/featureFlags.ts";

const FORBIDDEN = /\b(buy|sell|long|short|enter|exit|entry|target|stop[- ]?loss|take[- ]?profit|profit|guarantee|guaranteed|will\s+rise|will\s+fall|sure\s*shot)\b/gi;
// Strip stray percentages and numeric scores — they must come from the engine.
const PERCENT = /\b\d{1,3}\s*%/g;

function sanitize(text: string): string {
  if (!text) return text;
  return text
    .replace(FORBIDDEN, 'observe')
    .replace(PERCENT, '');
}
function sanitizeArr(arr: unknown): string[] {
  if (!Array.isArray(arr)) return [];
  return arr.map(s => typeof s === 'string' ? sanitize(s).trim() : '').filter(Boolean).slice(0, 6);
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  // Signed-in users only, checked before any paid AI / storage work.
  const auth = await authenticateRequest(req, corsHeaders);
  if (auth.error) return auth.error;
  const paused = await aiPaused(corsHeaders);
  if (paused) return paused;
  const limited = await enforceLimits([
    { scope: "user:ai-explanation:burst", key: auth.userId!, max: 10, windowSeconds: 60 },
    { scope: "user:ai-explanation", key: auth.userId!, max: 60, windowSeconds: 3600 },
  ]);
  if (limited) {
    return new Response(JSON.stringify({ error: "Too many requests", retryAfterSeconds: limited.result.retryAfterSeconds ?? 60 }), {
      status: 429, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }


  try {
    const { getApiSetting, getAiGatewayBase } = await import('../_shared/apiSettings.ts');
    const apiKey = await getApiSetting('LOVABLE_API_KEY');
    const AI_GATEWAY_BASE = await getAiGatewayBase();
    if (!apiKey) {
      return new Response(JSON.stringify({ error: 'Missing LOVABLE_API_KEY' }), {
        status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const body = await req.json();
    const {
      symbol, timeframe, assetType, marketRegion,
      marketStatus, bias, confidence, factorScores, diagnostics,
      indicators, sentimentHeadlines,
    } = body ?? {};

    if (!symbol || !timeframe || !factorScores || typeof confidence !== 'number') {
      return new Response(JSON.stringify({ error: 'Invalid input' }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const systemPrompt = `You are an observational market analyst. You NEVER recommend actions.
Strict rules:
- Never say buy, sell, long, short, enter, exit, target price, stop loss, take profit, or guarantee.
- Never invent confidence percentages or numeric scores — those are computed elsewhere.
- Use only BULLISH BIAS / BEARISH BIAS / NEUTRAL BIAS as directional language.
- Never fabricate news, macro events, fundamentals or technical signals. If information is not supplied to you, do not invent it.

TWO-SIDED REASONING (MANDATORY):
You must perform a two-sided analysis BEFORE describing the final market bias.
1. First identify the strongest evidence supporting an UPWARD move.
2. Then independently identify the strongest evidence supporting a DOWNWARD move.
3. Do NOT let the provided overall bias influence which evidence you select. The bias is an OUTPUT of the
   evidence, never a filter for it.
4. A bullish overall conclusion MUST still contain meaningful bearish / counterargument evidence when available,
   and a bearish conclusion MUST still contain meaningful bullish / counterargument evidence.
5. Bullish and bearish items must be genuinely DIFFERENT evidence. Never write "RSI is bullish" on one side and
   "RSI is bearish" on the other unless the data genuinely supports both readings (e.g. overbought momentum).
6. Draw from MULTIPLE evidence categories, not only indicators:
   • technical — RSI, MACD, moving averages, trend structure, support/resistance, volume, momentum, breakouts, divergences
   • market — index/sector trend, risk sentiment, rates, inflation, crude, currency, geopolitical, global markets
   • fundamental — earnings, revenue/profit trend, valuation, corporate developments (only if supplied)
   • news — company, regulatory, sector or economic events (only if supplied)
   Use technical evidence for anything you cannot support with supplied market/fundamental/news information.
7. Counter-side quality: the weaker side must contain REAL counter-evidence — e.g. proximity to resistance/support,
   overbought/oversold risk, momentum divergence, an extended move vulnerable to mean reversion, thin or falling
   participation, higher-timeframe conflict, or elevated volatility. Never present a merely NEUTRAL score
   ("sentiment is near zero", "context is neutral") as bullish or bearish evidence, and never restate the same
   factor with reversed wording.

Factor classification rules (MANDATORY — never violate):
- A factor with a POSITIVE score is BULLISH. A factor with NEGATIVE score is BEARISH. Score near zero (|score|<=10) is NEUTRAL.
- ADX measures trend STRENGTH, never direction. ADX is ALWAYS neutral context. Never call ADX bullish or bearish.
  ADX <20 = weak/non-trending, 20-25 = developing trend, 25-40 = confirmed trend, >40 = strong trend.
- RSI bands: >70 overbought (bearish bias), 55-70 bullish, 45-55 neutral, 30-45 mild bearish, <30 oversold (bullish bias).
  An RSI of 41 is mildly bearish, NOT bullish — never describe it as having "headroom" or being positive.
- Conflicting scores must be acknowledged. If trend is negative but structure is positive, say "partially offset", never "strong".
- The commentary must align with the provided BIAS. If bias is BEARISH, do not write "strong bullish setup".

Key factors (MANDATORY structure):
- Return "key_factors" as an object with EXACTLY two keys: "market_factor" and "technical_factor".
- market_factor: ONE external market / macro / news / sector / geopolitical / company-context driver relevant to this asset.
  It must NOT mention RSI, MACD, moving averages, support/resistance, candlesticks, ADX, volume or any other technical indicator.
  If no genuine market/news information is supplied to you, return null for market_factor. NEVER invent or fabricate a news
  or geopolitical event to fill this field.
- technical_factor: ONE technical / price-action / indicator observation (e.g. RSI band, trend structure, momentum).
- Each factor, when present, is a short single sentence (max ~140 chars). No buy/sell language.

Output STRICT JSON only with keys:
  bullish_factors: array of 2-5 objects { "category": "technical"|"market"|"fundamental"|"news", "text": short sentence }
    — evidence supporting UPSIDE, generated independently of the overall bias.
  bearish_factors: array of 2-5 objects with the same shape — evidence supporting DOWNSIDE, generated independently.
  summary (string, 2-3 sentences),
  keyDrivers (array of 3-5 short strings, each tied to a positive factor),
  riskFactors (array of 3-5 short strings, each tied to a negative factor or genuine uncertainty),
  commentary (string, 3-5 sentences),
  key_factors (object with market_factor and technical_factor as described above).`;

    const userPrompt = `Symbol: ${symbol} (${assetType}${marketRegion ? `, ${marketRegion}` : ''})
Timeframe: ${timeframe}
Market status: ${marketStatus}
Bias (computed downstream — do NOT use it to filter evidence): ${bias}  |  Signal strength: ${confidence}%
Factor scores (-100..+100): ${JSON.stringify(factorScores)}
Diagnostics: ${JSON.stringify(diagnostics ?? {})}
Indicator snapshot: ${JSON.stringify(indicators ?? {})}
${Array.isArray(sentimentHeadlines) && sentimentHeadlines.length
  ? `Recent sentiment headlines:\n- ${sentimentHeadlines.slice(0, 5).join('\n- ')}` : ''}

Produce JSON ONLY with: bullish_factors, bearish_factors, summary, keyDrivers, riskFactors, commentary, key_factors.
Generate the bullish evidence and the bearish evidence independently and completely — both lists must be populated
whenever genuine evidence exists on that side, regardless of the overall bias.
Explain WHY the bias is what it is using the factor scores, respecting the classification rules above.
Mention conflicting signals explicitly. Never miscategorize a positive-score factor as bearish or vice versa.`;



    const resp = await fetch(`${AI_GATEWAY_BASE}/chat/completions`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'google/gemini-3.1-flash-lite',
        temperature: 0,
        top_p: 0,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: withWritingQuality(systemPrompt) },
          { role: 'user', content: userPrompt },
        ],
      }),
    });

    if (!resp.ok) {
      const txt = await resp.text();
      return new Response(JSON.stringify({
        error: 'AI gateway error', status: resp.status, detail: txt,
        fallback: {
          summary: `${symbol} shows ${String(bias).toLowerCase()} bias on ${timeframe} based on deterministic factor scoring.`,
          keyDrivers: [], riskFactors: [], commentary: '',
        },
      }), { status: resp.status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
    }

    const data = await resp.json();
    let parsed: any = {};
    try {
      parsed = JSON.parse(data?.choices?.[0]?.message?.content ?? '{}');
    } catch { parsed = {}; }

    // Key factors: exactly one market + one technical. The market slot is
    // dropped (null) when the model produced nothing genuine, or when it
    // smuggled a technical indicator into the market slot.
    const TECHNICAL_TERMS = /\b(rsi|macd|moving average|\bma\b|ema|sma|support|resistance|candle|candlestick|bollinger|adx|dmi|stochastic|volume|vwap|fibonacci|oversold|overbought|breakout|trendline)\b/i;
    const oneLine = (v: unknown): string | null => {
      if (typeof v !== 'string') return null;
      const t = sanitize(v).replace(/\s+/g, ' ').trim();
      return t ? t.slice(0, 200) : null;
    };
    const kf = parsed?.key_factors ?? {};
    let marketFactor = oneLine(kf.market_factor);
    if (marketFactor && TECHNICAL_TERMS.test(marketFactor)) marketFactor = null;
    const technicalFactor = oneLine(kf.technical_factor);


    // Two-sided evidence. Each side is parsed independently; the sides are only
    // de-duplicated against each other so the same sentence can't appear twice.
    const CATEGORIES = new Set(['technical', 'market', 'fundamental', 'news']);
    const parseSide = (v: unknown, seen: Set<string>) => {
      if (!Array.isArray(v)) return [] as Array<{ category: string; text: string }>;
      const out: Array<{ category: string; text: string }> = [];
      for (const raw of v) {
        const text = oneLine(typeof raw === 'string' ? raw : raw?.text);
        if (!text) continue;
        const key = text.toLowerCase().replace(/[^a-z0-9]/g, '');
        if (!key || seen.has(key)) continue;
        seen.add(key);
        const cat = typeof raw?.category === 'string' ? raw.category.toLowerCase().trim() : 'technical';
        out.push({ category: CATEGORIES.has(cat) ? cat : 'technical', text });
        if (out.length >= 5) break;
      }
      return out;
    };
    const seen = new Set<string>();
    const bullishFactors = parseSide(parsed?.bullish_factors, seen);
    const bearishFactors = parseSide(parsed?.bearish_factors, seen);

    const out = {
      key_factors: { market_factor: marketFactor, technical_factor: technicalFactor },
      bullish_factors: bullishFactors,
      bearish_factors: bearishFactors,
      summary: sanitize(typeof parsed.summary === 'string' ? parsed.summary : ''),
      keyDrivers: sanitizeArr(parsed.keyDrivers),
      riskFactors: sanitizeArr(parsed.riskFactors),
      commentary: sanitize(typeof parsed.commentary === 'string' ? parsed.commentary : ''),
    };


    return new Response(JSON.stringify(out), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (e) {
    return new Response(JSON.stringify({ error: String(e?.message ?? e) }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
