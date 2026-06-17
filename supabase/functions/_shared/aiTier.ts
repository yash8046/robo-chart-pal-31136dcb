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
  label: "Pro Insight",
  model: null,
  chatModel: null,
  reportModel: null,
  promptAddendum: `

PRO TIER — RICHER, MORE DETAILED OUTPUT (paid subscriber):
- Expand the main "reasoning" paragraph to 6–8 sentences (vs. 3–4 for free).
- Cite at least 3 specific indicator values (e.g. "RSI 62", "MACD hist +0.4", "price 1.2% above SMA20") and call out at least one multi-indicator confluence.
- Reference at least one visible chart structure (trendline, support/resistance level, candle pattern) by approximate price.
- In any list field (keyFactors / positiveFactors / negativeFactors / observations), aim for 4–5 items (vs. 2–3 for free) and make each item one full descriptive sentence, not a 2-word label.
- Add an explicit "What to watch next" sentence at the end of the reasoning paragraph naming the next confirming/invalidating signal.
- Keep all language strictly observational and non-advisory — never predict, never recommend.`,
  wordTarget: { chat: 1.4, analyze: 1.5, report: 1.5 },
};

const ADVANCED: TierConfig = {
  tier: "advanced",
  label: "Elite Insight",
  model: null,
  chatModel: null,
  reportModel: null,
  promptAddendum: `

ELITE TIER — DEEPEST, INSTITUTIONAL-GRADE DETAIL (top subscriber):
- Expand the main "reasoning" paragraph to 9–12 sentences (vs. 3–4 for free), separately covering: trend, momentum, volatility, key support/resistance levels, volume profile, and sentiment. Each must be grounded in a numeric indicator observation (RSI value, MACD histogram delta, distance to SMA20/50, ATR multiple, ADX, etc.).
- Explicitly call out any visible candlestick or chart pattern (RSI divergence, Bollinger squeeze, EMA cross, double-top/bottom, breakout/breakdown) and an ATR-derived risk envelope (1× and 2× ATR ranges in price terms).
- In any list field (keyFactors / positiveFactors / negativeFactors / observations), aim for 5–7 items (vs. 2–3 for free). Each item must be a full descriptive sentence including the underlying numeric evidence.
- End the reasoning paragraph with TWO sentences: (1) the most likely "confirming" signal to watch and (2) the most likely "invalidating" signal to watch — both in observational language only.
- Mention at least one cross-timeframe note ("on the higher timeframe…") and one liquidity / volume observation when data permits.
- Keep all language strictly observational and non-advisory — never predict, never recommend, never use buy/sell phrasing.`,
  wordTarget: { chat: 1.8, analyze: 2, report: 2 },
};


// Both paid tiers (Pro and Elite) now receive the deepest, institutional-grade
// analysis. Free/Basic remain on the default.
const TIER_BY_PLAN: Record<string, TierConfig> = {
  starter: FREE,
  starter_plus: FREE,
  trader: ADVANCED,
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
