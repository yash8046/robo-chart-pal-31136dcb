import { useState, useCallback, useRef, useEffect } from 'react';
import { fetchYahooFinanceData } from '@/lib/yahooFinance';
import { type OHLCV, generateRuleBasedSignal, predictNextPrice } from '@/lib/technicalIndicators';
import { supabase } from '@/integrations/supabase/client';
import type { SentimentData, PriceRange, TimeHorizon } from './useAIAnalysis';
import { getSmartTTL, isOnCooldown, setCooldown, pruneStoredCache } from '@/lib/cacheUtils';
import { getUsdToInrRate } from '@/lib/exchangeRate';
import { isFeatureEnabled } from '@/lib/featureFlags';
import { runDeterministicAnalysis, commentaryContradictsBias } from '@/lib/analysis/confidenceEngine';
import type { AnalysisOutput } from '@/lib/analysis/types';
import { runAiJob, getAiJobPromise } from '@/lib/aiJobRunner';
import { buildAssetKey, fetchLatestJob, jobMeta, type AnalysisMeta, type JobStatus } from '@/lib/aiAnalysisJobs';
import { calculateAnalysisExpiry, freshnessState } from '@/lib/analysisExpiry';
import { displayStockSymbol } from '@/lib/displaySymbols';
import { applyLlmKeyFactors, applyLlmTwoSidedFactors } from '@/lib/analysis/keyFactors';
import { aiErrorMessage, aiPausedError } from '@/lib/aiErrors';

