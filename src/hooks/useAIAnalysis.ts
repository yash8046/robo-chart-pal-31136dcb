import { useState, useCallback, useEffect } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { type OHLCV, generateRuleBasedSignal, predictNextPrice, type TradeSignal } from '@/lib/technicalIndicators';
import { isFeatureEnabled } from '@/lib/featureFlags';
import { capMapCache, pruneStoredCache } from '@/lib/cacheUtils';
import { getCurrentLang } from '@/i18n';
import { runDeterministicAnalysis, commentaryContradictsBias } from '@/lib/analysis/confidenceEngine';
import type { AnalysisOutput } from '@/lib/analysis/types';
import { runAiJob, getAiJobPromise } from '@/lib/aiJobRunner';
import { buildAssetKey, fetchLatestJob, jobMeta, type AnalysisMeta, type JobStatus } from '@/lib/aiAnalysisJobs';
import { calculateAnalysisExpiry, freshnessState } from '@/lib/analysisExpiry';
import { applyLlmKeyFactors, applyLlmTwoSidedFactors } from '@/lib/analysis/keyFactors';
import { aiErrorMessage, aiPausedError } from '@/lib/aiErrors';

export interface SentimentData {
  news: { score: number; label: string; topHeadlines: string[] };
  social: { score: number; label: string; buzz: string };
  technical: { score: number; label: string };
  finalScore: number;
  manipulation_warning: string | null;
}

export interface PriceRange {
  low: number;
  high: number;
  lowPct: number;
  highPct: number;
}

export interface TimeHorizon {
  minDays: number;
  maxDays: number;
  label: string;
  catalyst: string | null;
}

export interface AIAnalysisResult {
  ruleBasedSignal: TradeSignal;
  aiSignal: {
    signal: string;
    confidence: number;
    reasoning: string;
    predictedMove: 'up' | 'down' | 'sideways';
    riskLevel: 'low' | 'medium' | 'high';
    keyFactors: string[];
    targetPrice: number | null;
    stopLoss: number | null;
  };
  ensembleSignal: {
    signal: string;
    detailedSignal: string;
    confidence: number;
    method: string;
    reasoning: string;
    factors: string[];
  };
  sentiment: SentimentData;
  positiveFactors: string[];
  negativeFactors: string[];
  prediction: {
    predicted: number;
    direction: 'up' | 'down' | 'neutral';
    strength: number;
  };
  priceRange: PriceRange | null;
  timeHorizon: TimeHorizon | null;
  volatilityCategory: 'low' | 'medium' | 'high' | null;
  aiTier?: 'free' | 'standard' | 'advanced' | null;
  /** Set when no AI answered and this is the technical stand-in: the reason to show. */
  aiUnavailable?: string;
  timestamp: number;
  /** Deterministic, code-driven analysis. Authoritative for bias and confidence. */
  deterministic?: AnalysisOutput;
}

const fallbackSentiment: SentimentData = {
  news: { score: 0, label: 'Neutral', topHeadlines: ['AI unavailable'] },
  social: { score: 0, label: 'Neutral', buzz: 'low' },
  technical: { score: 0, label: 'Neutral' },
  finalScore: 0,
  manipulation_warning: null,
};

// Cache: reuse results within 5 minutes
// Persisted to localStorage so confidence stays stable across reloads
// (the AI model is non-deterministic — without this, values drift on every refresh).
const LS_PREFIX = 'aiCache:crypto:v1:';
const cache = new Map<string, { result: AIAnalysisResult; expiry: number }>();
function readCache(key: string): { result: AIAnalysisResult; expiry: number } | null {
  const mem = cache.get(key);
  if (mem && mem.expiry > Date.now()) return mem;
  try {
    const raw = localStorage.getItem(LS_PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.expiry || parsed.expiry <= Date.now()) return null;
    cache.set(key, parsed);
    return parsed;
  } catch { return null; }
}
const MAX_STORED_ANALYSES = 30;
function writeCache(key: string, entry: { result: AIAnalysisResult; expiry: number }) {
  cache.set(key, entry);
  capMapCache(cache, MAX_STORED_ANALYSES);
  try { localStorage.setItem(LS_PREFIX + key, JSON.stringify(entry)); } catch {}
  pruneStoredCache(LS_PREFIX, MAX_STORED_ANALYSES);
}
const CACHE_TTL = 10 * 60 * 1000; // 10 min (was 5m)

