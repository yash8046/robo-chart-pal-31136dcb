// Resolve a user's plan into AI capability tier on the server.
// Source of truth for which model + how much detail each plan gets.
// Free / starter plans are NEVER degraded — they keep the current default model.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

export type AiTier = "free" | "standard" | "advanced";

export interface TierConfig {
  tier: AiTier;
  /** human-readable label used by the client */
  label: string;
  /** Model override; null = caller keeps its existing default */
  model: string | null;
  /** Algo-bot chat model override (separate because chat needs to stay snappy) */
  chatModel: string | null;
  /** Algo-bot report model override */
  reportModel: string | null;
  /** Extra instruction block appended to system prompt to expand detail */
  promptAddendum: string;
  /** Word-count target multipliers for algo-bot (1 = baseline) */
  wordTarget: { chat: number; analyze: number; report: number };
}

function clientFor(): ReturnType<typeof createClient> {
  return createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );
}

const FREE: TierConfig = {
  tier: "free",
  label: "Standard Insight",
  model: null,
  chatModel: null,
  reportModel: null,
  promptAddendum: "",
  wordTarget: { chat: 1, analyze: 1, report: 1 },
};

const STANDARD: TierConfig = {
  tier: "standard",
  label: "Trader Insight",
  // gemini-3.5-flash: high-efficiency, much faster than 2.5-pro while still
  // strong enough for the expanded prompt. Keeps Trader insights snappy.
  model: "google/gemini-3.5-flash",
  chatModel: "google/gemini-3.5-flash",
  reportModel: "google/gemini-3.5-flash",
  promptAddendum: `

TRADER TIER — DEEPER ANALYSIS REQUIRED:
- Expand reasoning to 5–7 detailed sentences instead of 3–4.
- Provide AT LEAST 6 keyFactors / positiveFactors / negativeFactors when applicable, each citing the specific indicator value or price level used.
- For every support/resistance level, name two converging signals (e.g. "50 EMA aligns with prior swing low and 0.382 Fib").
- Include a brief multi-indicator confluence statement explaining how RSI, MACD, EMAs and Bollinger Bands agree or diverge.
- Reference current ATR-based volatility when describing the priceRange and risk.
- Keep all language strictly observational and non-advisory.`,
  wordTarget: { chat: 1.5, analyze: 1.8, report: 1.8 },
};

const ADVANCED: TierConfig = {
  tier: "advanced",
  label: "Pro Insight",
  // gpt-5-mini: strong reasoning + multimodal but ~3-5x faster than gpt-5.
  // Pro users still get a clearly better model than free/trader, without 30s waits.
  model: "openai/gpt-5-mini",
  chatModel: "openai/gpt-5-mini",
  reportModel: "openai/gpt-5-mini",
  promptAddendum: `

PRO TIER — INSTITUTIONAL-GRADE ANALYSIS REQUIRED:
- Expand reasoning to 8–10 detailed sentences covering trend, momentum, volatility, sentiment and key levels separately.
- Provide AT LEAST 8 keyFactors / positiveFactors / negativeFactors when applicable, each grounded in a numeric observation (RSI value, MACD histogram delta, distance to SMA, ATR multiple, etc.).
- Identify any candlestick or chart patterns visible from the indicator readings (e.g. "RSI bullish divergence", "MACD histogram contraction", "Bollinger squeeze", "price testing upper band").
- Provide multi-timeframe context: describe how the current timeframe's bias interacts with what a higher timeframe would likely show given the indicators.
- For support and resistance, name THREE converging signals each and reference the historical session count or swing they originate from.
- Include an ATR-derived risk envelope (1× ATR and 2× ATR distances from current price) when describing priceRange.
- Highlight any potential catalyst windows or volatility expansion / contraction observations.
- Keep all language strictly observational and non-advisory — never predict, never recommend.`,
  wordTarget: { chat: 2, analyze: 2.5, report: 2.5 },
};

const TIER_BY_PLAN: Record<string, TierConfig> = {
  starter: FREE,
  starter_plus: FREE,
  trader: STANDARD,
  pro: ADVANCED,
};

/**
 * Look up the active plan for a user and map it to a tier config.
 * Returns FREE on any error so paid-tier outages never break free users.
 */
export async function getAiTierForUser(userId: string): Promise<TierConfig> {
  try {
    const supabase = clientFor();
    const { data } = await supabase
      .from("user_subscriptions")
      .select("plan, billing_cycle_end")
      .eq("user_id", userId)
      .maybeSingle();
    if (!data?.plan) return FREE;

    // Treat expired paid plans as free for AI sizing.
    const plan = String(data.plan);
    const isPaid = plan !== "starter";
    if (isPaid && data.billing_cycle_end) {
      const end = new Date(data.billing_cycle_end as string).getTime();
      if (Number.isFinite(end) && end <= Date.now()) return FREE;
    }
    return TIER_BY_PLAN[plan] ?? FREE;
  } catch (e) {
    console.warn("aiTier lookup failed, defaulting to free:", e);
    return FREE;
  }
}

/** Convert a baseline word-count target into a tier-adjusted one. */
export function wordTargetFor(tier: TierConfig, baseline: number, kind: keyof TierConfig["wordTarget"]) {
  return Math.round(baseline * tier.wordTarget[kind]);
}
