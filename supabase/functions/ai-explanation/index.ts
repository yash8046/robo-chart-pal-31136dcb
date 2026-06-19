// =============================================================================
// AI EXPLANATION LAYER — text only, never produces numbers.
// =============================================================================
// Takes deterministic factor scores and indicator snapshot, returns:
//   { summary, keyDrivers[], riskFactors[], commentary }
// Strict compliance: NEUTRAL/BULLISH/BEARISH BIAS only. No buy/sell, no targets,
// no stop losses, no profit promises.
// =============================================================================

import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';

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

  try {
    const apiKey = Deno.env.get('LOVABLE_API_KEY');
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

Factor classification rules (MANDATORY — never violate):
- A factor with a POSITIVE score is BULLISH. A factor with NEGATIVE score is BEARISH. Score near zero (|score|<=10) is NEUTRAL.
- ADX measures trend STRENGTH, never direction. ADX is ALWAYS neutral context. Never call ADX bullish or bearish.
  ADX <20 = weak/non-trending, 20-25 = developing trend, 25-40 = confirmed trend, >40 = strong trend.
- RSI bands: >70 overbought (bearish bias), 55-70 bullish, 45-55 neutral, 30-45 mild bearish, <30 oversold (bullish bias).
  An RSI of 41 is mildly bearish, NOT bullish — never describe it as having "headroom" or being positive.
- Conflicting scores must be acknowledged. If trend is negative but structure is positive, say "partially offset", never "strong".
- The commentary must align with the provided BIAS. If bias is BEARISH, do not write "strong bullish setup".

Output STRICT JSON only with keys: summary (string, 2-3 sentences), keyDrivers (array of 3-5 short strings, each tied to a positive factor),
riskFactors (array of 3-5 short strings, each tied to a negative factor or genuine uncertainty), commentary (string, 3-5 sentences).`;

    const userPrompt = `Symbol: ${symbol} (${assetType}${marketRegion ? `, ${marketRegion}` : ''})
Timeframe: ${timeframe}
Market status: ${marketStatus}
Bias: ${bias}  |  Signal strength: ${confidence}%
Factor scores (-100..+100): ${JSON.stringify(factorScores)}
Diagnostics: ${JSON.stringify(diagnostics ?? {})}
Indicator snapshot: ${JSON.stringify(indicators ?? {})}
${Array.isArray(sentimentHeadlines) && sentimentHeadlines.length
  ? `Recent sentiment headlines:\n- ${sentimentHeadlines.slice(0, 5).join('\n- ')}` : ''}

Produce JSON ONLY with: summary, keyDrivers, riskFactors, commentary.
Explain WHY the bias is what it is using the factor scores, respecting the classification rules above.
Mention conflicting signals explicitly. Never miscategorize a positive-score factor as bearish or vice versa.`;


    const resp = await fetch('https://ai.gateway.lovable.dev/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'google/gemini-2.5-flash',
        temperature: 0,
        top_p: 0,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: systemPrompt },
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

    const out = {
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