export function useAIAnalysis(resumePair?: string, resumeTimeframe?: string) {
  const [analysis, setAnalysis] = useState<AIAnalysisResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [meta, setMeta] = useState<AnalysisMeta | null>(null);
  const [jobStatus, setJobStatus] = useState<JobStatus | null>(null);
  const [, setStaleTick] = useState(0);

  // Re-attach to a running job (or hydrate cache) whenever pair/timeframe
  // changes so navigating away and back keeps showing the analyzing
  // animation instead of resetting to the Generate button.
  const lang = getCurrentLang();
  const resumeKey = resumePair && resumeTimeframe ? `${resumePair}-${resumeTimeframe}-${lang}` : null;
  const resumeAssetKey = resumePair && resumeTimeframe
    ? buildAssetKey({ assetType: 'crypto', symbol: resumePair, timeframe: resumeTimeframe })
    : null;
  useEffect(() => {
    if (!resumeKey) return;
    let cancelled = false;

    const cached = readCache(resumeKey);
    if (cached) {
      setAnalysis(cached.result);
      setError(null);
      setLoading(false);
    } else {
      const inflight = getAiJobPromise<AIAnalysisResult>(resumeKey);
      if (inflight) {
        setLoading(true);
        setJobStatus('processing');
        setError(null);
        inflight
          .then(res => { if (!cancelled && res) setAnalysis(res as AIAnalysisResult); })
          .catch((e: any) => { if (!cancelled) setError(e?.message || 'AI analysis failed'); })
          .finally(() => { if (!cancelled) { setLoading(false); setJobStatus(null); } });
      } else {
        // No cache, no inflight: reset so caller can offer a fresh Generate button.
        setAnalysis(null);
        setMeta(null);
        setLoading(false);
      }
    }

    if (resumeAssetKey) {
      fetchLatestJob(resumeAssetKey).then(job => {
        if (cancelled || !job) return;
        setJobStatus(job.status);
        if (job.status === 'queued' || job.status === 'processing') {
          if (!getAiJobPromise(resumeKey)) setLoading(true);
          return;
        }
        if (job.status === 'completed' && job.result) {
          setMeta(jobMeta(job));
          if (!getAiJobPromise(resumeKey)) {
            setAnalysis(job.result as AIAnalysisResult);
            setLoading(false);
          }
        }
        if (job.status === 'failed') setLoading(false);
      });
    }

    return () => { cancelled = true; };
  }, [resumeKey, resumeAssetKey]);


  // 30s tick so `isStale` recomputes on its own.
  useEffect(() => {
    const id = window.setInterval(() => setStaleTick(t => t + 1), 30_000);
    return () => window.clearInterval(id);
  }, []);


  const analyze = useCallback(async (candles: OHLCV[], pair: string, timeframe: string, force = false): Promise<true | void> => {
    if (candles.length < 50) {
      setError('Need at least 50 candles for analysis');
      return;
    }

    // Check cache (language-scoped so different langs don't collide)
    const lang = getCurrentLang();
    const cacheKey = `${pair}-${timeframe}-${lang}`;
    const cached = force ? null : readCache(cacheKey);
    if (cached) {
      setAnalysis(cached.result);
      // Cache hit still consumes a credit — signal caller to client-deduct.
      return true;
    }

    setLoading(true);
    setError(null);

    const runOnce = async (): Promise<AIAnalysisResult> => {
      try {
        const ruleSignal = generateRuleBasedSignal(candles);
        const prediction = predictNextPrice(candles);

        if (isFeatureEnabled('ai_global_kill', false)) {
          throw aiPausedError();
        }

        const { gateAi } = await import('@/lib/aiGate');
        if (!gateAi('AI Insight')) { setLoading(false); return; }
        const { data, error: fnError } = await supabase.functions.invoke('ai-analysis', {
          body: {
            indicators: ruleSignal.indicators,
            pair,
            timeframe,
            lang,
            ruleSignal: {
              signal: ruleSignal.signal,
              confidence: ruleSignal.confidence,
              reasons: ruleSignal.reasons,
            },
          },
        });

        if (fnError) throw fnError;
        if (data?.fallback) throw new Error('The AI service answered without an analysis');

        const deterministic = runDeterministicAnalysis({
          symbol: pair, timeframe, candles, assetType: 'crypto',
          sentimentRaw: data?.sentiment?.finalScore,
        });
        try {
          const { data: expl } = await supabase.functions.invoke('ai-explanation', {
            body: {
              symbol: pair, timeframe, assetType: 'crypto',
              marketStatus: deterministic.marketStatus,
              bias: deterministic.bias,
              confidence: deterministic.finalConfidence,
              factorScores: deterministic.factorScores,
              diagnostics: deterministic.diagnostics,
              indicators: ruleSignal.indicators,
              sentimentHeadlines: data?.sentiment?.news?.topHeadlines,
            },
          });
          if (expl && !expl.error) {
            deterministic.keyDrivers = expl.keyDrivers ?? [];
            deterministic.riskFactors = expl.riskFactors ?? [];
            // Exactly one market + one technical key factor. The LLM supplies
            // the market/macro narrative (null when none is genuine); the
            // deterministic engine always owns the technical slot.
            applyLlmKeyFactors(deterministic, expl.key_factors);
            // Independent bullish + bearish evidence (technical / market /
            // fundamental / news) merged into the classified buckets so both
            // sides stay populated regardless of the overall bias.
            applyLlmTwoSidedFactors(deterministic, expl);
            const llm = expl.commentary ?? expl.summary ?? '';
            deterministic.commentary = commentaryContradictsBias(llm, deterministic.bias)
              ? deterministic.deterministicCommentary
              : (llm || deterministic.deterministicCommentary);
          } else {
            deterministic.commentary = deterministic.deterministicCommentary;
          }
        } catch { deterministic.commentary = deterministic.deterministicCommentary; }

        const detPositive = deterministic.classified.bullish.map(f => `${f.name}: ${f.detail}`);
        const detNegative = deterministic.classified.bearish.map(f => `${f.name}: ${f.detail}`);

        const result: AIAnalysisResult = {
          ruleBasedSignal: ruleSignal,
          aiSignal: data.aiSignal,
          ensembleSignal: {
            ...data.ensembleSignal,
            signal: deterministic.bias === 'BULLISH' ? 'buy' : deterministic.bias === 'BEARISH' ? 'sell' : 'hold',
            detailedSignal: deterministic.bias,
            confidence: deterministic.finalConfidence,
            reasoning: deterministic.commentary || data.ensembleSignal?.reasoning || '',
            factors: detPositive.concat(detNegative).slice(0, 5),
          },
          sentiment: data.sentiment || fallbackSentiment,
          positiveFactors: detPositive,
          negativeFactors: detNegative,
          prediction,
          priceRange: data.priceRange || null,
          timeHorizon: data.timeHorizon || null,
          volatilityCategory: (deterministic.diagnostics.volatilityRegime === 'low' ? 'low'
                              : deterministic.diagnostics.volatilityRegime === 'normal' ? 'medium' : 'high'),
          aiTier: data.aiTier || null,
          timestamp: Date.now(),
          deterministic,
        };
        writeCache(cacheKey, { result, expiry: Date.now() + CACHE_TTL });
        return result;
      } catch (e: any) {
        console.error('AI analysis error:', e);
        const ruleSignal = generateRuleBasedSignal(candles);
        const prediction = predictNextPrice(candles);
        const fallbackResult: AIAnalysisResult = {
          ruleBasedSignal: ruleSignal,
          aiSignal: {
            signal: ruleSignal.signal,
            confidence: ruleSignal.confidence,
            reasoning: 'AI unavailable — using technical analysis only.',
            predictedMove: prediction.direction === 'up' ? 'up' : prediction.direction === 'down' ? 'down' : 'sideways',
            riskLevel: 'medium',
            keyFactors: ruleSignal.reasons.slice(0, 3),
            targetPrice: null,
            stopLoss: null,
          },
          ensembleSignal: {
            signal: ruleSignal.signal,
            detailedSignal: ruleSignal.signal,
            confidence: ruleSignal.confidence,
            method: 'rule_only_fallback',
            reasoning: ruleSignal.reasons.join('. '),
            factors: ruleSignal.reasons,
          },
          sentiment: fallbackSentiment,
          positiveFactors: [],
          negativeFactors: [],
          prediction,
          priceRange: null,
          timeHorizon: null,
          volatilityCategory: null,
          timestamp: Date.now(),
          aiUnavailable: await aiErrorMessage(e, 'The AI did not answer. This is a technical analysis only.'),
        };
        return fallbackResult;
      }
    };

    try {
      setJobStatus('processing');
      const result = await runAiJob<AIAnalysisResult>(
        cacheKey,
        {
          assetType: 'crypto',
          symbol: pair,
          displaySymbol: pair.replace(/USDT$/, ''),
          assetKey: buildAssetKey({ assetType: 'crypto', symbol: pair, timeframe }),
          timeframe,
        },
        runOnce,
        {
          force,
          isAiResult: (res) => !res.aiUnavailable,
          computeExpiry: (res) => calculateAnalysisExpiry({
            assetClass: 'crypto',
            volatilityRegime: res?.deterministic?.diagnostics?.volatilityRegime,
            dataTimestamp: res?.timestamp,
          }),
          onCacheHit: (row) => {
            const m = jobMeta(row);
            if (m) {
              setMeta(m);
              writeCache(cacheKey, { result: row.result as AIAnalysisResult, expiry: m.expiresAt });
            }
          },
          onPersisted: (row) => {
            const m = jobMeta(row);
            if (m) {
              setMeta(m);
              const r = readCache(cacheKey)?.result;
              if (r) writeCache(cacheKey, { result: r, expiry: m.expiresAt });
            }
          },
        },
      );
      if (!result) { setJobStatus(null); return; }
      setAnalysis(result);
      setError(result.aiUnavailable ?? null);
      setJobStatus('completed');
    } catch (e) {
      setError(await aiErrorMessage(e, "AI Analysis couldn't be completed. Please try again."));
      setJobStatus('failed');
    } finally {
      setLoading(false);
    }
  }, []);

  const staleAfterMs = CACHE_TTL;
  const isStale = !!analysis && (Date.now() - analysis.timestamp) > staleAfterMs;
  const freshness = meta ? freshnessState(meta.generatedAt, meta.expiresAt) : null;
  const isExpired = freshness === 'expired';

  return { analysis, loading, error, analyze, isStale, staleAfterMs, meta, jobStatus, freshness, isExpired };
}
