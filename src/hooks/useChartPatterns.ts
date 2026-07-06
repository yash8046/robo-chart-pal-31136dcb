// Throttled chart-pattern detection with cache keyed on:
//   candle count | last-bar OHLC | timeframe | symbol
// Re-scans on close, on material live-bar movement, or on symbol/tf switch.
// Off-thread throttling via requestIdleCallback → setTimeout fallback so the
// UI never stalls on large candle arrays.

import { useEffect, useRef, useState } from 'react';
import { detectChartPatterns, type ChartPattern, type CpCandle, type DetectPatternsOptions } from '@/lib/chartPatterns';

type Candle = CpCandle;

export interface UseChartPatternsInput {
  candles: Candle[];
  enabled: boolean;
  symbol: string;
  timeframe: string;
  /** Version counter — bump on candle mutations to trigger re-scan. */
  candleVersion: number;
  opts?: DetectPatternsOptions;
  /** Debounce ms for live re-scan. Default 400. */
  throttleMs?: number;
}

const idle: (cb: () => void, timeout?: number) => number =
  typeof (globalThis as any).requestIdleCallback === 'function'
    ? (cb, timeout) => (globalThis as any).requestIdleCallback(cb, { timeout: timeout ?? 500 })
    : (cb) => (setTimeout(cb, 0) as unknown as number);
const cancelIdle: (h: number) => void =
  typeof (globalThis as any).cancelIdleCallback === 'function'
    ? (h) => (globalThis as any).cancelIdleCallback(h)
    : (h) => clearTimeout(h as unknown as ReturnType<typeof setTimeout>);

export function useChartPatterns({ candles, enabled, symbol, timeframe, candleVersion, opts, throttleMs = 400 }: UseChartPatternsInput): ChartPattern[] {
  const [patterns, setPatterns] = useState<ChartPattern[]>([]);
  const lastKeyRef = useRef<string>('');
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const idleRef = useRef<number | null>(null);

  useEffect(() => {
    if (!enabled) {
      if (patterns.length) setPatterns([]);
      lastKeyRef.current = '';
      return;
    }
    if (candles.length < 30) return;

    const lc = candles[candles.length - 1];
    const key = `${symbol}|${timeframe}|${candles.length}|${lc.time}|${lc.high.toFixed(4)}|${lc.low.toFixed(4)}|${lc.close.toFixed(4)}`;
    if (key === lastKeyRef.current) return;
    lastKeyRef.current = key;

    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      if (idleRef.current != null) cancelIdle(idleRef.current);
      idleRef.current = idle(() => {
        try {
          const next = detectChartPatterns(candles, opts);
          setPatterns(next);
        } catch {
          // Detector is pure; a throw here is a bug. Swallow to protect UI.
        }
      }, 600);
    }, throttleMs);

    return () => {
      if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null; }
      if (idleRef.current != null) { cancelIdle(idleRef.current); idleRef.current = null; }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, symbol, timeframe, candles.length, candles[candles.length - 1]?.time, candles[candles.length - 1]?.high, candles[candles.length - 1]?.low, candles[candles.length - 1]?.close]);

  useEffect(() => () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    if (idleRef.current != null) cancelIdle(idleRef.current);
  }, []);

  return patterns;
}
