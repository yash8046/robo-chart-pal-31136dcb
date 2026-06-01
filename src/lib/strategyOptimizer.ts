// Strategy Parameter Optimizer (Phase E)
// =====================================================================
// Curated grid search over a strategy's tunable knobs. We deliberately
// avoid a full expression-parameter system (`@rsi_period` tokens) because
// it complicates the engine and the UI for marginal benefit on mobile.
// Instead, this module exposes a fixed registry of "optimizable params"
// that point at well-known fields on a StrategyDefinition. The optimizer
// builds the cartesian product of selected ranges, clones the strategy
// for each combo, runs the engine, and returns a leaderboard.
//
// Combo budget is hard-capped to keep mobile UX responsive — we never
// run more than MAX_COMBOS backtests in a single session.

import type { OHLCV } from './technicalIndicators';
import {
  runCustomStrategy,
  type StrategyDefinition,
  type StrategyResult,
  type IndicatorConfig,
} from './strategyEngine';

export interface OptimizableParam {
  id: string;
  label: string;
  /** Short hint shown under the slider — keeps the UI self-documenting. */
  hint: string | ((s: StrategyDefinition) => string);
  defaultMin: number;
  defaultMax: number;
  defaultStep: number;
  /** Whether the param is meaningful for the given strategy
   *  (e.g. RSI period only matters if RSI is in the indicator list). */
  isApplicable: (s: StrategyDefinition) => boolean;
  get: (s: StrategyDefinition) => number | undefined;
  /** Mutates a CLONED strategy in place. Caller is responsible for cloning. */
  set: (s: StrategyDefinition, value: number) => void;
}

// ---- helpers ---------------------------------------------------------

function findIndicator(s: StrategyDefinition, type: IndicatorConfig['type'], nth = 0): IndicatorConfig | undefined {
  let seen = 0;
  for (const ind of s.indicators) {
    if (ind.type === type) {
      if (seen === nth) return ind;
      seen++;
    }
  }
  return undefined;
}

function mutIndicator(s: StrategyDefinition, type: IndicatorConfig['type'], nth: number, key: string, value: number) {
  const ind = findIndicator(s, type, nth);
  if (ind) ind.params = { ...ind.params, [key]: value };
}

// ---- registry --------------------------------------------------------

