import type { ReplayBar } from '../../../supabase/functions/_shared/replay/types';

/** Execution bars complete at time; chart axes consistently label their opening time. */
export function replayChartTimestamps(bars: ReplayBar[], timeframe: number, intervalSeconds: number): ReplayBar[] {
  return timeframe === intervalSeconds ? bars.map(bar => ({ ...bar, time: bar.time - intervalSeconds })) : bars;
}

/** Last defensive boundary before lightweight-charts: never sort or repair bad OHLCV. */
export function validReplayChartBars(bars: ReplayBar[]): ReplayBar[] {
  let previous = -Infinity;
  return bars.filter(bar => {
    const valid = [bar.time, bar.open, bar.high, bar.low, bar.close].every(Number.isFinite) && bar.time > previous && bar.high >= Math.max(bar.open, bar.close, bar.low) && bar.low <= Math.min(bar.open, bar.close, bar.high) && (bar.volume === undefined || (Number.isFinite(bar.volume) && bar.volume >= 0));
    if (valid) previous = bar.time;
    return valid;
  });
}