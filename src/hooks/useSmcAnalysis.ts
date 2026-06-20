import { useEffect, useMemo, useRef, useState } from 'react';
import { runSmc } from '@/lib/smcDetector';
import type { SmcAdvanced, SmcCandle, SmcResult, SmcToggles } from '@/lib/smcTypes';

function hashConfig(t: SmcToggles, a: SmcAdvanced): string {
  return [
    +t.bos, +t.choch, +t.fvg, +t.sweep, +t.equalHL, +t.obBull, +t.obBear,
    a.bosSensitivity, a.fvgMinSizePct, a.maxZones,
    +a.autoCleanOldSignals, +a.showLabels, +a.compactMode, +a.mtfConfirm,
  ].join('|');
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

  const cfgHash = useMemo(() => hashConfig(toggles, advanced), [toggles, advanced]);
  const anyOn = toggles.bos || toggles.choch || toggles.fvg || toggles.sweep || toggles.equalHL || toggles.obBull || toggles.obBear;

  useEffect(() => {
    if (!enabled || !anyOn || candles.length < 5) {
      setResult(null);
      lastKey.current = '';
      return;
    }
    const last = candles[candles.length - 1]?.time ?? 0;
    const key = `${symbol}|${timeframe}|${candles.length}|${last}|${cfgHash}`;
    if (key === lastKey.current) return;
    lastKey.current = key;

    try {
      const r = runSmc(candles, toggles, advanced, timeframe);
      if (r.ms > 50) {
        // dev signal; analytics layer can pick this up later
        // eslint-disable-next-line no-console
        console.warn('[SMC] slow detection', r.ms, 'ms on', candles.length, 'candles');
      }
      setResult(r);
    } catch (err) {
      // eslint-disable-next-line no-console
      console.warn('[SMC] detection error', err);
      setResult(null);
    }
  }, [enabled, anyOn, candles, symbol, timeframe, cfgHash, candleVersion, toggles, advanced]);

  return result;
}
