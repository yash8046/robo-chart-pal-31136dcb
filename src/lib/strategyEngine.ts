// Custom Strategy Builder Engine
import { OHLCV, calcSMA, calcEMA, calcRSI, calcMACD, calcBollingerBands, calcATR, calcADX, calcVWAP } from './technicalIndicators';
import { calculateCharges, type ChargeMarket } from './tradingCharges';
import { computeTearSheet, type TearSheetMetrics } from './tearsheet';
import { buildFilterContext, passesFilters, type StrategyFilters } from './strategyFilters';
import { detectDominantRegime, aggregateToTimeframe, inferBaseMinutes, type Regime, type TimeframeSpec } from './strategyRegime';
export type { StrategyFilters, TimeWindow } from './strategyFilters';
export { FILTER_PRESETS } from './strategyFilters';
export type { Regime, TimeframeSpec } from './strategyRegime';
export { detectDominantRegime } from './strategyRegime';

export type IndicatorType = 'EMA' | 'SMA' | 'RSI' | 'MACD' | 'BollingerBands' | 'ATR' | 'ADX' | 'VWAP' | 'Supertrend';

export interface IndicatorConfig {
  type: IndicatorType;
  params: Record<string, number>;
}

export const DEFAULT_INDICATOR_PARAMS: Record<IndicatorType, Record<string, number>> = {
  EMA: { period: 12 },
  SMA: { period: 20 },
  RSI: { period: 14 },
  MACD: { fastPeriod: 12, slowPeriod: 26, signalPeriod: 9 },
  BollingerBands: { period: 20, stdDev: 2 },
  ATR: { period: 14 },
  ADX: { period: 14 },
  VWAP: {},
  Supertrend: { period: 10, multiplier: 3 },
};

export type ConditionOperator =
  | '>' | '<'
  | 'crosses_above' | 'crosses_below'
  /** Cross confirmed for N consecutive bars (uses confirmBars; defaults to 2). */
  | 'crosses_above_n' | 'crosses_below_n'
  /** Monotonic rise/fall over the last N bars (uses confirmBars). Useful for
   *  MACD-histogram flips or "RSI rising 3 bars". */
  | 'rises_n' | 'falls_n';

export type ConditionSource =
  | 'price' | 'ema1' | 'ema2' | 'sma1' | 'sma2'
  | 'rsi' | 'macd_line' | 'macd_signal' | 'macd_histogram'
  | 'bb_upper' | 'bb_lower' | 'bb_middle'
  | 'adx' | 'vwap' | 'supertrend'
  | 'value';

export interface RuleCondition {
  id: string;
  left: ConditionSource;
  operator: ConditionOperator;
  right: ConditionSource;
  rightValue?: number; // used when right === 'value'
  /** Bars of confirmation required for *_n operators. Default 2. */
  confirmBars?: number;
  /** Optional higher-timeframe context (must match a strategy.mtfTimeframes id).
   *  When set, both sides resolve against that TF's resampled indicators and
   *  prior-bar offsets step in HTF bars, not base bars. */
  timeframe?: string;
}

export type StopLossType = 'percentage' | 'atr';
export type TakeProfitType = 'percentage' | 'rr_ratio';

export type LogicOp = 'AND' | 'OR';

/** Recursive logic tree. Supports condition leaves, AND/OR groups, and NOT
 *  inversion. Enables full boolean trees like NOT(A) AND (B OR C). */
export type LogicNode =
  | { kind: 'cond'; cond: RuleCondition }
  | { kind: 'group'; id: string; op: LogicOp; children: LogicNode[] }
  | { kind: 'not'; id: string; child: LogicNode };

export interface StrategyDefinition {
  name: string;
  description: string;
  market: 'crypto' | 'stocks' | 'forex';
  indicators: IndicatorConfig[];
  entryConditions: RuleCondition[];
  exitConditions: RuleCondition[];
  /** Top-level operator for the legacy flat entryConditions list. Defaults to 'AND'. */
  entryLogic?: LogicOp;
  /** Top-level operator for the legacy flat exitConditions list. Defaults to 'AND'. */
  exitLogic?: LogicOp;
  /** Optional nested logic tree. When set, overrides entryConditions+entryLogic. */
  entryTree?: LogicNode;
  /** Optional nested logic tree. When set, overrides exitConditions+exitLogic. */
  exitTree?: LogicNode;
  stopLoss: { type: StopLossType; value: number };
  takeProfit: { type: TakeProfitType; value: number };
  /** Trailing stop: ratchets stopLossPrice up as price rises. Never moves down.
   *  - percentage: stop trails N% below the highest close since entry.
   *  - atr: stop trails N × ATR(14) below the highest close since entry. */
  trailingStop?: { type: 'percentage' | 'atr'; value: number };
  /** Chandelier exit: stop = highestHigh(period) − atr × multiplier. Replaces
   *  the static stop once active and is recomputed each bar. */
  chandelierExit?: { period: number; atrMultiplier: number };
  /** Break-even: when unrealized profit reaches X (R-multiples for 'rr_ratio',
   *  or % of entry for 'percentage'), move stop to entry price. One-shot. */
  breakEvenAt?: { type: 'rr_ratio' | 'percentage'; value: number };
  initialCapital: number;
  positionSizePct: number; // % of capital per trade
  commissionPct: number;
  /** Per-side slippage as a fraction (e.g. 0.0005 = 0.05%). Applied to every fill
   *  on the worst side: longs pay more on entry and receive less on exit. */
  slippagePct?: number;
  /** When set, realistic broker fees (brokerage + exchange + GST + min ₹) from
   *  tradingCharges.ts are used instead of the flat commissionPct. */
  chargeMarket?: ChargeMarket;
  /** USD→INR rate. Required when chargeMarket is 'us_stock' or 'crypto' and
   *  candle prices are in USD — used to express notional in INR for the fee
   *  table, then converted back to candle currency. Defaults to 1 (candles
   *  already in INR, e.g. Indian stocks). */
  usdInrRate?: number;
  /** When this strategy descends from a built-in preset, record the preset id
   *  and the version it was forked from. Lets us warn users (or auto-update)
   *  when the preset's defaults change in a later release. */
  presetId?: string;
  presetVersion?: number;
  /** Entry-side gating: volume, time-of-day windows, ADX/BBW regime, max positions.
   *  Filters block new entries; they do not affect open positions or exits. */
  entryFilters?: StrategyFilters;
  /** Higher-timeframe contexts to resample at backtest start. Any RuleCondition
   *  whose .timeframe matches one of these ids resolves against the HTF bars. */
  mtfTimeframes?: TimeframeSpec[];
  /** Per-regime overrides applied once, on whichever regime dominates the
   *  candle window. Lets a single preset behave differently in trending vs
   *  ranging vs volatile markets without forking the whole definition. */
  regimeVariants?: Partial<Record<Regime, StrategyVariantOverrides>>;
}

