import { useState, useCallback, useRef, useEffect } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { type OHLCV, generateRuleBasedSignal, predictNextPrice, computeOverallConfidence, type TradeSignal } from '@/lib/technicalIndicators';
import { isFeatureEnabled } from '@/lib/featureFlags';
import { getCurrentLang } from '@/i18n';
import { runDeterministicAnalysis, commentaryContradictsBias } from '@/lib/analysis/confidenceEngine';
import type { AnalysisOutput } from '@/lib/analysis/types';
import { runAiJob, getAiJobPromise } from '@/lib/aiJobRunner';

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
function writeCache(key: string, entry: { result: AIAnalysisResult; expiry: number }) {
  cache.set(key, entry);
  try { localStorage.setItem(LS_PREFIX + key, JSON.stringify(entry)); } catch {}
}
const CACHE_TTL = 10 * 60 * 1000; // 10 min (was 5m)

export function useAIAnalysis() {
  const [analysis, setAnalysis] = useState<AIAnalysisResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const analyze = useCallback(async (candles: OHLCV[], pair: string, timeframe: string): Promise<true | void> => {
    if (candles.length < 50) {
      setError('Need at least 50 candles for analysis');
      return;
    }

    // Check cache (language-scoped so different langs don't collide)
    const lang = getCurrentLang();
    const cacheKey = `${pair}-${timeframe}-${lang}`;
    const cached = readCache(cacheKey);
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
          throw new Error('AI disabled');
        }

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
        };
        writeCache(cacheKey, { result: fallbackResult, expiry: Date.now() + CACHE_TTL });
        return fallbackResult;
      }
    };

    try {
      const result = await runAiJob<AIAnalysisResult>(
        cacheKey,
        { assetType: 'crypto', symbol: pair, displaySymbol: pair.replace(/USDT$/, '') },
        runOnce,
      );
      setAnalysis(result);
    } catch (e: any) {
      setError(e?.message || 'AI analysis failed');
    } finally {
      setLoading(false);
    }
  }, []);

  return { analysis, loading, error, analyze };
}
