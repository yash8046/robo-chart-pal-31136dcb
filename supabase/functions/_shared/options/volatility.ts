// Completed daily close-to-close log-return volatility; no forward/current bar.
export function realizedVolatility(closes: number[], lookback = 30, minimumReturns = 20): number | null {
  if (!Number.isInteger(lookback) || lookback < minimumReturns) return null;
  const sample = closes.slice(-(lookback + 1));
  if (sample.length < minimumReturns + 1 || sample.some(c => !Number.isFinite(c) || c <= 0)) return null;
  const returns = sample.slice(1).map((c, i) => Math.log(c / sample[i]));
  const mean = returns.reduce((sum, r) => sum + r, 0) / returns.length;
  const variance = returns.reduce((sum, r) => sum + (r - mean) ** 2, 0) / (returns.length - 1);
  const annualized = Math.sqrt(variance * 252);
  return Number.isFinite(annualized) && annualized > 0 ? annualized : null;
}

/** NSE FAOP70382 / FAOP67134; use the prior month's final completed close. */
export function stockTicks(monthEndClose: number): { optionTick: number; futureTick: number } {
  if (!(Number.isFinite(monthEndClose) && monthEndClose > 0)) throw new Error('Missing month-end close for stock ticks.');
  return { optionTick: monthEndClose < 250 ? 0.01 : 0.05, futureTick: monthEndClose < 250 ? 0.01 : monthEndClose <= 1000 ? 0.05 : monthEndClose <= 5000 ? 0.1 : monthEndClose <= 10000 ? 0.5 : monthEndClose <= 20000 ? 1 : 5 };
}