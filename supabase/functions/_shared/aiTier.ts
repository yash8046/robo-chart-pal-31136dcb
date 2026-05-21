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
  // Use the same default (free) model for speed parity. Differentiation is
  // purely in the reasoning paragraph depth via promptAddendum.
  model: null,
  chatModel: null,
  reportModel: null,
  promptAddendum: `

TRADER TIER — RICHER FIRST PARAGRAPH:
- Expand ONLY the main "reasoning" paragraph to 5–7 sentences (vs. 3–4 for free), citing specific indicator values and at least one multi-indicator confluence note.
- Keep keyFactors / positiveFactors / negativeFactors counts the same as free tier.
- Keep all language strictly observational and non-advisory.`,
  wordTarget: { chat: 1, analyze: 1, report: 1 },
};

const ADVANCED: TierConfig = {
  tier: "advanced",
  label: "Pro Insight",
  // Use the same default (free) model for speed parity. Differentiation is
  // purely in the reasoning paragraph depth via promptAddendum.
  model: null,
  chatModel: null,
  reportModel: null,
  promptAddendum: `

PRO TIER — DEEPEST FIRST PARAGRAPH:
- Expand ONLY the main "reasoning" paragraph to 8–10 sentences (vs. 3–4 for free), separately covering trend, momentum, volatility, key levels and sentiment, each grounded in a numeric indicator observation (RSI value, MACD histogram delta, distance to SMA, ATR multiple, etc.).
- Reference any visible candlestick/chart pattern (e.g. RSI divergence, Bollinger squeeze) and an ATR-derived risk envelope (1×/2× ATR) inside that same paragraph.
- Keep keyFactors / positiveFactors / negativeFactors counts the same as free tier.
- Keep all language strictly observational and non-advisory — never predict, never recommend.`,
  wordTarget: { chat: 1, analyze: 1, report: 1 },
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