export const OPTIMIZABLE_PARAMS: OptimizableParam[] = [
  {
    id: 'rsi_period',
    label: 'RSI Period',
    hint: 'Look-back for RSI smoothing',
    defaultMin: 5, defaultMax: 30, defaultStep: 1,
    isApplicable: s => !!findIndicator(s, 'RSI'),
    get: s => findIndicator(s, 'RSI')?.params.period,
    set: (s, v) => mutIndicator(s, 'RSI', 0, 'period', v),
  },
  {
    id: 'ema1_period',
    label: 'EMA Fast Period',
    hint: 'First EMA (typically the fast one)',
    defaultMin: 5, defaultMax: 50, defaultStep: 1,
    isApplicable: s => !!findIndicator(s, 'EMA'),
    get: s => findIndicator(s, 'EMA', 0)?.params.period,
    set: (s, v) => mutIndicator(s, 'EMA', 0, 'period', v),
  },
  {
    id: 'ema2_period',
    label: 'EMA Slow Period',
    hint: 'Second EMA (slow one for crossovers)',
    defaultMin: 10, defaultMax: 100, defaultStep: 2,
    isApplicable: s => !!findIndicator(s, 'EMA', 1),
    get: s => findIndicator(s, 'EMA', 1)?.params.period,
    set: (s, v) => mutIndicator(s, 'EMA', 1, 'period', v),
  },
  {
    id: 'bb_period',
    label: 'BB Period',
    hint: 'Bollinger Bands look-back',
    defaultMin: 10, defaultMax: 40, defaultStep: 2,
    isApplicable: s => !!findIndicator(s, 'BollingerBands'),
    get: s => findIndicator(s, 'BollingerBands')?.params.period,
    set: (s, v) => mutIndicator(s, 'BollingerBands', 0, 'period', v),
  },
  {
    id: 'bb_stddev',
    label: 'BB Std Dev',
    hint: 'Band width multiplier',
    defaultMin: 1.5, defaultMax: 3, defaultStep: 0.25,
    isApplicable: s => !!findIndicator(s, 'BollingerBands'),
    get: s => findIndicator(s, 'BollingerBands')?.params.stdDev,
    set: (s, v) => mutIndicator(s, 'BollingerBands', 0, 'stdDev', v),
  },
  {
    id: 'atr_period',
    label: 'ATR Period',
    hint: 'Volatility look-back',
    defaultMin: 7, defaultMax: 30, defaultStep: 1,
    isApplicable: s => !!findIndicator(s, 'ATR') || s.stopLoss.type === 'atr',
    get: s => findIndicator(s, 'ATR')?.params.period,
    set: (s, v) => mutIndicator(s, 'ATR', 0, 'period', v),
  },
  {
    id: 'supertrend_mult',
    label: 'Supertrend Mult',
    hint: 'ATR multiplier for Supertrend bands',
    defaultMin: 1.5, defaultMax: 5, defaultStep: 0.5,
    isApplicable: s => !!findIndicator(s, 'Supertrend'),
    get: s => findIndicator(s, 'Supertrend')?.params.multiplier,
    set: (s, v) => mutIndicator(s, 'Supertrend', 0, 'multiplier', v),
  },
  {
    id: 'sl_value',
    label: 'Stop-Loss Value',
    hint: s => `${s.stopLoss.type === 'atr' ? 'ATR mult' : '%'} from entry`,
    defaultMin: 0.5, defaultMax: 5, defaultStep: 0.25,
    isApplicable: () => true,
    get: s => s.stopLoss.value,
    set: (s, v) => { s.stopLoss = { ...s.stopLoss, value: v }; },
  },
  {
    id: 'tp_value',
    label: 'Take-Profit Value',
    hint: 'R-multiple or %',
    defaultMin: 1, defaultMax: 8, defaultStep: 0.5,
    isApplicable: () => true,
    get: s => s.takeProfit.value,
    set: (s, v) => { s.takeProfit = { ...s.takeProfit, value: v }; },
  },
  {
    id: 'position_size',
    label: 'Position Size %',
    hint: '% of capital per trade',
    defaultMin: 10, defaultMax: 100, defaultStep: 10,
    isApplicable: () => true,
    get: s => s.positionSizePct,
    set: (s, v) => { s.positionSizePct = v; },
  },
];

export interface ParamRangeSelection {
  id: string;
  min: number;
  max: number;
  step: number;
}

export interface OptimizationRunResult {
  params: Record<string, number>;
  sharpeRatio: number;
  totalReturnPct: number;
  maxDrawdownPct: number;
  winRate: number;
  profitFactor: number;
  totalTrades: number;
}

export interface OptimizationOutcome {
  results: OptimizationRunResult[];
  totalCombos: number;
  ran: number;
  capped: boolean;
  baseline?: OptimizationRunResult;
}

/** Inclusive numeric range generator. Guards against runaway grids when
 *  step is tiny relative to span — never returns more than 32 points per axis. */
function buildRange(min: number, max: number, step: number): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max) || step <= 0 || max < min) return [min];
  const span = max - min;
  const count = Math.min(32, Math.floor(span / step) + 1);
  const values: number[] = [];
  for (let i = 0; i < count; i++) {
    // round to 4 decimals to absorb FP drift on fractional steps (e.g. 0.25)
    values.push(Math.round((min + i * step) * 10000) / 10000);
  }
  return values;
}

/** Deep-ish clone — indicators are the only nested structure the optimizer
 *  mutates, so we clone those arrays/objects and shallow-spread the rest. */
function cloneStrategy(s: StrategyDefinition): StrategyDefinition {
  return {
    ...s,
    indicators: s.indicators.map(i => ({ ...i, params: { ...i.params } })),
    stopLoss: { ...s.stopLoss },
    takeProfit: { ...s.takeProfit },
  };
}

export const MAX_COMBOS = 200;

/** Run the cartesian grid. Yields control via setTimeout(0) between combos
 *  so the UI stays responsive on long runs (cap is 200 so worst case ≈ a
 *  few seconds on a phone). */
