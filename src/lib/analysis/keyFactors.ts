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

/**
 * Two-sided evidence merge.
 *
 * The deterministic engine buckets its factors purely by score sign, so a
 * strongly one-sided reading leaves the opposite bucket empty — which reads as
 * confirmation bias. The LLM generates bullish and bearish evidence
 * independently (across technical / market / fundamental / news categories);
 * this merges that evidence into the existing classified buckets the UI already
 * renders, without dropping any deterministic factor.
 */
export interface LlmSideFactor { category?: string | null; text?: string | null }

const CATEGORY_LABEL: Record<string, string> = {
  technical: 'Technical',
  market: 'Market',
  fundamental: 'Fundamental',
  news: 'News',
};

export function applyLlmTwoSidedFactors(
  analysis: AnalysisOutput,
  llm: { bullish_factors?: LlmSideFactor[] | null; bearish_factors?: LlmSideFactor[] | null } | null | undefined,
) {
  if (!analysis.classified) analysis.classified = { bullish: [], bearish: [], neutral: [] };
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  const seen = new Set<string>();
  for (const f of [...analysis.classified.bullish, ...analysis.classified.bearish, ...analysis.classified.neutral]) {
    seen.add(norm(`${f.name}${f.detail}`));
    seen.add(norm(f.detail ?? ''));
  }

  const merge = (items: LlmSideFactor[] | null | undefined, bucket: 'bullish' | 'bearish') => {
    if (!Array.isArray(items)) return;
    for (const item of items) {
      const text = typeof item?.text === 'string' ? item.text.trim() : '';
      if (!text) continue;
      // ADX measures trend STRENGTH, never direction — it can never be
      // bullish or bearish evidence.
      if (/\badx\b/i.test(text)) continue;
      const key = norm(text);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      const cat = (item?.category ?? 'technical').toString().toLowerCase();
      analysis.classified[bucket].push({
        name: CATEGORY_LABEL[cat] ?? 'Technical',
        detail: text,
        score: null,
        bucket,
      });
    }
  };

  merge(llm?.bullish_factors, 'bullish');
  merge(llm?.bearish_factors, 'bearish');
}
