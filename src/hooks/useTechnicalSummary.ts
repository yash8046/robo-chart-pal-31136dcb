import { useState, useCallback } from 'react';
import { fetchYahooFinanceData } from '@/lib/yahooFinance';
import { generateTechnicalSummary, type TechnicalSummaryResult } from '@/lib/technicalSummaryEngine';
import type { OHLCV } from '@/lib/technicalIndicators';
import { runDeterministicAnalysis } from '@/lib/analysis/confidenceEngine';
import type { AnalysisOutput } from '@/lib/analysis/types';

export interface ExtendedTechnicalSummaryResult extends TechnicalSummaryResult {
  deterministic?: AnalysisOutput;
}

const cache = new Map<string, { result: ExtendedTechnicalSummaryResult; expiry: number }>();
const CACHE_TTL = 5 * 60 * 1000;

// Map deterministic bias + raw magnitude to the legacy 5-tier label so existing
// UI keeps working while the source of truth is now the institutional engine.
function biasToSummaryLabel(bias: AnalysisOutput['bias'], rawBias: number): TechnicalSummaryResult['summary'] {
  const mag = Math.abs(rawBias);
  if (bias === 'BULLISH') return mag >= 55 ? 'Strongly Bullish' : 'Bullish';
  if (bias === 'BEARISH') return mag >= 55 ? 'Strongly Bearish' : 'Bearish';
  return 'Neutral';
}

export function useTechnicalSummary(symbol: string, timeframe: string, marketRegion: 'IN' | 'US' = 'IN') {
  const [result, setResult] = useState<ExtendedTechnicalSummaryResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const analyze = useCallback(async () => {
    const cacheKey = `ts-${symbol}-${timeframe}-${marketRegion}`;
    const cached = cache.get(cacheKey);
    if (cached && cached.expiry > Date.now()) {
      setResult(cached.result);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const data = await fetchYahooFinanceData(symbol, timeframe, false, marketRegion);
      if (!data.candles || data.candles.length < 50) {
        setError('Insufficient data');
        setLoading(false);
        return;
      }
      const candles: OHLCV[] = data.candles.map(c => ({
        time: c.time, open: c.open, high: c.high, low: c.low, close: c.close, volume: c.volume,
      }));
      const summary = generateTechnicalSummary(candles);
      if (!summary) {
        setError('Not enough data for analysis');
        return;
      }
      // Overlay deterministic engine bias on the summary label so the
      // technical-summary surface aligns with the institutional engine.
      let deterministic: AnalysisOutput | undefined;
      try {
        deterministic = runDeterministicAnalysis({
          symbol, timeframe, candles, assetType: 'stock',
        });
      } catch { /* fall back to indicator-only summary */ }

      const merged: ExtendedTechnicalSummaryResult = {
        ...summary,
        summary: deterministic ? biasToSummaryLabel(deterministic.bias, deterministic.rawBias) : summary.summary,
        deterministic,
      };
      cache.set(cacheKey, { result: merged, expiry: Date.now() + CACHE_TTL });
      setResult(merged);
    } catch {
      setError('Failed to compute technical summary');
    } finally {
      setLoading(false);
    }
  }, [symbol, timeframe, marketRegion]);

  return { result, loading, error, analyze };
}
