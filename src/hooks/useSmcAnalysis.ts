import { useEffect, useMemo, useRef, useState } from 'react';
import { runSmc } from '@/lib/smcDetector';
import { dispatchSmcAlerts, resetSmcAlerts } from '@/lib/smcAlertDispatcher';
import type { SmcAdvanced, SmcCandle, SmcResult, SmcToggles } from '@/lib/smcTypes';

/**
 * Deterministic serialization of every setting that influences detection or
 * rendering. JSON.stringify with sorted keys guarantees:
 *   • cache invalidates on ANY toggle / threshold / color / alert change
 *   • object key ordering never produces false misses
 *   • additive fields to SmcAdvanced are covered automatically
 */
function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(stableStringify).join(',') + ']';
  const keys = Object.keys(value as Record<string, unknown>).sort();
  return '{' + keys.map(k => JSON.stringify(k) + ':' + stableStringify((value as Record<string, unknown>)[k])).join(',') + '}';
}

function hashConfig(t: SmcToggles, a: SmcAdvanced): string {
  return stableStringify({ t, a });
}

interface Options {
  enabled: boolean;
  candles: SmcCandle[];
  symbol: string;
  timeframe: string;
  toggles: SmcToggles;
  advanced: SmcAdvanced;
  /** Re-detect when this number changes (e.g. totalBars). */
  candleVersion: number;
}

export function useSmcAnalysis({ enabled, candles, symbol, timeframe, toggles, advanced, candleVersion }: Options) {
  const [result, setResult] = useState<SmcResult | null>(null);
  const lastKey = useRef<string>('');
  const lastScope = useRef<string>('');

  const cfgHash = useMemo(() => hashConfig(toggles, advanced), [toggles, advanced]);
  const anyOn = toggles.bos || toggles.choch || toggles.fvg || toggles.sweep || toggles.equalHL || toggles.obBull || toggles.obBear;

  useEffect(() => {
    const scope = `${symbol}|${timeframe}`;
    if (scope !== lastScope.current) {
      resetSmcAlerts(lastScope.current);
      lastScope.current = scope;
    }

    if (!enabled || !anyOn || candles.length < 5) {
      setResult(null);
      lastKey.current = '';
      return;
    }
    const lc = candles[candles.length - 1];
    // Include mutable OHLC of the live bar so wick-confirmation, live
    // sweep wicks, and live FVG mitigation re-run when the forming candle
    // changes. Length + last time alone would miss intra-bar updates.
    const key = `${scope}|${candles.length}|${lc?.time ?? 0}|${lc?.high ?? 0}|${lc?.low ?? 0}|${lc?.close ?? 0}|${cfgHash}`;
    if (key === lastKey.current) return;
    lastKey.current = key;

    try {
      const r = runSmc(candles, toggles, advanced, timeframe);
      if (r.ms > 50) {
        // eslint-disable-next-line no-console
        console.warn('[SMC] slow detection', r.ms, 'ms on', candles.length, 'candles');
      }
      setResult(r);
      try { dispatchSmcAlerts(scope, r, advanced); } catch (e) {
        // eslint-disable-next-line no-console
        console.warn('[SMC] alert dispatch failed', e);
      }
    } catch (err) {
      // eslint-disable-next-line no-console
      console.warn('[SMC] detection error', err);
      setResult(null);
    }
  }, [enabled, anyOn, candles, symbol, timeframe, cfgHash, candleVersion, toggles, advanced]);

  return result;
}