/** Subset of StrategyDefinition fields that a regime variant may override.
 *  Indicators, conditions, and the logic tree are intentionally fixed — only
 *  risk knobs and filters flex with the regime. */
export interface StrategyVariantOverrides {
  stopLoss?: { type: StopLossType; value: number };
  takeProfit?: { type: TakeProfitType; value: number };
  trailingStop?: { type: 'percentage' | 'atr'; value: number };
  chandelierExit?: { period: number; atrMultiplier: number };
  breakEvenAt?: { type: 'rr_ratio' | 'percentage'; value: number };
  entryFilters?: StrategyFilters;
  positionSizePct?: number;
}



export interface StrategyTrade {
  entryTime: number;
  exitTime: number;
  entryPrice: number;
  exitPrice: number;
  side: 'long' | 'short';
  quantity: number;
  pnl: number;
  pnlPct: number;
  exitReason: 'signal' | 'stop_loss' | 'take_profit' | 'time_exit' | 'end';
  duration: number; // in candles
  /** Total monetary risk taken at entry = |entry − stop| × qty. Used for R-multiples. */
  initialRisk?: number;
}

export interface StrategyResult {
  totalReturn: number;
  totalReturnPct: number;
  sharpeRatio: number;
  maxDrawdown: number;
  maxDrawdownPct: number;
  winRate: number;
  profitFactor: number;
  totalTrades: number;
  winningTrades: number;
  losingTrades: number;
  avgWin: number;
  avgLoss: number;
  equityCurve: { time: number; equity: number }[];
  drawdownCurve: { time: number; drawdown: number }[];
  trades: StrategyTrade[];
  tearSheet: TearSheetMetrics;
  /** Phase D: regime detected at backtest start (when regimeVariants present). */
  detectedRegime?: Regime;
}

// Compute all indicator values for the strategy
function computeStrategyIndicators(candles: OHLCV[], indicators: IndicatorConfig[]) {
  const closes = candles.map(c => c.close);
  const result: Record<string, number[]> = { price: closes };

  let emaCount = 0, smaCount = 0;

  for (const ind of indicators) {
    switch (ind.type) {
      case 'EMA': {
        emaCount++;
        result[`ema${emaCount}`] = calcEMA(closes, ind.params.period);
        break;
      }
      case 'SMA': {
        smaCount++;
        result[`sma${smaCount}`] = calcSMA(closes, ind.params.period);
        break;
      }
      case 'RSI': {
        result.rsi = calcRSI(closes, ind.params.period);
        break;
      }
      case 'MACD': {
        const macd = calcMACD(closes);
        result.macd_line = macd.map(m => m.macd);
        result.macd_signal = macd.map(m => m.signal);
        result.macd_histogram = macd.map(m => m.histogram);
        break;
      }
      case 'BollingerBands': {
        const bb = calcBollingerBands(closes, ind.params.period, ind.params.stdDev);
        result.bb_upper = bb.map(b => b.upper);
        result.bb_lower = bb.map(b => b.lower);
        result.bb_middle = bb.map(b => b.middle);
        break;
      }
      case 'ATR': {
        result.atr = calcATR(candles, ind.params.period);
        break;
      }
      case 'ADX': {
        result.adx = calcADX(candles, ind.params.period);
        break;
      }
      case 'VWAP': {
        result.vwap = calcVWAP(candles);
        break;
      }
      case 'Supertrend': {
        result.supertrend = calcSupertrend(candles, ind.params.period, ind.params.multiplier);
        break;
      }
    }
  }

  return result;
}

/** Supertrend: trailing trend line built from HL2 ± ATR×multiplier. Returns
 *  the active band so price > supertrend ⇒ uptrend, price < ⇒ downtrend. */