export async function runGridOptimization(
  candles: OHLCV[],
  baseStrategy: StrategyDefinition,
  selections: ParamRangeSelection[],
  onProgress?: (done: number, total: number) => void,
): Promise<OptimizationOutcome> {
  // Build per-axis value arrays
  const axes: { param: OptimizableParam; values: number[] }[] = [];
  for (const sel of selections) {
    const p = OPTIMIZABLE_PARAMS.find(x => x.id === sel.id);
    if (!p || !p.isApplicable(baseStrategy)) continue;
    axes.push({ param: p, values: buildRange(sel.min, sel.max, sel.step) });
  }

  if (axes.length === 0) return { results: [], totalCombos: 0, ran: 0, capped: false };

  // Cartesian product
  let combos: Record<string, number>[] = [{}];
  for (const axis of axes) {
    const next: Record<string, number>[] = [];
    for (const c of combos) {
      for (const v of axis.values) next.push({ ...c, [axis.param.id]: v });
    }
    combos = next;
  }

  const totalCombos = combos.length;
  const capped = totalCombos > MAX_COMBOS;
  const queue = capped ? combos.slice(0, MAX_COMBOS) : combos;

  const results: OptimizationRunResult[] = [];

  for (let i = 0; i < queue.length; i++) {
    const params = queue[i];
    const cloned = cloneStrategy(baseStrategy);
    for (const axis of axes) {
      const v = params[axis.param.id];
      if (v !== undefined) axis.param.set(cloned, v);
    }

    try {
      const res: StrategyResult = runCustomStrategy(candles, cloned);
      results.push({
        params,
        sharpeRatio: Number.isFinite(res.sharpeRatio) ? res.sharpeRatio : 0,
        totalReturnPct: res.totalReturnPct,
        maxDrawdownPct: res.maxDrawdownPct,
        winRate: res.winRate,
        profitFactor: res.profitFactor === Infinity ? 999 : res.profitFactor,
        totalTrades: res.totalTrades,
      });
    } catch {
      // skip combos that blow up (e.g. period > candles)
    }

    onProgress?.(i + 1, queue.length);
    // yield to event loop every 5 combos so the UI / progress bar paints
    if (i % 5 === 4) await new Promise(r => setTimeout(r, 0));
  }

  // Sort by Sharpe, then by return; trades < 5 are penalised to avoid
  // celebrating one lucky trade over a robust 30-trade equity curve.
  results.sort((a, b) => {
    const aPen = a.totalTrades < 5 ? a.sharpeRatio - 1 : a.sharpeRatio;
    const bPen = b.totalTrades < 5 ? b.sharpeRatio - 1 : b.sharpeRatio;
    if (bPen !== aPen) return bPen - aPen;
    return b.totalReturnPct - a.totalReturnPct;
  });

  // Baseline = run with original params (no overrides) for comparison
  let baseline: OptimizationRunResult | undefined;
  try {
    const baseRes = runCustomStrategy(candles, cloneStrategy(baseStrategy));
    const baseParams: Record<string, number> = {};
    for (const axis of axes) {
      const v = axis.param.get(baseStrategy);
      if (v !== undefined) baseParams[axis.param.id] = v;
    }
    baseline = {
      params: baseParams,
      sharpeRatio: Number.isFinite(baseRes.sharpeRatio) ? baseRes.sharpeRatio : 0,
      totalReturnPct: baseRes.totalReturnPct,
      maxDrawdownPct: baseRes.maxDrawdownPct,
      winRate: baseRes.winRate,
      profitFactor: baseRes.profitFactor === Infinity ? 999 : baseRes.profitFactor,
      totalTrades: baseRes.totalTrades,
    };
  } catch { /* ignore */ }

  return { results, totalCombos, ran: queue.length, capped, baseline };
}

/** Apply a result's parameter set to a strategy (returns a clone). Used
 *  when the user taps a row in the leaderboard to adopt those params. */
export function applyParamsToStrategy(s: StrategyDefinition, params: Record<string, number>): StrategyDefinition {
  const cloned = cloneStrategy(s);
  for (const [id, value] of Object.entries(params)) {
    const p = OPTIMIZABLE_PARAMS.find(x => x.id === id);
    p?.set(cloned, value);
  }
  return cloned;
}
