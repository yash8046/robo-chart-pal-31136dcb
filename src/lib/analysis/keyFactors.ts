// Key Factors helpers — exactly one market factor + one technical factor.
//
// The deterministic engine always fills the technical slot (and the market
// slot when it has a real sentiment / market-context reading). The LLM
// (`ai-explanation`) may supply a richer market/macro narrative — it is only
// applied when it actually returned one; it is never fabricated.
import type { AnalysisOutput, ClassifiedFactor, KeyFactorPair } from './types';

export interface LlmKeyFactors {
  market_factor?: string | null;
  technical_factor?: string | null;
}

function asFactor(name: string, detail: string, base?: ClassifiedFactor | null): ClassifiedFactor {
  return {
    name,
    detail,
    score: base?.score ?? null,
    bucket: base?.bucket ?? 'neutral',
  };
}

/** Merges LLM-produced factor text into a deterministic analysis, in place. */
export function applyLlmKeyFactors(analysis: AnalysisOutput, llm: LlmKeyFactors | null | undefined) {
  if (!analysis.keyFactors) analysis.keyFactors = { market: null, technical: null };
  const market = typeof llm?.market_factor === 'string' ? llm.market_factor.trim() : '';
  const technical = typeof llm?.technical_factor === 'string' ? llm.technical_factor.trim() : '';

  if (market) {
    analysis.keyFactors.market = asFactor('Market Factor', market, analysis.keyFactors.market);
  }
  if (technical && !analysis.keyFactors.technical) {
    analysis.keyFactors.technical = asFactor('Technical Factor', technical, null);
  }
}

/**
 * Backward-compatible read. Older stored analyses have no `keyFactors` (and
 * sometimes two technical factors in the bullish/bearish lists) — derive a
 * best-effort pair from the classified buckets so the UI never crashes.
 */
export function readKeyFactors(analysis: Partial<AnalysisOutput> | null | undefined): KeyFactorPair {
  const existing = analysis?.keyFactors;
  if (existing && (existing.market || existing.technical)) return existing;

  const c = analysis?.classified;
  const all: ClassifiedFactor[] = [
    ...(c?.bullish ?? []),
    ...(c?.bearish ?? []),
    ...(c?.neutral ?? []),
  ];
  const isMarket = (f: ClassifiedFactor) =>
    f.name === 'Sentiment' || f.name === 'Market Context' || f.name === 'Market Factor';
  return {
    market: all.find(isMarket) ?? null,
    technical: all.find(f => !isMarket(f)) ?? null,
  };
}

export function formatKeyFactor(f: ClassifiedFactor | null | undefined): string | null {
  if (!f) return null;
  const detail = (f.detail ?? '').trim();
  if (!detail) return null;
  // Generic wrapper names carry no user-facing meaning — show the text alone.
  if (f.name === 'Market Factor' || f.name === 'Technical Factor') return detail;
  return `${f.name}: ${detail}`;
}