function calcSupertrend(candles: OHLCV[], period = 10, multiplier = 3): number[] {
  const atr = calcATR(candles, period);
  const out: number[] = new Array(candles.length).fill(NaN);
  let prevUpper = NaN, prevLower = NaN, prevDirUp = true, prevST = NaN;
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    const a = atr[i];
    if (!Number.isFinite(a)) continue;
    const hl2 = (c.high + c.low) / 2;
    const basicUpper = hl2 + multiplier * a;
    const basicLower = hl2 - multiplier * a;
    const prevClose = i > 0 ? candles[i - 1].close : c.close;
    const finalUpper = !Number.isFinite(prevUpper) || basicUpper < prevUpper || prevClose > prevUpper ? basicUpper : prevUpper;
    const finalLower = !Number.isFinite(prevLower) || basicLower > prevLower || prevClose < prevLower ? basicLower : prevLower;
    let dirUp = prevDirUp;
    if (Number.isFinite(prevST)) {
      if (prevDirUp && c.close < finalLower) dirUp = false;
      else if (!prevDirUp && c.close > finalUpper) dirUp = true;
    } else {
      dirUp = c.close >= hl2;
    }
    const st = dirUp ? finalLower : finalUpper;
    out[i] = st;
    prevUpper = finalUpper; prevLower = finalLower; prevDirUp = dirUp; prevST = st;
  }
  return out;
}

/** MTF resolution context. Maps each base-bar index → that bar's index inside
 *  every higher TF, and indicators is the union of base ('source') + HTF
 *  ('tfId:source') keys. Without a context, the engine runs single-TF. */
interface TFContext {
  /** Per-TF mapping baseIndex → HTF index. */
  maps: Record<string, number[]>;
}

function tfKey(tf: string | undefined, source: ConditionSource): string {
  return tf ? `${tf}:${source}` : source;
}

/** Resolve an indicator value for `source` at `baseIndex` offset by `offsetBars`
 *  bars in the *condition's* timeframe. offsetBars=0 is the current bar. */
function resolveAt(
  source: ConditionSource,
  baseIndex: number,
  offsetBars: number,
  indicators: Record<string, number[]>,
  tfCtx: TFContext | null,
  tf: string | undefined,
  constValue?: number,
): number {
  if (source === 'value') return constValue ?? 0;
  if (!tf || !tfCtx) {
    const idx = baseIndex - offsetBars;
    if (idx < 0) return NaN;
    return indicators[source]?.[idx] ?? NaN;
  }
  const map = tfCtx.maps[tf];
  if (!map) return NaN;
  const htfIdx = (map[baseIndex] ?? -1) - offsetBars;
  if (htfIdx < 0) return NaN;
  return indicators[tfKey(tf, source)]?.[htfIdx] ?? NaN;
}

function evaluateCondition(
  cond: RuleCondition,
  index: number,
  indicators: Record<string, number[]>,
  tfCtx: TFContext | null,
): boolean {
  const tf = cond.timeframe;
  const left = resolveAt(cond.left, index, 0, indicators, tfCtx, tf);
  const right = resolveAt(cond.right, index, 0, indicators, tfCtx, tf, cond.rightValue);
  if (isNaN(left) || isNaN(right)) return false;

  switch (cond.operator) {
    case '>': return left > right;
    case '<': return left < right;
    case 'crosses_above': {
      const prevLeft = resolveAt(cond.left, index, 1, indicators, tfCtx, tf);
      const prevRight = resolveAt(cond.right, index, 1, indicators, tfCtx, tf, cond.rightValue);
      if (isNaN(prevLeft) || isNaN(prevRight)) return false;
      return prevLeft <= prevRight && left > right;
    }
    case 'crosses_below': {
      const prevLeft = resolveAt(cond.left, index, 1, indicators, tfCtx, tf);
      const prevRight = resolveAt(cond.right, index, 1, indicators, tfCtx, tf, cond.rightValue);
      if (isNaN(prevLeft) || isNaN(prevRight)) return false;
      return prevLeft >= prevRight && left < right;
    }
    case 'crosses_above_n':
    case 'crosses_below_n': {
      const n = Math.max(1, cond.confirmBars ?? 2);
      const wantAbove = cond.operator === 'crosses_above_n';
      for (let k = 0; k < n; k++) {
        const l = resolveAt(cond.left, index, k, indicators, tfCtx, tf);
        const r = resolveAt(cond.right, index, k, indicators, tfCtx, tf, cond.rightValue);
        if (isNaN(l) || isNaN(r)) return false;
        if (wantAbove ? !(l > r) : !(l < r)) return false;
      }
      const baseL = resolveAt(cond.left, index, n, indicators, tfCtx, tf);
      const baseR = resolveAt(cond.right, index, n, indicators, tfCtx, tf, cond.rightValue);
      if (isNaN(baseL) || isNaN(baseR)) return false;
      return wantAbove ? baseL <= baseR : baseL >= baseR;
    }
    case 'rises_n':
    case 'falls_n': {
      const n = Math.max(1, cond.confirmBars ?? 2);
      const wantRise = cond.operator === 'rises_n';
      for (let k = 0; k < n; k++) {
        const cur = resolveAt(cond.left, index, k, indicators, tfCtx, tf);
        const prev = resolveAt(cond.left, index, k + 1, indicators, tfCtx, tf);
        if (isNaN(cur) || isNaN(prev)) return false;
        if (wantRise ? !(cur > prev) : !(cur < prev)) return false;
      }
      return true;
    }
  }
  return false;
}

