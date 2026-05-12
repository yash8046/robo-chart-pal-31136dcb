import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { logAiUsage, getUserIdFromAuth } from "../_shared/aiUsageLogger.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  const startedAt = Date.now();
  const userId = await getUserIdFromAuth(req.headers.get("Authorization"));
  const model = "google/gemini-3-flash-preview";
  try {
    const { symbol, mode, indicators } = await req.json();

    const LOVABLE_API_KEY = Deno.env.get("LOVABLE_API_KEY");
    if (!LOVABLE_API_KEY) throw new Error("LOVABLE_API_KEY is not configured");

    const indicatorContext = indicators
      ? `Current indicators: RSI=${indicators.rsi ?? 'N/A'}, MACD=${indicators.macd ?? 'N/A'}.`
      : '';

    const systemPrompt = `You are a financial educator explaining chart patterns to beginners. 
You must:
- Explain what the chart is showing in plain, simple English
- Describe the current trend (bullish, bearish, or sideways)
- Explain any notable patterns visible
- Describe what key indicators suggest about momentum
- Mention support and resistance concepts if relevant
- Keep it under 200 words
- Use sections with clear headings
- NEVER give buy/sell advice or price predictions
- NEVER say "buy now", "sell immediately", or "guaranteed"
- Always remind this is educational, not financial advice

Format with ** for headings and clear paragraphs separated by double newlines.`;

    const userPrompt = `Explain the current chart for ${symbol} (${mode === 'stocks' ? 'Indian Stock Market' : 'Cryptocurrency'}). ${indicatorContext}

Provide a beginner-friendly explanation covering:
1. Current Trend - What direction is the price moving?
2. Key Observations - What stands out on this chart?
3. Indicator Insights - What do the indicators suggest about momentum?
4. Important Levels - Any notable support/resistance areas?

Keep it educational and easy to understand.`;

    const response = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${LOVABLE_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
      }),
    });

    if (!response.ok) {
      const status = response.status === 429 ? 'rate_limited' : response.status === 402 ? 'credits_exhausted' : 'error';
      logAiUsage({ user_id: userId, function_name: 'explain-chart', model, mode: String(mode || ''),
        status, latency_ms: Date.now() - startedAt, error: `gateway ${response.status}`,
        metadata: { symbol } });
      if (response.status === 429) {
        return new Response(JSON.stringify({ error: "Rate limited. Please try again in a moment." }), {
          status: 429,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      if (response.status === 402) {
        return new Response(JSON.stringify({
          error: "AI_CREDITS_EXHAUSTED",
          message: "AI credits are exhausted. Please add funds to continue using AI chart explanations.",
          fallback: false,
        }), {
          status: 200,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const text = await response.text();
      console.error("AI gateway error:", response.status, text);
      return new Response(JSON.stringify({ error: "AI service temporarily unavailable" }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const data = await response.json();
    const explanation = data.choices?.[0]?.message?.content || "Unable to generate explanation.";
    const usage = data?.usage || {};
    logAiUsage({ user_id: userId, function_name: 'explain-chart', model, mode: String(mode || ''),
      status: 'success', latency_ms: Date.now() - startedAt,
      prompt_tokens: usage.prompt_tokens, completion_tokens: usage.completion_tokens,
      total_tokens: usage.total_tokens, metadata: { symbol } });

    return new Response(JSON.stringify({ explanation }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("explain-chart error:", e);
    return new Response(
      JSON.stringify({ error: e instanceof Error ? e.message : "Unknown error" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
