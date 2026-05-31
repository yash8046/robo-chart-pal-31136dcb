/// <reference lib="webworker" />
// Backtest worker — runs the heavy strategy engine off the main thread
// so the UI stays responsive (60fps) during compute.
import { runCustomStrategy, type StrategyDefinition } from '@/lib/strategyEngine';
import type { OHLCV } from '@/lib/technicalIndicators';

type RunMsg = {
  id: number;
  type: 'run';
  candles: OHLCV[];
  strategy: StrategyDefinition;
};

type InboundMsg = RunMsg;

self.addEventListener('message', (ev: MessageEvent<InboundMsg>) => {
  const msg = ev.data;
  if (!msg || msg.type !== 'run') return;
  try {
    const t0 = performance.now();
    const result = runCustomStrategy(msg.candles, msg.strategy);
    const elapsedMs = performance.now() - t0;
    (self as unknown as Worker).postMessage({ id: msg.id, ok: true, result, elapsedMs });
  } catch (err: any) {
    (self as unknown as Worker).postMessage({
      id: msg.id,
      ok: false,
      error: err?.message || String(err),
    });
  }
});