function evaluateAllConditions(
  conditions: RuleCondition[],
  index: number,
  indicators: Record<string, number[]>,
  tfCtx: TFContext | null,
  op: LogicOp = 'AND',
): boolean {
  if (conditions.length === 0) return false;
  return op === 'OR'
    ? conditions.some(c => evaluateCondition(c, index, indicators, tfCtx))
    : conditions.every(c => evaluateCondition(c, index, indicators, tfCtx));
}

function evaluateLogicNode(
  node: LogicNode,
  index: number,
  indicators: Record<string, number[]>,
  tfCtx: TFContext | null,
): boolean {
  if (node.kind === 'cond') return evaluateCondition(node.cond, index, indicators, tfCtx);
  if (node.kind === 'not') return !evaluateLogicNode(node.child, index, indicators, tfCtx);
  if (node.children.length === 0) return false;
  return node.op === 'OR'
    ? node.children.some(c => evaluateLogicNode(c, index, indicators, tfCtx))
    : node.children.every(c => evaluateLogicNode(c, index, indicators, tfCtx));
}

/** Collect every RuleCondition reachable in a tree (used for warmup detection). */
function collectTreeConditions(node: LogicNode | undefined): RuleCondition[] {
  if (!node) return [];
  if (node.kind === 'cond') return [node.cond];
  if (node.kind === 'not') return collectTreeConditions(node.child);
  return node.children.flatMap(collectTreeConditions);
}

function evaluateSide(
  index: number,
  indicators: Record<string, number[]>,
  tree: LogicNode | undefined,
  conditions: RuleCondition[],
  op: LogicOp,
  tfCtx: TFContext | null,
): boolean {
  if (tree) return evaluateLogicNode(tree, index, indicators, tfCtx);
  return evaluateAllConditions(conditions, index, indicators, tfCtx, op);
}

function getStrategyWarmup(strategy: StrategyDefinition): number {
  let warmup = 2;

  for (const indicator of strategy.indicators) {
    switch (indicator.type) {
      case 'EMA':
      case 'SMA':
      case 'RSI':
      case 'ATR':
        warmup = Math.max(warmup, Math.ceil(indicator.params.period ?? 14));
        break;
      case 'MACD':
        warmup = Math.max(
          warmup,
          Math.ceil((indicator.params.slowPeriod ?? 26) + (indicator.params.signalPeriod ?? 9))
        );
        break;
      case 'BollingerBands':
        warmup = Math.max(warmup, Math.ceil(indicator.params.period ?? 20));
        break;
    }
  }

  const allConds = [
    ...strategy.entryConditions,
    ...strategy.exitConditions,
    ...collectTreeConditions(strategy.entryTree),
    ...collectTreeConditions(strategy.exitTree),
  ];
  if (allConds.some(c => c.operator === 'crosses_above' || c.operator === 'crosses_below')) {
    warmup += 1;
  }

  return Math.min(120, warmup);
}

function getMaxBarsInTrade(candleCount: number, startIndex: number): number {
  const activeBars = Math.max(10, candleCount - startIndex);
  return Math.max(8, Math.min(40, Math.floor(activeBars * 0.18)));
}

