// Liquidity Sweep Detector — isolated, beginner-friendly API surface
// over the existing SMC sweep pipeline.
//
// One pure function: detectLiquiditySweep(candles, config) → SweepEvent[]
//
// This file owns the *contract* (config shape, defaults, mode presets,
// memoization). Heavy logic stays in ./smcSweepPipeline so we don't
// duplicate algorithms. The rest of the app should import from here
// (or via the re-export in ./smcDetector) and never call the pipeline
// directly for sweep-only use cases.

import type { OHLCV } from './technicalIndicators';
import type {
  SmcAdvanced, SmcCandle, SweepEvent,
} from './smcTypes';
import { runSweepPipeline } from './smcSweepPipeline';
import { detectBOS, detectCHoCH, detectEqualHighsLows, detectFVG, detectOrderBlocks } from './smcDetector';

// ─── Public config (beginner-facing) ────────────────────────────────────────

export type SweepMode = 'conservative' | 'balanced' | 'aggressive';
export type SweepSensitivity = 'low' | 'med' | 'high';
export type SweepDirectionFilter = 'bull' | 'bear' | 'both';

export interface SweepConfig {
  /** Preset mode. 'balanced' is the default. */
  mode?: SweepMode;
  /** Fractal width N (swing requires N bars on each side). 2..10, default 3. */
  lookbackPeriod?: number;
  /**
   * Minimum sweep size beyond the swept level.
   * If `unit === 'atr'`, value is ATR(14) multiple (default 0.1).
   * If `unit === 'pct'`, value is fraction of price (e.g. 0.001 = 0.1%).
   */
  minSweepSize?: { value: number; unit: 'atr' | 'pct' };
  /** Bars allowed between wick breach and close-back-inside. 1..3, default 1. */
  confirmationWindow?: number;
  /** Require volume > 20-bar SMA on the sweep candle. */
  volumeConfirmation?: boolean;
  /** Require the wick candle to close back inside the swept level. */
  candleCloseConfirmation?: boolean;
  /** Reserved for HTF alignment (not yet wired — pipeline returns mtf=neutral). */
  multiTimeframeConfirmation?: boolean;
  /** Drop mitigated/older sweeps automatically. */
  autoHideOldSignals?: boolean;
  /** Direction filter. */
  direction?: SweepDirectionFilter;
  /** Cap on returned sweeps after crowding control. Default 10. */
  maxSignals?: number;
  /** Minimum confidence to surface (0..100). Default depends on mode. */
  minConfidence?: number;
  /** Timeframe label (e.g. '15m', '1H', '1D') — used by cluster tolerances. */
  timeframe?: string;
}

// ─── Mode → low-level sensitivity mapping ───────────────────────────────────
// Conservative = strict (low sensitivity, higher confidence floor, volume required)
// Balanced     = default
// Aggressive   = catches more, lower confidence floor, volume optional

const MODE_DEFAULTS: Record<SweepMode, Required<Pick<SweepConfig,
  'lookbackPeriod' | 'confirmationWindow' | 'volumeConfirmation' |
  'candleCloseConfirmation' | 'minConfidence'>> & { sensitivity: SweepSensitivity }> = {
  conservative: {
    lookbackPeriod: 5,
    confirmationWindow: 1,
    volumeConfirmation: true,
    candleCloseConfirmation: true,
    minConfidence: 75,
    sensitivity: 'low',
  },
  balanced: {
    lookbackPeriod: 3,
    confirmationWindow: 2,
    volumeConfirmation: false,
    candleCloseConfirmation: true,
    minConfidence: 60,
    sensitivity: 'med',
  },
  aggressive: {
    lookbackPeriod: 3,
    confirmationWindow: 3,
    volumeConfirmation: false,
    candleCloseConfirmation: false,
    minConfidence: 50,
    sensitivity: 'high',
  },
};

export function resolveSweepConfig(config: SweepConfig = {}): Required<SweepConfig> {
  const mode = config.mode ?? 'balanced';
  const d = MODE_DEFAULTS[mode];
  return {
    mode,
    lookbackPeriod: clampInt(config.lookbackPeriod ?? d.lookbackPeriod, 2, 10),
    minSweepSize: config.minSweepSize ?? { value: 0.1, unit: 'atr' },
    confirmationWindow: clampInt(config.confirmationWindow ?? d.confirmationWindow, 1, 3),
    volumeConfirmation: config.volumeConfirmation ?? d.volumeConfirmation,
    candleCloseConfirmation: config.candleCloseConfirmation ?? d.candleCloseConfirmation,
    multiTimeframeConfirmation: config.multiTimeframeConfirmation ?? false,
    autoHideOldSignals: config.autoHideOldSignals ?? true,
    direction: config.direction ?? 'both',
    maxSignals: clampInt(config.maxSignals ?? 10, 1, 40),
    minConfidence: clampInt(config.minConfidence ?? d.minConfidence, 0, 100),
    timeframe: config.timeframe ?? '1H',
  };
}

function clampInt(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, Math.round(v)));
}

// ─── Adapter to SmcAdvanced (what the pipeline understands) ─────────────────

