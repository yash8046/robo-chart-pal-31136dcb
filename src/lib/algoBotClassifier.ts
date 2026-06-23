// Intelligent rule-based classifier for Algo Bot requests.
// Maps a raw user prompt → pricing tier (chat=1cr, analyze=2cr, report=3cr).
// Used both client-side (live cost preview) and mirrored server-side (truth).

export type BotMode = 'chat' | 'analyze' | 'report';

export const COST_BY_MODE: Record<BotMode, number> = { chat: 1, analyze: 2, report: 3 };

// Advanced — long-form structured outputs, exports, multi-stock comparisons, plans.
const ADVANCED_PATTERNS: RegExp[] = [
  /\b(full|detailed|comprehensive|deep|in[- ]depth|complete)\s+(report|analysis|breakdown|review|plan)\b/i,
  /\b(generate|create|build|make|prepare|produce|export|download)\s+(a\s+)?(report|pdf|document|plan|strategy|summary|brief)\b/i,
  /\b(pdf|downloadable|export(ed)?\s+report)\b/i,
  /\b(trading\s+plan|investment\s+plan|action\s+plan|weekly\s+report|monthly\s+report|performance\s+report)\b/i,
  /\bcompare\b.*\b(stocks?|tickers?|symbols?|holdings?|positions?|portfolios?)\b/i,
  /\b(compare|vs\.?|versus)\b.*\b(\w+)\b.*\b(\w+)\b.*\b(\w+)\b/i, // 3+ tokens compared
  /\b(predict(ion)?|forecast|projection)\b/i,
  /\b(strategy\s+(builder|generation|generator|summary))\b/i,
  /\b(multi[- ]?step|multi[- ]?stock|side[- ]by[- ]side)\b/i,
  /\bforensic\b/i,
];

// Medium — portfolio-aware analysis, risk, red flags, allocation, sentiment, single-stock deep-dive.
const MEDIUM_PATTERNS: RegExp[] = [
  /\b(analyze|analyse|analysis|assess|evaluate|review|audit|scan)\b/i,
  /\b(red\s*flags?|risk(s|y)?|exposure|concentration|drawdown|volatility)\b/i,
  /\b(diversif(y|ication|ied)|allocation|rebalanc(e|ing)|weighting)\b/i,
  /\b(portfolio|holdings?|positions?)\b.*\b(health|check|status|breakdown|overview|summary|underperform|losing|losses|down|gains?)\b/i,
  /\b(why\s+is\s+my\s+(portfolio|stock|holding|position))\b/i,
  /\b(sentiment|trend|momentum|outlook)\s+(analysis|overview|check|of|for)\b/i,
  /\b(detect|find|identify|spot|flag)\b.*\b(red\s*flags?|risks?|issues?|problems?|concerns?)\b/i,
  /\b(performance|p&?l|profit\s*(and|&)\s*loss)\b.*\b(portfolio|holdings?|positions?|stock)\b/i,
];

// Simple — definitions, education, quick conversational.
const SIMPLE_HINT_PATTERNS: RegExp[] = [
  /^\s*(what|who|when|where|why|how|explain|define|meaning|difference|tell\s+me\s+about)\b/i,
  /\b(is|are)\s+(rsi|macd|ema|sma|atr|bollinger|stochastic|fibonacci|vwap|adx|cci|obv)\b/i,
];

export interface ClassificationResult {
  mode: BotMode;
  cost: number;
  reasons: string[];
}

export function classifyRequest(rawInput: string): ClassificationResult {
  const text = (rawInput || '').trim();
  if (!text) return { mode: 'chat', cost: 1, reasons: ['empty'] };

  const reasons: string[] = [];
  const lower = text.toLowerCase();
  const wordCount = text.split(/\s+/).length;

  // Multi-intent: pick the highest tier detected.
  const advancedHit = ADVANCED_PATTERNS.find((re) => re.test(text));
  if (advancedHit) reasons.push(`advanced:${advancedHit.source.slice(0, 32)}`);

  const mediumHit = MEDIUM_PATTERNS.find((re) => re.test(text));
  if (mediumHit) reasons.push(`medium:${mediumHit.source.slice(0, 32)}`);

  const simpleHit = SIMPLE_HINT_PATTERNS.find((re) => re.test(text));
  if (simpleHit) reasons.push(`simple:${simpleHit.source.slice(0, 24)}`);

  // Length heuristic — very long prompts likely need a heavier response.
  if (wordCount > 80) {
    reasons.push(`long:${wordCount}w`);
  }

  if (advancedHit || (wordCount > 120 && mediumHit)) {
    return { mode: 'report', cost: 3, reasons };
  }

  if (mediumHit || /\b(my\s+(portfolio|holdings?|positions?))\b/i.test(lower)) {
    if (!simpleHit || /\bportfolio|risk|red\s*flags?|allocation\b/i.test(lower)) {
      return { mode: 'analyze', cost: 2, reasons };
    }
  }

  // Fallback: cheaper tier (never overcharge).
  return { mode: 'chat', cost: 1, reasons };
}

// When user explicitly picked a mode (quick action / pill), respect upgrades but
// auto-upgrade if the prompt itself signals a higher tier. Never silently downgrade.
export function reconcileMode(userPicked: BotMode, classified: BotMode): BotMode {
  const order: BotMode[] = ['chat', 'analyze', 'report'];
  return order[Math.max(order.indexOf(userPicked), order.indexOf(classified))];
}