export function runCustomStrategy(candles: OHLCV[], inputStrategy: StrategyDefinition): StrategyResult {
  // Phase D — pick a regime variant (once, on the whole window) and merge
  // overrides into the working strategy. Indicators/conditions are fixed; only
  // risk knobs + filters flex with the regime.
  let detectedRegime: Regime | undefined;
  let strategy: StrategyDefinition = inputStrategy;
  if (inputStrategy.regimeVariants && Object.keys(inputStrategy.regimeVariants).length > 0) {
    detectedRegime = detectDominantRegime(candles);
    const variant = inputStrategy.regimeVariants[detectedRegime];
    if (variant) {
      strategy = {
        ...inputStrategy,
        stopLoss: variant.stopLoss ?? inputStrategy.stopLoss,
        takeProfit: variant.takeProfit ?? inputStrategy.takeProfit,
        trailingStop: variant.trailingStop ?? inputStrategy.trailingStop,
        chandelierExit: variant.chandelierExit ?? inputStrategy.chandelierExit,
        breakEvenAt: variant.breakEvenAt ?? inputStrategy.breakEvenAt,
        entryFilters: variant.entryFilters ?? inputStrategy.entryFilters,
        positionSizePct: variant.positionSizePct ?? inputStrategy.positionSizePct,
      };
      console.log(`[Custom Backtest] Regime detected: ${detectedRegime} — variant overrides applied.`);
    } else {
      console.log(`[Custom Backtest] Regime detected: ${detectedRegime} — no variant defined, using defaults.`);
    }
  }

  const indicators = computeStrategyIndicators(candles, strategy.indicators);

  // Phase D — MTF resampling. For each declared HTF, aggregate base candles
  // and compute the same indicator set against the HTF series. Indicators
  // are stored under "tfId:source" keys so resolveAt() can look them up.
  let tfCtx: TFContext | null = null;
  if (strategy.mtfTimeframes && strategy.mtfTimeframes.length > 0) {
    const baseMin = inferBaseMinutes(candles);
    const maps: Record<string, number[]> = {};
    for (const spec of strategy.mtfTimeframes) {
      if (spec.minutes <= baseMin) {
        console.warn(`[MTF] Skipping ${spec.id}: ${spec.minutes}m <= base ${baseMin}m`);
        continue;
      }
      const { htf, baseToHtf } = aggregateToTimeframe(candles, spec.minutes);
      const htfIndicators = computeStrategyIndicators(htf, strategy.indicators);
      for (const [source, series] of Object.entries(htfIndicators)) {
        indicators[`${spec.id}:${source}`] = series;
      }
      maps[spec.id] = baseToHtf;
    }
    if (Object.keys(maps).length > 0) tfCtx = { maps };
  }

  const atr = calcATR(candles);
  const filterCtx = strategy.entryFilters ? buildFilterContext(candles) : null;
  const commPct = strategy.commissionPct;
  const slipPct = strategy.slippagePct ?? 0.0005; // default 0.05% per side
  const chargeMarket = strategy.chargeMarket;
  const fxToInr = strategy.usdInrRate && strategy.usdInrRate > 0 ? strategy.usdInrRate : 1;
  // Per-side fee in candle currency. Uses realistic broker table when
  // chargeMarket is set, else falls back to the flat commPct.
  const sideFee = (notional: number): number => {
    if (chargeMarket) {
      const inrNotional = notional * fxToInr;
      const { total } = calculateCharges({ market: chargeMarket, notional: inrNotional, mode: 'regular' });
      return total / fxToInr; // back to candle currency
    }
    return notional * commPct;
  };

  let capital = strategy.initialCapital;
  let peakCapital = capital;
  let maxDrawdown = 0;
  const trades: StrategyTrade[] = [];
  const equityCurve: { time: number; equity: number }[] = [];
  const drawdownCurve: { time: number; drawdown: number }[] = [];

  let inPosition = false;
  let entryPrice = 0;
  let entryTime = 0;
  let entryIndex = 0;
  let positionQty = 0;
  let entryCommission = 0;
  let stopLossPrice = 0;
  let takeProfitPrice = 0;
  let barsInTrade = 0;
  let entryRisk = 0;        // |entry − stop| × qty, captured at fill for R-multiples
  let barsInPosition = 0;   // running tally for exposure %
  let highestSinceEntry = 0; // tracked for trailing stop / chandelier exit
  let breakEvenArmed = false; // one-shot guard for moveToBreakEven
  // Pending fills are filled at the OPEN of the next bar (eliminates look-ahead bias).
  let pendingEntry = false;
  let pendingExit = false;

  const startIndex = Math.min(candles.length - 1, getStrategyWarmup(strategy));
  const maxBarsInTrade = getMaxBarsInTrade(candles.length, startIndex);
  let entrySignals = 0;
  let exitSignals = 0;

  console.log(`[Custom Backtest] Starting: ${candles.length} candles, warmup=${startIndex}, maxBars=${maxBarsInTrade}, commPct=${commPct}`);

  for (let i = startIndex; i < candles.length; i++) {
    const bar = candles[i];
    const price = bar.close;

    // --- 1. Execute pending exit at this bar's OPEN (signal generated previous bar) ---
    if (inPosition && pendingExit) {
      const exitPrice = bar.open * (1 - slipPct); // long sells at bid-side slippage
      const exitCommission = sideFee(exitPrice * positionQty);
      const grossPnl = (exitPrice - entryPrice) * positionQty;
      const netPnl = grossPnl - exitCommission - entryCommission;
      capital += exitPrice * positionQty - exitCommission; // return notional minus fee
      trades.push({
        entryTime, exitTime: bar.time,
        entryPrice, exitPrice, side: 'long',
        quantity: positionQty, pnl: netPnl,
        pnlPct: (netPnl / (entryPrice * positionQty)) * 100,
        exitReason: 'signal',
        duration: i - entryIndex,
        initialRisk: entryRisk,
      });
      inPosition = false;
      pendingExit = false;
      barsInTrade = 0;
      stopLossPrice = 0;
      takeProfitPrice = 0;
      highestSinceEntry = 0;
      breakEvenArmed = false;
    }

    // --- 2. Execute pending entry at this bar's OPEN ---
    if (!inPosition && pendingEntry && i < candles.length - 1) {
      const fillPrice = bar.open * (1 + slipPct); // long buys at ask-side slippage
      const requestedNotional = capital * (strategy.positionSizePct / 100);
      // Account for entry commission so we don't oversize the position.
      const cappedNotional = Math.min(requestedNotional, capital * 0.95) / (1 + commPct);
      positionQty = cappedNotional / fillPrice;
      if (positionQty > 0.001) {
        entryCommission = sideFee(fillPrice * positionQty);
        capital -= fillPrice * positionQty + entryCommission;

        entryPrice = fillPrice;
        entryTime = bar.time;
        entryIndex = i;
        inPosition = true;
        barsInTrade = 0;

        const currentATR = atr[i] || fillPrice * 0.02;
        stopLossPrice = strategy.stopLoss.type === 'percentage'
          ? fillPrice * (1 - strategy.stopLoss.value / 100)
          : fillPrice - currentATR * strategy.stopLoss.value;

        if (strategy.takeProfit.type === 'percentage') {
          takeProfitPrice = fillPrice * (1 + strategy.takeProfit.value / 100);
        } else {
          const riskDistance = fillPrice - stopLossPrice;
          takeProfitPrice = fillPrice + riskDistance * strategy.takeProfit.value;
        }
        // Lock in monetary risk for R-multiple math (clamped to positive).
        entryRisk = Math.max(0, (fillPrice - stopLossPrice) * positionQty);
        highestSinceEntry = fillPrice;
        breakEvenArmed = false;
      }
      pendingEntry = false;
    }

    // Exposure counter (after entry fill so the entry bar counts as held).
    if (inPosition) barsInPosition++;


    // --- 3. Mark-to-market for equity curve ---
    let currentEquity = capital;
    if (inPosition) {
      currentEquity = capital + price * positionQty;
      barsInTrade++;
    }
    equityCurve.push({ time: bar.time, equity: currentEquity });
    if (currentEquity > peakCapital) peakCapital = currentEquity;
    const dd = peakCapital - currentEquity;
    if (dd > maxDrawdown) maxDrawdown = dd;
    drawdownCurve.push({ time: bar.time, drawdown: peakCapital > 0 ? (dd / peakCapital) * 100 : 0 });

    // --- 3b. Dynamic stop updates: trailing / chandelier / break-even.
    //         Stops can only move in the trade's favor (never widen risk). ---
    if (inPosition && barsInTrade > 0) {
      if (bar.high > highestSinceEntry) highestSinceEntry = bar.high;
      let proposedStop = stopLossPrice;

      // Break-even: move stop to entry once profit reaches threshold (one-shot).
      if (!breakEvenArmed && strategy.breakEvenAt) {
        const be = strategy.breakEvenAt;
        const trigger = be.type === 'percentage'
          ? entryPrice * (1 + be.value / 100)
          : entryPrice + (entryPrice - stopLossPrice) * be.value; // rr_ratio
        if (Number.isFinite(trigger) && price >= trigger) {
          proposedStop = Math.max(proposedStop, entryPrice);
          breakEvenArmed = true;
        }
      }

      // Trailing stop: lifts as highestSinceEntry rises.
      if (strategy.trailingStop) {
        const ts = strategy.trailingStop;
        const trailDist = ts.type === 'percentage'
          ? highestSinceEntry * (ts.value / 100)
          : (atr[i] || price * 0.02) * ts.value;
        const trailStop = highestSinceEntry - trailDist;
        if (Number.isFinite(trailStop)) proposedStop = Math.max(proposedStop, trailStop);
      }

      // Chandelier exit: highestHigh(period) − ATR×multiplier.
      if (strategy.chandelierExit) {
        const ce = strategy.chandelierExit;
        const start = Math.max(entryIndex, i - ce.period + 1);
        let hh = -Infinity;
        for (let k = start; k <= i; k++) if (candles[k].high > hh) hh = candles[k].high;
        const cStop = hh - (atr[i] || price * 0.02) * ce.atrMultiplier;
        if (Number.isFinite(cStop)) proposedStop = Math.max(proposedStop, cStop);
      }

      // One-way ratchet: never widen risk.
      if (proposedStop > stopLossPrice && proposedStop < price) {
        stopLossPrice = proposedStop;
      }
    }

    // --- 4. Intrabar SL / TP (filled at trigger price, pessimistic SL-first if both hit) ---
    if (inPosition && barsInTrade > 0) {
      const hitSL = bar.low <= stopLossPrice;
      const hitTP = bar.high >= takeProfitPrice;
      let rawExit = 0;
      let exitReason: StrategyTrade['exitReason'] = 'signal';
      if (hitSL && hitTP) {
        // Both touched intrabar — assume worst case (SL first).
        rawExit = stopLossPrice;
        exitReason = 'stop_loss';
      } else if (hitSL) {
        rawExit = stopLossPrice;
        exitReason = 'stop_loss';
      } else if (hitTP) {
        rawExit = takeProfitPrice;
        exitReason = 'take_profit';
      } else if (barsInTrade >= maxBarsInTrade) {
        rawExit = price;
        exitReason = 'time_exit';
      }

      if (rawExit > 0) {
        const exitPrice = rawExit * (1 - slipPct);
        const exitCommission = sideFee(exitPrice * positionQty);
        const grossPnl = (exitPrice - entryPrice) * positionQty;
        const netPnl = grossPnl - exitCommission - entryCommission;
        capital += exitPrice * positionQty - exitCommission;
        trades.push({
          entryTime, exitTime: bar.time,
          entryPrice, exitPrice, side: 'long',
          quantity: positionQty, pnl: netPnl,
          pnlPct: (netPnl / (entryPrice * positionQty)) * 100,
          exitReason,
          duration: i - entryIndex,
          initialRisk: entryRisk,
        });
        inPosition = false;
        pendingExit = false;
        barsInTrade = 0;
        stopLossPrice = 0;
        takeProfitPrice = 0;
        highestSinceEntry = 0;
        breakEvenArmed = false;
      }
    }

    // --- 5. Evaluate signals on CLOSED bar — schedule for next bar's open ---
    if (i < candles.length - 1) {
      if (inPosition && !pendingExit) {
        if (evaluateSide(i, indicators, strategy.exitTree, strategy.exitConditions, strategy.exitLogic ?? 'AND', tfCtx)) {
          pendingExit = true;
          exitSignals++;
        }
      } else if (!inPosition && !pendingEntry) {
        if (evaluateSide(i, indicators, strategy.entryTree, strategy.entryConditions, strategy.entryLogic ?? 'AND', tfCtx)) {
          // Gate on entry filters (volume / time-of-day / regime). Exits ignore filters.
          if (!filterCtx || passesFilters(i, candles, strategy.entryFilters, filterCtx)) {
            pendingEntry = true;
            entrySignals++;
          }
        }
      }
    }
  }

  console.log(`[Custom Backtest] Entry signals: ${entrySignals}, Exit signals: ${exitSignals}, Trades closed: ${trades.length}`);

  // Close remaining position at the last bar's close (forced end-of-data exit)
  if (inPosition) {
    const lastBar = candles[candles.length - 1];
    const exitPrice = lastBar.close * (1 - slipPct);
    const exitCommission = sideFee(exitPrice * positionQty);
    const grossPnl = (exitPrice - entryPrice) * positionQty;
    const netPnl = grossPnl - exitCommission - entryCommission;
    capital += exitPrice * positionQty - exitCommission;
    trades.push({
      entryTime, exitTime: lastBar.time,
      entryPrice, exitPrice, side: 'long',
      quantity: positionQty, pnl: netPnl,
      pnlPct: (netPnl / (entryPrice * positionQty)) * 100,
      exitReason: 'end',
      duration: candles.length - 1 - entryIndex,
      initialRisk: entryRisk,
    });
  }

  // Metrics
  const totalReturn = capital - strategy.initialCapital;
  const totalReturnPct = (totalReturn / strategy.initialCapital) * 100;
  const maxDrawdownPct = peakCapital > 0 ? (maxDrawdown / peakCapital) * 100 : 0;

  const wins = trades.filter(t => t.pnl > 0);
  const losses = trades.filter(t => t.pnl <= 0);
  const winRate = trades.length > 0 ? wins.length / trades.length : 0;

  const grossProfit = wins.reduce((s, t) => s + t.pnl, 0);
  const grossLoss = Math.abs(losses.reduce((s, t) => s + t.pnl, 0));
  const profitFactor = grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? Infinity : 0;

  const avgWin = wins.length > 0 ? grossProfit / wins.length : 0;
  const avgLoss = losses.length > 0 ? grossLoss / losses.length : 0;

  const returns = equityCurve.map((e, i) =>
    i === 0 ? 0 : (e.equity - equityCurve[i - 1].equity) / equityCurve[i - 1].equity
  ).slice(1);
  const meanReturn = returns.length > 0 ? returns.reduce((a, b) => a + b, 0) / returns.length : 0;
  const stdReturn = returns.length > 1
    ? Math.sqrt(returns.reduce((a, b) => a + (b - meanReturn) ** 2, 0) / (returns.length - 1))
    : 0;
  const sharpeRatio = stdReturn > 0 ? (meanReturn / stdReturn) * Math.sqrt(252) : 0;

  const exposurePct = equityCurve.length > 0 ? (barsInPosition / equityCurve.length) * 100 : 0;
  const tearSheet = computeTearSheet(equityCurve, trades, strategy.initialCapital, exposurePct);

  return {
    totalReturn, totalReturnPct, sharpeRatio, maxDrawdown, maxDrawdownPct,
    winRate, profitFactor, totalTrades: trades.length,
    winningTrades: wins.length, losingTrades: losses.length,
    avgWin, avgLoss, equityCurve, drawdownCurve, trades,
    tearSheet,
    detectedRegime,
  };
}

