/**
 * Full TearSheet metrics shared by the preset (technicalIndicators.runBacktest)
 * and custom (strategyEngine.runCustomStrategy) engines.
 *
 * Pure: takes an equity curve + closed trades + the initial capital and returns
 * institutional-grade risk/return stats. Sharpe / maxDD / winRate / profitFactor
 * stay in the engine result; these add the "next layer" Tear Sheet wants:
 *
 *  - sortinoRatio: like Sharpe but only penalises downside volatility.
 *  - cagr:         compound annual growth rate.
 *  - varPct95:     1-bar historical Value-at-Risk at 95% (left-tail loss, % of equity).
 *  - exposurePct:  % of bars spent holding a position.
 *  - avgRMultiple: mean (pnl / initialRisk) across trades that had a stop.
 *  - expectancyR:  same as avgRMultiple — restated for readability in UI.
 *  - sumRMultiple: total R earned across the run.
 */

export interface TearSheetMetrics {
  sortinoRatio: number;
  cagr: number;
  varPct95: number;
  exposurePct: number;
  avgRMultiple: number;
  expectancyR: number;
  sumRMultiple: number;
}

interface EquityPoint { time: number; equity: number; }
interface TradeLike {
  entryTime: number;
  exitTime: number;
  pnl: number;
  initialRisk?: number; // risk per unit × qty in same currency as pnl
}

/** Annualisation factor — same convention as Sharpe: ≈252 trading bars/yr. */
const ANNUAL_BARS = 252;

export function computeTearSheet(
  equityCurve: EquityPoint[],
  trades: TradeLike[],
  initialCapital: number,
  /** % of bars where a position was open (engine knows; pass through). */
  barsInPositionPct: number,
): TearSheetMetrics {
  if (equityCurve.length < 2 || initialCapital <= 0) {
    return { sortinoRatio: 0, cagr: 0, varPct95: 0, exposurePct: barsInPositionPct,
             avgRMultiple: 0, expectancyR: 0, sumRMultiple: 0 };
  }

  // Per-bar returns from the equity curve.
  const returns: number[] = [];
  for (let i = 1; i < equityCurve.length; i++) {
    const prev = equityCurve[i - 1].equity;
    if (prev > 0) returns.push((equityCurve[i].equity - prev) / prev);
  }

  // --- Sortino (downside-deviation Sharpe) ---
  const mean = returns.length > 0 ? returns.reduce((a, b) => a + b, 0) / returns.length : 0;
  const downside = returns.filter(r => r < 0);
  const downsideSqSum = downside.reduce((s, r) => s + r * r, 0);
  const downsideDev = downside.length > 0 ? Math.sqrt(downsideSqSum / downside.length) : 0;
  const sortinoRatio = downsideDev > 0 ? (mean / downsideDev) * Math.sqrt(ANNUAL_BARS) : 0;

  // --- CAGR — uses wall-clock span between first and last equity point. ---
  const finalEquity = equityCurve[equityCurve.length - 1].equity;
  const firstTime = equityCurve[0].time;
  const lastTime = equityCurve[equityCurve.length - 1].time;
  // candle times are unix seconds in this codebase.
  const years = Math.max(1 / 365, (lastTime - firstTime) / (365.25 * 24 * 3600));
  const cagr = finalEquity > 0 && initialCapital > 0
    ? (Math.pow(finalEquity / initialCapital, 1 / years) - 1) * 100
    : 0;

  // --- Historical VaR @ 95% — left-tail loss expressed as % of equity. ---
  let varPct95 = 0;
  if (returns.length >= 20) {
    const sorted = [...returns].sort((a, b) => a - b);
    const idx = Math.floor(0.05 * sorted.length);
    varPct95 = Math.abs(sorted[idx]) * 100; // positive number = expected loss
  }

  // --- R-multiples — only count trades that had a stop. ---
  const rTrades = trades.filter(t => t.initialRisk && t.initialRisk > 0);
  const rValues = rTrades.map(t => t.pnl / (t.initialRisk as number));
  const sumRMultiple = rValues.reduce((s, r) => s + r, 0);
  const avgRMultiple = rValues.length > 0 ? sumRMultiple / rValues.length : 0;

  return {
    sortinoRatio,
    cagr,
    varPct95,
    exposurePct: barsInPositionPct,
    avgRMultiple,
    expectancyR: avgRMultiple,
    sumRMultiple,
  };
}