export interface StockAIResult {
  signal: 'buy' | 'sell' | 'hold';
  detailedSignal: string;
  confidence: number;
  reasoning: string;
  predictedMove: 'up' | 'down' | 'sideways';
  riskLevel: 'low' | 'medium' | 'high';
  keyFactors: string[];
  targetPrice: number | null;
  stopLoss: number | null;
  prediction: { predicted: number; direction: 'up' | 'down' | 'neutral'; strength: number };
  indicators: {
    rsi: number; macd: number; sma20: number; sma50: number;
    ema12: number; ema26: number; bbUpper: number; bbLower: number;
    atr: number; price: number; adx: number; vwap: number;
  };
  regime: { regime: string; adx: number; trendStrength: number; volatilityLevel: string };
  riskMetrics: {
    suggestedStopLoss: number;
    suggestedTakeProfit: number;
    positionSizePct: number;
    riskRewardRatio: number;
  };
  sentiment: SentimentData;
  positiveFactors: string[];
  negativeFactors: string[];
  priceRange: PriceRange | null;
  timeHorizon: TimeHorizon | null;
  volatilityCategory: 'low' | 'medium' | 'high' | null;
  aiTier?: 'free' | 'standard' | 'advanced' | null;
  modelConfidence?: number;
  timestamp: number;
  /** Set when no AI answered and this is the technical stand-in: the reason to show. */
  aiUnavailable?: string;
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

// Smart cache with market-aware TTL — persisted to localStorage so refreshes
// and re-navigations return the EXACT same AI result within the TTL window
// (the Gemini model is non-deterministic, so without this confidence values
// drift between page loads even when the market is closed).
const LS_PREFIX = 'aiCache:stock:v1:';
const cache = new Map<string, { result: StockAIResult; expiry: number }>();

function lsGet(key: string): { result: StockAIResult; expiry: number } | null {
  try {
    const raw = localStorage.getItem(LS_PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.expiry || parsed.expiry <= Date.now()) return null;
    return parsed;
  } catch { return null; }
}
const MAX_STORED_ANALYSES = 30;
function lsSet(key: string, entry: { result: StockAIResult; expiry: number }) {
  try { localStorage.setItem(LS_PREFIX + key, JSON.stringify(entry)); } catch {}
  // Expired analyses used to stay in storage forever, one key per
  // symbol+timeframe. Every read/write then paid for them on the WebView's
  // synchronous storage. Pruning keeps the cache useful but bounded.
  pruneStoredCache(LS_PREFIX, MAX_STORED_ANALYSES);
}
function readCache(key: string) {
  const mem = cache.get(key);
  if (mem && mem.expiry > Date.now()) return mem;
  const ls = lsGet(key);
  if (ls) { cache.set(key, ls); return ls; }
  return null;
}
function writeCache(key: string, entry: { result: StockAIResult; expiry: number }) {
  cache.set(key, entry);
  lsSet(key, entry);
}

function convertSignalPricesToInr<T extends ReturnType<typeof generateRuleBasedSignal>>(signal: T, rate: number): T {
  return {
    ...signal,
    indicators: {
      ...signal.indicators,
      price: signal.indicators.price * rate,
      macd: signal.indicators.macd * rate,
      macdSignal: signal.indicators.macdSignal * rate,
      sma20: signal.indicators.sma20 * rate,
      sma50: signal.indicators.sma50 * rate,
      ema12: signal.indicators.ema12 * rate,
      ema26: signal.indicators.ema26 * rate,
      bbUpper: signal.indicators.bbUpper * rate,
      bbLower: signal.indicators.bbLower * rate,
      bbMiddle: signal.indicators.bbMiddle * rate,
      atr: signal.indicators.atr * rate,
      vwap: signal.indicators.vwap * rate,
    },
    riskMetrics: {
      ...signal.riskMetrics,
      suggestedStopLoss: signal.riskMetrics.suggestedStopLoss * rate,
      suggestedTakeProfit: signal.riskMetrics.suggestedTakeProfit * rate,
    },
  };
}

export function useStockAIAnalysis(symbol: string, timeframe: string, marketRegion: 'IN' | 'US' = 'IN', yahooSymbol?: string) {
  const [result, setResult] = useState<StockAIResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [meta, setMeta] = useState<AnalysisMeta | null>(null);
  const [jobStatus, setJobStatus] = useState<JobStatus | null>(null);
  // Ticks every 30s so `isStale` recomputes without a manual refresh.
  const [, setStaleTick] = useState(0);

  const cacheKey = `${symbol}-${yahooSymbol || ''}-${timeframe}-${marketRegion}`;
  const assetKey = buildAssetKey({ assetType: 'stock', symbol, timeframe, marketRegion });

  // Hydrate from cache OR re-attach to an in-flight job whenever the key
  // changes. This is what makes "generate → go back → return" keep showing
  // the analyzing animation instead of resetting to the Generate button.
  const lastKey = useRef(cacheKey);
  useEffect(() => {
    const changed = cacheKey !== lastKey.current;
    lastKey.current = cacheKey;
    let cancelled = false;

    const cached = readCache(cacheKey);
    if (cached && cached.expiry > Date.now()) {
      setResult(cached.result);
      setError(null);
      setLoading(false);
    } else if (changed) {
      setResult(null);
      setMeta(null);
      setError(null);
      setLoading(false);
    }

    const inflight = getAiJobPromise<StockAIResult | void>(cacheKey);
    if (inflight) {
      setLoading(true);
      setJobStatus('processing');
      setError(null);
      if (changed) setResult(null);
      inflight
        .then(res => { if (!cancelled && res) setResult(res as StockAIResult); })
        .catch((e: any) => { if (!cancelled) setError(e?.message || 'AI analysis failed'); })
        .finally(() => { if (!cancelled) { setLoading(false); setJobStatus(null); } });
    }

    // Server-persisted state: a completed analysis (possibly generated on
    // another device / before a reload) or a job still processing.
    fetchLatestJob(assetKey).then(job => {
      if (cancelled || !job) return;
      setJobStatus(job.status);
      if (job.status === 'processing' || job.status === 'queued') {
        if (!getAiJobPromise(cacheKey)) setLoading(true);
        return;
      }
      if (job.status === 'completed' && job.result) {
        setMeta(jobMeta(job));
        if (!getAiJobPromise(cacheKey)) {
          setResult(job.result as StockAIResult);
          setLoading(false);
        }
      }
      if (job.status === 'failed') setLoading(false);
    });

    return () => { cancelled = true; };
  }, [cacheKey, assetKey]);


  // 30s tick so `isStale` (below) flips without user action.
  useEffect(() => {
    const id = window.setInterval(() => setStaleTick(t => t + 1), 30_000);
    return () => window.clearInterval(id);
  }, []);


  const analyze = useCallback(async (force = false): Promise<true | void> => {
    const cacheKey = `${symbol}-${yahooSymbol || ''}-${timeframe}-${marketRegion}`;

    // Check cooldown to prevent spam
    if (isOnCooldown(cacheKey)) {
      setError('Please wait before refreshing again');
      return;
    }

    // Check cache first with smart TTL
    const cached = force ? null : readCache(cacheKey);
    if (cached) {
      setResult(cached.result);
      // Cache hit still consumes a credit — signal caller to client-deduct.
      return true;
    }

    setCooldown(cacheKey);
    setLoading(true);
    setError(null);

    // The actual analysis pipeline — runs exactly once per (symbol,tf,region)
    // even if the user leaves the page and comes back mid-generation. The
    // background runner keeps the promise alive; the result lands in the
    // shared cache and, if the user isn't viewing this AI tab, a local
    // notification is fired.
    const runOnce = async (): Promise<StockAIResult | void> => {
      try {
        const analysisSymbol = yahooSymbol || symbol;
        const symbolIsYahoo = !!yahooSymbol || analysisSymbol.includes('.') || analysisSymbol.startsWith('^');
        const data = await fetchYahooFinanceData(analysisSymbol, timeframe, false, marketRegion, false, symbolIsYahoo);
        if (!data.candles || data.candles.length < 50) {
          throw new Error('Insufficient candle data');
        }

        const candles: OHLCV[] = data.candles.map(c => ({
          time: c.time, open: c.open, high: c.high, low: c.low, close: c.close, volume: c.volume,
        }));

        const rawRuleSignal = generateRuleBasedSignal(candles);
        const rawPrediction = predictNextPrice(candles);
        const conversionRate = marketRegion === 'US' ? await getUsdToInrRate().catch(() => 85.5) : 1;
        const ruleSignal = conversionRate === 1 ? rawRuleSignal : convertSignalPricesToInr(rawRuleSignal, conversionRate);
        const prediction = conversionRate === 1 ? rawPrediction : { ...rawPrediction, predicted: rawPrediction.predicted * conversionRate };

        if (isFeatureEnabled('ai_global_kill', false)) {
          throw aiPausedError();
        }

        const pairLabel = yahooSymbol || (marketRegion === 'US' ? symbol : `${symbol}.NS`);
        const { gateAi } = await import('@/lib/aiGate');
        if (!gateAi('AI Insight')) { setLoading(false); return; }
        const { data: aiData, error: fnError } = await supabase.functions.invoke('ai-analysis', {
          body: {
            indicators: ruleSignal.indicators,
            pair: pairLabel,
            timeframe,
            displayCurrencyLabel: 'INR (₹)',
            displayCurrencySymbol: '₹',
            ruleSignal: {
              signal: ruleSignal.signal,
              confidence: ruleSignal.confidence,
              reasons: ruleSignal.reasons,
            },
          },
        });

        if (fnError) throw fnError;
        if (aiData?.fallback) throw new Error('The AI service answered without an analysis');

        const ensemble = aiData.ensembleSignal;
        const ai = aiData.aiSignal;
        const ttl = getSmartTTL('stock');

        const deterministic = runDeterministicAnalysis({
          symbol,
          timeframe,
          candles,
          assetType: 'stock',
          marketRegion,
          sentimentRaw: aiData?.sentiment?.finalScore,
        });

        try {
          const { data: expl } = await supabase.functions.invoke('ai-explanation', {
            body: {
              symbol, timeframe, assetType: 'stock', marketRegion,
              marketStatus: deterministic.marketStatus,
              bias: deterministic.bias,
              confidence: deterministic.finalConfidence,
              factorScores: deterministic.factorScores,
              diagnostics: deterministic.diagnostics,
              indicators: ruleSignal.indicators,
              sentimentHeadlines: aiData?.sentiment?.news?.topHeadlines,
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
            const llmCommentary = expl.commentary ?? expl.summary ?? '';
            deterministic.commentary = commentaryContradictsBias(llmCommentary, deterministic.bias)
              ? deterministic.deterministicCommentary
              : (llmCommentary || deterministic.deterministicCommentary);
          } else {
            deterministic.commentary = deterministic.deterministicCommentary;
          }
        } catch { deterministic.commentary = deterministic.deterministicCommentary; }

        const legacySignal: 'buy' | 'sell' | 'hold' =
          deterministic.bias === 'BULLISH' ? 'buy' :
          deterministic.bias === 'BEARISH' ? 'sell' : 'hold';

        const detPositive = deterministic.classified.bullish.map(f => `${f.name}: ${f.detail}`);
        const detNegative = deterministic.classified.bearish.map(f => `${f.name}: ${f.detail}`);

        const newResult: StockAIResult = {
          signal: legacySignal,
          detailedSignal: deterministic.bias,
          confidence: deterministic.finalConfidence,
          reasoning: deterministic.commentary || ensemble?.reasoning || '',
          predictedMove: ai?.predictedMove ?? (deterministic.bias === 'BULLISH' ? 'up' : deterministic.bias === 'BEARISH' ? 'down' : 'sideways'),
          riskLevel: deterministic.riskLevel.toLowerCase() as 'low' | 'medium' | 'high',
          keyFactors: detPositive.concat(detNegative).slice(0, 5),
          targetPrice: null,
          stopLoss: null,
          prediction,
          indicators: ruleSignal.indicators,
          regime: ruleSignal.regime,
          riskMetrics: ruleSignal.riskMetrics,
          sentiment: aiData.sentiment || fallbackSentiment,
          positiveFactors: detPositive,
          negativeFactors: detNegative,
          priceRange: aiData.priceRange || null,
          timeHorizon: aiData.timeHorizon || null,
          volatilityCategory: (deterministic.diagnostics.volatilityRegime === 'low' ? 'low'
                              : deterministic.diagnostics.volatilityRegime === 'normal' ? 'medium' : 'high'),
          aiTier: aiData.aiTier || null,
          modelConfidence: typeof ai?.confidence === 'number' ? ai.confidence : undefined,
          timestamp: Date.now(),
          deterministic,
        };

        writeCache(cacheKey, { result: newResult, expiry: Date.now() + ttl });
        return newResult;
      } catch (e: any) {
        console.error(`Stock AI analysis error (${symbol}):`, e);
        // Technical stand-in for this visit only: storing it would show it as an AI
        // result later and charge credits for opening it again.
        try {
          const analysisSymbol = yahooSymbol || symbol;
          const symbolIsYahoo = !!yahooSymbol || analysisSymbol.includes('.') || analysisSymbol.startsWith('^');
          const data = await fetchYahooFinanceData(analysisSymbol, timeframe, false, marketRegion, false, symbolIsYahoo);
          const candles: OHLCV[] = data.candles.map(c => ({
            time: c.time, open: c.open, high: c.high, low: c.low, close: c.close, volume: c.volume,
          }));
          const rawRuleSignal = generateRuleBasedSignal(candles);
          const rawPrediction = predictNextPrice(candles);
          const conversionRate = marketRegion === 'US' ? await getUsdToInrRate().catch(() => 85.5) : 1;
          const ruleSignal = conversionRate === 1 ? rawRuleSignal : convertSignalPricesToInr(rawRuleSignal, conversionRate);
          const prediction = conversionRate === 1 ? rawPrediction : { ...rawPrediction, predicted: rawPrediction.predicted * conversionRate };

          const deterministic = runDeterministicAnalysis({
            symbol, timeframe, candles, assetType: 'stock', marketRegion,
          });
          const legacySignal: 'buy' | 'sell' | 'hold' =
            deterministic.bias === 'BULLISH' ? 'buy' :
            deterministic.bias === 'BEARISH' ? 'sell' : 'hold';

          const fallbackResult: StockAIResult = {
            signal: legacySignal,
            detailedSignal: deterministic.bias,
            confidence: deterministic.finalConfidence,
            reasoning: 'AI explanation unavailable — using deterministic technical analysis.',
            predictedMove: deterministic.bias === 'BULLISH' ? 'up' : deterministic.bias === 'BEARISH' ? 'down' : 'sideways',
            riskLevel: deterministic.riskLevel.toLowerCase() as 'low' | 'medium' | 'high',
            keyFactors: ruleSignal.reasons,
            targetPrice: null,
            stopLoss: null,
            prediction,
            indicators: ruleSignal.indicators,
            regime: ruleSignal.regime,
            riskMetrics: ruleSignal.riskMetrics,
            sentiment: fallbackSentiment,
            positiveFactors: [],
            negativeFactors: [],
            priceRange: null,
            timeHorizon: null,
            volatilityCategory: (deterministic.diagnostics.volatilityRegime === 'low' ? 'low'
                                : deterministic.diagnostics.volatilityRegime === 'normal' ? 'medium' : 'high'),
            timestamp: Date.now(),
            aiUnavailable: await aiErrorMessage(e, 'The AI did not answer. This is a technical analysis only.'),
            deterministic,
          };
          return fallbackResult;
        } catch {
          throw new Error('Failed to analyze stock data');
        }
      }
    };

    try {
      setJobStatus('processing');
      const outcome = await runAiJob<StockAIResult | void>(
        cacheKey,
        {
          assetType: 'stock',
          symbol,
          displaySymbol: displayStockSymbol(symbol),
          assetKey: buildAssetKey({ assetType: 'stock', symbol, timeframe, marketRegion }),
          timeframe,
        },
        runOnce,
        {
          force,
          isAiResult: (res) => !(res as StockAIResult).aiUnavailable,
          computeExpiry: (res) => calculateAnalysisExpiry({
            assetClass: 'stock',
            marketRegion,
            volatilityRegime: (res as StockAIResult)?.deterministic?.diagnostics?.volatilityRegime,
            dataTimestamp: (res as StockAIResult)?.timestamp,
          }),
          onCacheHit: (row) => {
            const m = jobMeta(row);
            if (m) {
              setMeta(m);
              writeCache(cacheKey, { result: row.result as StockAIResult, expiry: m.expiresAt });
            }
          },
          onPersisted: (row) => {
            const m = jobMeta(row);
            if (m) {
              setMeta(m);
              // Keep the local cache in lockstep with the server-side dynamic
              // expiry instead of the generic smart TTL.
              const r = readCache(cacheKey)?.result;
              if (r) writeCache(cacheKey, { result: r, expiry: m.expiresAt });
            }
          },
        },
      );
      if (!outcome) { setJobStatus(null); return; }
      setResult(outcome);
      setError(outcome.aiUnavailable ?? null);
      setJobStatus('completed');
    } catch (e) {
      setError(await aiErrorMessage(e, "AI Analysis couldn't be completed. Please try again."));
      setJobStatus('failed');
    } finally {
      setLoading(false);
    }
  }, [symbol, timeframe, marketRegion, yahooSymbol]);

  // Insight is "stale" once the cache TTL has elapsed since it was produced.
  // Component uses this to nudge the user to regenerate for a fresh reading.
  const staleAfterMs = getSmartTTL('stock');
  const isStale = !!result && (Date.now() - result.timestamp) > staleAfterMs;

  const freshness = meta ? freshnessState(meta.generatedAt, meta.expiresAt) : null;
  const isExpired = freshness === 'expired';

  return { result, loading, error, refresh: analyze, isStale, staleAfterMs, meta, jobStatus, freshness, isExpired };
}