// Strategy Templates
export const STRATEGY_TEMPLATES: StrategyDefinition[] = [
  {
    name: 'EMA Crossover',
    description: 'Buy when fast EMA crosses above slow EMA, sell when it crosses below',
    market: 'stocks',
    indicators: [
      { type: 'EMA', params: { period: 9 } },
      { type: 'EMA', params: { period: 21 } },
    ],
    entryConditions: [
      { id: '1', left: 'ema1', operator: 'crosses_above', right: 'ema2' },
    ],
    exitConditions: [
      { id: '1', left: 'ema1', operator: 'crosses_below', right: 'ema2' },
    ],
    stopLoss: { type: 'atr', value: 2 },
    takeProfit: { type: 'rr_ratio', value: 3 },
    initialCapital: 100000,
    positionSizePct: 10,
    commissionPct: 0.001,
  },
  {
    name: 'RSI Reversal',
    description: 'Buy when RSI crosses above 30 (oversold), exit when RSI crosses above 70',
    market: 'stocks',
    indicators: [
      { type: 'RSI', params: { period: 14 } },
    ],
    entryConditions: [
      { id: '1', left: 'rsi', operator: 'crosses_above', right: 'value', rightValue: 30 },
    ],
    exitConditions: [
      { id: '1', left: 'rsi', operator: '>', right: 'value', rightValue: 70 },
    ],
    stopLoss: { type: 'percentage', value: 3 },
    takeProfit: { type: 'percentage', value: 6 },
    initialCapital: 100000,
    positionSizePct: 10,
    commissionPct: 0.001,
  },
  {
    name: 'Bollinger Bounce',
    description: 'Buy at lower BB, sell at upper BB with RSI confirmation',
    market: 'crypto',
    indicators: [
      { type: 'BollingerBands', params: { period: 20, stdDev: 2 } },
      { type: 'RSI', params: { period: 14 } },
    ],
    entryConditions: [
      { id: '1', left: 'price', operator: '<', right: 'bb_lower' },
      { id: '2', left: 'rsi', operator: '<', right: 'value', rightValue: 35 },
    ],
    exitConditions: [
      { id: '1', left: 'price', operator: '>', right: 'bb_upper' },
    ],
    stopLoss: { type: 'percentage', value: 4 },
    takeProfit: { type: 'rr_ratio', value: 2.5 },
    initialCapital: 100000,
    positionSizePct: 15,
    commissionPct: 0.001,
  },
  {
    name: 'MACD Momentum',
    description: 'Enter on MACD histogram turning positive, exit on turning negative',
    market: 'stocks',
    indicators: [
      { type: 'MACD', params: { fastPeriod: 12, slowPeriod: 26, signalPeriod: 9 } },
      { type: 'SMA', params: { period: 50 } },
    ],
    entryConditions: [
      { id: '1', left: 'macd_line', operator: 'crosses_above', right: 'macd_signal' },
      { id: '2', left: 'price', operator: '>', right: 'sma1' },
    ],
    exitConditions: [
      { id: '1', left: 'macd_line', operator: 'crosses_below', right: 'macd_signal' },
    ],
    stopLoss: { type: 'atr', value: 1.5 },
    takeProfit: { type: 'rr_ratio', value: 2 },
    initialCapital: 100000,
    positionSizePct: 10,
    commissionPct: 0.001,
  },
  {
    name: 'Triple EMA',
    description: 'Triple EMA filter: fast crosses mid with RSI > 50 confirmation',
    market: 'stocks',
    indicators: [
      { type: 'EMA', params: { period: 9 } },
      { type: 'EMA', params: { period: 21 } },
      { type: 'RSI', params: { period: 14 } },
    ],
    entryConditions: [
      { id: '1', left: 'ema1', operator: 'crosses_above', right: 'ema2' },
      { id: '2', left: 'rsi', operator: '>', right: 'value', rightValue: 50 },
    ],
    exitConditions: [
      { id: '1', left: 'ema1', operator: 'crosses_below', right: 'ema2' },
    ],
    stopLoss: { type: 'atr', value: 2 },
    takeProfit: { type: 'rr_ratio', value: 2.5 },
    initialCapital: 100000,
    positionSizePct: 15,
    commissionPct: 0.001,
  },
  {
    name: 'Mean Reversion',
    description: 'SMA mean reversion: buy below lower BB with RSI oversold, exit at SMA',
    market: 'stocks',
    indicators: [
      { type: 'SMA', params: { period: 20 } },
      { type: 'BollingerBands', params: { period: 20, stdDev: 2 } },
      { type: 'RSI', params: { period: 14 } },
    ],
    entryConditions: [
      { id: '1', left: 'price', operator: '<', right: 'bb_lower' },
      { id: '2', left: 'rsi', operator: 'crosses_above', right: 'value', rightValue: 25 },
    ],
    exitConditions: [
      { id: '1', left: 'price', operator: '>', right: 'sma1' },
    ],
    stopLoss: { type: 'percentage', value: 5 },
    takeProfit: { type: 'percentage', value: 10 },
    initialCapital: 200000,
    positionSizePct: 20,
    commissionPct: 0.001,
  },
  {
    name: 'Scalper RSI',
    description: 'Quick RSI scalp: enter on deep oversold, exit fast on overbought',
    market: 'crypto',
    indicators: [
      { type: 'RSI', params: { period: 7 } },
      { type: 'EMA', params: { period: 20 } },
    ],
    entryConditions: [
      { id: '1', left: 'rsi', operator: 'crosses_above', right: 'value', rightValue: 20 },
      { id: '2', left: 'price', operator: '>', right: 'ema1' },
    ],
    exitConditions: [
      { id: '1', left: 'rsi', operator: '>', right: 'value', rightValue: 65 },
    ],
    stopLoss: { type: 'percentage', value: 2 },
    takeProfit: { type: 'rr_ratio', value: 2 },
    initialCapital: 50000,
    positionSizePct: 25,
    commissionPct: 0.001,
  },
  {
    name: 'BB Squeeze',
    description: 'Bollinger Band squeeze breakout with MACD confirmation',
    market: 'stocks',
    indicators: [
      { type: 'BollingerBands', params: { period: 20, stdDev: 2 } },
      { type: 'MACD', params: { fastPeriod: 12, slowPeriod: 26, signalPeriod: 9 } },
    ],
    entryConditions: [
      { id: '1', left: 'price', operator: 'crosses_above', right: 'bb_upper' },
      { id: '2', left: 'macd_histogram', operator: '>', right: 'value', rightValue: 0 },
    ],
    exitConditions: [
      { id: '1', left: 'price', operator: '<', right: 'bb_middle' },
    ],
    stopLoss: { type: 'atr', value: 1.5 },
    takeProfit: { type: 'rr_ratio', value: 3 },
    initialCapital: 100000,
    positionSizePct: 10,
    commissionPct: 0.001,
  },
];

export function exportTradesCSV(trades: StrategyTrade[]): string {
  const header = 'Entry Time,Exit Time,Entry Price,Exit Price,Side,Quantity,P&L,P&L %,Exit Reason,Duration (bars)\n';
  const rows = trades.map(t =>
    `${new Date(t.entryTime * 1000).toISOString()},${new Date(t.exitTime * 1000).toISOString()},${t.entryPrice.toFixed(2)},${t.exitPrice.toFixed(2)},${t.side},${t.quantity},${t.pnl.toFixed(2)},${t.pnlPct.toFixed(2)}%,${t.exitReason},${t.duration}`
  ).join('\n');
  return header + rows;
}
