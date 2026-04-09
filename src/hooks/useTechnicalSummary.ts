import { useState, useCallback, useRef } from 'react';
import { fetchYahooFinanceData } from '@/lib/yahooFinance';
import { generateTechnicalSummary, type TechnicalSummaryResult } from '@/lib/technicalSummaryEngine';
import type { OHLCV } from '@/lib/technicalIndicators';

const cache = new Map<string, { result: TechnicalSummaryResult; expiry: number }>();
const CACHE_TTL = 5 * 60 * 1000;

export function useTechnicalSummary(symbol: string, timeframe: string, marketRegion: 'IN' | 'US' = 'IN') {
  const [result, setResult] = useState<TechnicalSummaryResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const analyze = useCallback(async () => {
    const cacheKey = `ts-${symbol}-${timeframe}`;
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
      if (summary) {
        cache.set(cacheKey, { result: summary, expiry: Date.now() + CACHE_TTL });
        setResult(summary);
      } else {
        setError('Not enough data for analysis');
      }
    } catch {
      setError('Failed to compute technical summary');
    } finally {
      setLoading(false);
    }
  }, [symbol, timeframe, marketRegion]);

  return { result, loading, error, analyze };
}
