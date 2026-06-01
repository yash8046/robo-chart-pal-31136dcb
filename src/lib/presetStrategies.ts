// Built-in preset strategies as fully fleshed StrategyDefinitions.
// These run through the custom rule engine (runCustomStrategy) instead of
// the legacy AI-ensemble path, giving each preset its own distinct logic
// rather than just tweaked confidence dials.
//
// Bump the version when you change a preset's defaults — saved strategies
// stamped with the older version can surface an "update available" hint.

import type { StrategyDefinition } from './strategyEngine';

/** Current schema version for all built-in preset strategies. Bump when
 *  changing rules or risk parameters. */
export const PRESET_STRATEGY_VERSION = 2;

/** Stable preset IDs. The AI Ensemble preset is intentionally NOT here —
 *  it stays on the legacy ensemble engine because it blends 4 signals with
 *  a confidence score, which doesn't reduce to a clean rule tree. */
export type PresetStrategyId =
  | 'trend_follow'
  | 'mean_revert'
  | 'momentum'
  | 'conservative'
  | 'aggressive'
  | 'scalper';

export const PRESET_STRATEGIES: Record<PresetStrategyId, StrategyDefinition> = {
  // ----- Trend Following -----
  // Long when fast EMA crosses above slow EMA AND price is above 50 SMA
  // (regime filter). Exit on opposite cross. Wider ATR stops to ride trends.
  trend_follow: {
    name: 'Trend Following',
    description: 'EMA 20/50 crossover with 200 SMA regime filter. Rides medium-term trends.',
    market: 'stocks',
    presetId: 'trend_follow',
    presetVersion: PRESET_STRATEGY_VERSION,
    indicators: [
      { type: 'EMA', params: { period: 20 } },
      { type: 'EMA', params: { period: 50 } },
      { type: 'SMA', params: { period: 200 } },
      { type: 'ATR', params: { period: 14 } },
    ],
    entryConditions: [
      { id: 'tf-e1', left: 'ema1', operator: 'crosses_above', right: 'ema2' },
      { id: 'tf-e2', left: 'price', operator: '>', right: 'sma1' },
    ],
    exitConditions: [
      { id: 'tf-x1', left: 'ema1', operator: 'crosses_below', right: 'ema2' },
    ],
    entryLogic: 'AND',
    exitLogic: 'AND',
    stopLoss: { type: 'atr', value: 2.5 },
    takeProfit: { type: 'rr_ratio', value: 4 },
    initialCapital: 100000,
    positionSizePct: 15,
    commissionPct: 0.001,
    slippagePct: 0.0005,
    // Trend-followers thrive in trending markets, get whipsawed in ranges,
    // and need wider stops in volatile regimes. Auto-tuned per detected regime.
    regimeVariants: {
      trending: {
        stopLoss: { type: 'atr', value: 3 },
        takeProfit: { type: 'rr_ratio', value: 5 },
        trailingStop: { type: 'atr', value: 3 },
      },
      ranging: {
        positionSizePct: 8, // smaller bets — strategy is out of its element
        stopLoss: { type: 'atr', value: 1.8 },
        takeProfit: { type: 'rr_ratio', value: 2 },
      },
      volatile: {
        stopLoss: { type: 'atr', value: 3.5 },
        takeProfit: { type: 'rr_ratio', value: 3 },
        breakEvenAt: { type: 'rr_ratio', value: 1 }, // lock to BE early
      },
    },
  },

  // ----- Mean Reversion -----
  // Long when price dips below lower Bollinger AND RSI is oversold.
  // Exit at middle band (mean). Tight % stop because reversals fail fast.
  mean_revert: {
    name: 'Mean Reversion',
    description: 'Bollinger lower-band touch with RSI oversold. Exits at the 20 SMA mean.',
    market: 'stocks',
    presetId: 'mean_revert',
    presetVersion: PRESET_STRATEGY_VERSION,
    indicators: [
      { type: 'BollingerBands', params: { period: 20, stdDev: 2 } },
      { type: 'SMA', params: { period: 20 } },
      { type: 'RSI', params: { period: 14 } },
    ],
    entryConditions: [
      { id: 'mr-e1', left: 'price', operator: '<', right: 'bb_lower' },
      { id: 'mr-e2', left: 'rsi', operator: '<', right: 'value', rightValue: 30 },
    ],
    exitConditions: [
      { id: 'mr-x1', left: 'price', operator: '>', right: 'sma1' },
      { id: 'mr-x2', left: 'rsi', operator: '>', right: 'value', rightValue: 70 },
    ],
    entryLogic: 'AND',
    exitLogic: 'OR',
    stopLoss: { type: 'percentage', value: 2 },
    takeProfit: { type: 'rr_ratio', value: 2 },
    initialCapital: 100000,
    positionSizePct: 12,
    commissionPct: 0.001,
    slippagePct: 0.0008,
    // Mean reversion is a range-market strategy. In trends/vol it gets run
    // over — shrink size and tighten exits so losers don't compound.
    regimeVariants: {
      ranging: {
        positionSizePct: 18, // size up when conditions favor reversion
        takeProfit: { type: 'rr_ratio', value: 2.5 },
      },
      trending: {
        positionSizePct: 5, // tiny bets against the trend
        stopLoss: { type: 'percentage', value: 1.2 },
      },
      volatile: {
        positionSizePct: 6,
        stopLoss: { type: 'percentage', value: 1.5 },
        breakEvenAt: { type: 'rr_ratio', value: 0.8 },
      },
    },
  },

  // ----- Momentum -----
  // Long on MACD bullish cross WITH histogram > 0 AND price > 50 SMA.
  // Aggressive ATR stop, big RR target — accept lower hit rate for fat tails.
  momentum: {
    name: 'Momentum',
    description: 'MACD bullish cross + positive histogram above the 50 SMA trend filter.',
    market: 'stocks',
    presetId: 'momentum',
    presetVersion: PRESET_STRATEGY_VERSION,
    indicators: [
      { type: 'MACD', params: { fastPeriod: 12, slowPeriod: 26, signalPeriod: 9 } },
      { type: 'SMA', params: { period: 50 } },
      { type: 'ATR', params: { period: 14 } },
    ],
    entryConditions: [
      { id: 'mo-e1', left: 'macd_line', operator: 'crosses_above', right: 'macd_signal' },
      { id: 'mo-e2', left: 'macd_histogram', operator: '>', right: 'value', rightValue: 0 },
      { id: 'mo-e3', left: 'price', operator: '>', right: 'sma1' },
    ],
    exitConditions: [
      { id: 'mo-x1', left: 'macd_line', operator: 'crosses_below', right: 'macd_signal' },
    ],
    entryLogic: 'AND',
    exitLogic: 'AND',
    stopLoss: { type: 'atr', value: 2 },
    takeProfit: { type: 'rr_ratio', value: 4.5 },
    initialCapital: 100000,
    positionSizePct: 18,
    commissionPct: 0.001,
    slippagePct: 0.0008,
  },

  // ----- Conservative -----
  // Only trades very high-conviction setups: dual-EMA cross + RSI momentum
  // + price above 100 SMA. Tight stop, modest target, small size.
  conservative: {
    name: 'Conservative',
    description: 'High-conviction only: EMA cross + RSI > 55 + above 100 SMA. Small size, tight stop.',
    market: 'stocks',
    presetId: 'conservative',
    presetVersion: PRESET_STRATEGY_VERSION,
    indicators: [
      { type: 'EMA', params: { period: 9 } },
      { type: 'EMA', params: { period: 21 } },
      { type: 'SMA', params: { period: 100 } },
      { type: 'RSI', params: { period: 14 } },
    ],
    entryConditions: [
      { id: 'cv-e1', left: 'ema1', operator: 'crosses_above', right: 'ema2' },
      { id: 'cv-e2', left: 'rsi', operator: '>', right: 'value', rightValue: 55 },
      { id: 'cv-e3', left: 'price', operator: '>', right: 'sma1' },
    ],
    exitConditions: [
      { id: 'cv-x1', left: 'ema1', operator: 'crosses_below', right: 'ema2' },
    ],
    entryLogic: 'AND',
    exitLogic: 'AND',
    stopLoss: { type: 'atr', value: 1.5 },
    takeProfit: { type: 'rr_ratio', value: 2 },
    initialCapital: 100000,
    positionSizePct: 8,
    commissionPct: 0.001,
    slippagePct: 0.0005,
  },

  // ----- Aggressive -----
  // Looser entry: single fast EMA cross OR RSI bounce off 40. Wide RR target.
  // Larger position, wider ATR stop to absorb noise.
  aggressive: {
    name: 'Aggressive',
    description: 'Loose entry (EMA cross OR RSI bounce). Larger size, wider stops, ambitious targets.',
    market: 'stocks',
    presetId: 'aggressive',
    presetVersion: PRESET_STRATEGY_VERSION,
    indicators: [
      { type: 'EMA', params: { period: 9 } },
      { type: 'EMA', params: { period: 21 } },
      { type: 'RSI', params: { period: 14 } },
      { type: 'ATR', params: { period: 14 } },
    ],
    entryConditions: [
      { id: 'ag-e1', left: 'ema1', operator: 'crosses_above', right: 'ema2' },
      { id: 'ag-e2', left: 'rsi', operator: 'crosses_above', right: 'value', rightValue: 40 },
    ],
    exitConditions: [
      { id: 'ag-x1', left: 'ema1', operator: 'crosses_below', right: 'ema2' },
      { id: 'ag-x2', left: 'rsi', operator: '>', right: 'value', rightValue: 75 },
    ],
    entryLogic: 'OR',
    exitLogic: 'OR',
    stopLoss: { type: 'atr', value: 2.5 },
    takeProfit: { type: 'rr_ratio', value: 5 },
    initialCapital: 100000,
    positionSizePct: 25,
    commissionPct: 0.001,
    slippagePct: 0.001,
  },

  // ----- Scalper -----
  // Fast 7-RSI on crypto with EMA 20 trend filter. Tight % stop, quick RR.
  // Small position-size for high-frequency churn.
  scalper: {
    name: 'Scalper',
    description: 'Fast RSI(7) crypto scalper with EMA(20) trend filter. Tight stops, quick targets.',
    market: 'crypto',
    presetId: 'scalper',
    presetVersion: PRESET_STRATEGY_VERSION,
    indicators: [
      { type: 'RSI', params: { period: 7 } },
      { type: 'EMA', params: { period: 20 } },
    ],
    entryConditions: [
      { id: 'sc-e1', left: 'rsi', operator: 'crosses_above', right: 'value', rightValue: 20 },
      { id: 'sc-e2', left: 'price', operator: '>', right: 'ema1' },
    ],
    exitConditions: [
      { id: 'sc-x1', left: 'rsi', operator: '>', right: 'value', rightValue: 65 },
    ],
    entryLogic: 'AND',
    exitLogic: 'AND',
    stopLoss: { type: 'percentage', value: 1.2 },
    takeProfit: { type: 'rr_ratio', value: 1.8 },
    initialCapital: 100000,
    positionSizePct: 10,
    commissionPct: 0.0005,
    slippagePct: 0.0008,
  },
};

export function getPresetStrategy(id: string): StrategyDefinition | null {
  return (PRESET_STRATEGIES as Record<string, StrategyDefinition>)[id] ?? null;
}

/** True when a preset id has a v2 StrategyDefinition mapping (and should
 *  therefore run through the custom engine instead of the legacy ensemble). */
export function hasV2Strategy(presetId: string): boolean {
  return presetId in PRESET_STRATEGIES;
}