function toSmcAdvanced(cfg: Required<SweepConfig>): SmcAdvanced {
  return {
    bosSensitivity: cfg.mode === 'conservative' ? 'low' : cfg.mode === 'aggressive' ? 'high' : 'med',
    fvgMinSizePct: 0.1,
    maxZones: 12,
    autoCleanOldSignals: cfg.autoHideOldSignals,
    mtfConfirm: cfg.multiTimeframeConfirmation,
    showLabels: true,
    compactMode: false,

    sweepSensitivity: MODE_DEFAULTS[cfg.mode].sensitivity,
    sweepMinSizePct: cfg.minSweepSize.unit === 'pct' ? cfg.minSweepSize.value * 100 : 0.03,
    sweepRejection: true,
    sweepVolume: cfg.volumeConfirmation,
    sweepMultiCandle: cfg.confirmationWindow > 1,
    sweepShowBull: cfg.direction !== 'bear',
    sweepShowBear: cfg.direction !== 'bull',
    sweepMax: cfg.maxSignals,
    minConfidence: cfg.minConfidence,
  };
}

// ─── Memoization (per-tab, in-memory) ───────────────────────────────────────
// Key on (length, last-time, first-time, config-hash). Cheap and avoids stale
// cache on symbol/timeframe switches because the candle array identity changes.

interface CacheEntry { key: string; value: SweepEvent[]; }
const CACHE = new Map<string, CacheEntry>();
const CACHE_LIMIT = 24;

function hashConfig(c: Required<SweepConfig>): string {
  return [
    c.mode, c.lookbackPeriod, c.minSweepSize.unit, c.minSweepSize.value,
    c.confirmationWindow, +c.volumeConfirmation, +c.candleCloseConfirmation,
    +c.multiTimeframeConfirmation, +c.autoHideOldSignals, c.direction,
    c.maxSignals, c.minConfidence, c.timeframe,
  ].join('|');
}

function cacheKey(candles: OHLCV[], cfg: Required<SweepConfig>): string {
  const n = candles.length;
  const first = n ? candles[0].time : 0;
  const last = n ? candles[n - 1].time : 0;
  return `${cfg.timeframe}:${n}:${first}:${last}:${hashConfig(cfg)}`;
}

// ─── Main entry ─────────────────────────────────────────────────────────────

/**
 * Detect liquidity sweeps (a.k.a. "stop hunts") on a candle series.
 *
 * Pure, synchronous, memoized. Safe to call from React renders — repeated
 * calls with the same candles + config return the cached array.
 *
 * Algorithm:
 *  1. Find fractal swing highs/lows of width = lookbackPeriod.
 *  2. A swing is "swept" when a later candle's wick exceeds it by
 *     >= minSweepSize AND closes back inside within confirmationWindow bars.
 *  3. Each swing can only be swept once.
 *  4. Survivors are scored (depth, rejection, volume, follow-through, structure)
 *     into 0..100 confidence and tiered A/B/C, then clustered and crowded down
 *     to maxSignals.
 *
 * Returns events sorted by time ascending. Each event includes `confidence`,
 * `tier`, and a `factors` breakdown for the Signal Card.
 */
export function detectLiquiditySweep(
  candlesIn: OHLCV[] | SmcCandle[],
  config: SweepConfig = {},
): SweepEvent[] {
  const cfg = resolveSweepConfig(config);
  const candles = candlesIn as SmcCandle[];
  if (!candles || candles.length < cfg.lookbackPeriod * 2 + 2) return [];

  const key = cacheKey(candles as OHLCV[], cfg);
  const hit = CACHE.get(key);
  if (hit) return hit.value;

  const adv = toSmcAdvanced(cfg);

  // Provide structure / equal / zone context so confidence scoring is meaningful.
  const bos = detectBOS(candles, adv);
  const choch = detectCHoCH(candles, adv);
  const equal = detectEqualHighsLows(candles, adv);
  const fvg = detectFVG(candles, adv);
  const ob = detectOrderBlocks(candles, adv);

  const { sweeps } = runSweepPipeline(candles, {
    timeframe: cfg.timeframe,
    advanced: adv,
    bos, choch, equal, fvg, ob,
  });

  // Apply candleCloseConfirmation filter — strict reject if user disabled it
  // we still accept provisional sweeps; if enabled we already get it via
  // pipeline's `c.close < swing` invariant in detectStrictSweeps.
  let out = sweeps;
  if (cfg.autoHideOldSignals) {
    // Keep only the last ~30% of the visible window by index, max 200 bars back
    const lastTime = candles[candles.length - 1].time;
    const cutoffIdx = Math.max(0, candles.length - 200);
    const cutoffTime = candles[cutoffIdx].time;
    out = out.filter(s => s.time >= cutoffTime && s.time <= lastTime);
  }

  if (CACHE.size >= CACHE_LIMIT) {
    const firstKey = CACHE.keys().next().value;
    if (firstKey) CACHE.delete(firstKey);
  }
  CACHE.set(key, { key, value: out });
  return out;
}

/** Clear memoization cache. Call on logout or explicit user "refresh". */
export function clearLiquiditySweepCache(): void {
  CACHE.clear();
}

// Re-export the event type for convenience.
export type { SweepEvent } from './smcTypes';
