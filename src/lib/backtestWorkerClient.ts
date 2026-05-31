// Singleton client for the backtest Web Worker.
// Falls back to synchronous execution if Worker construction fails
// (e.g., SSR, very old WebView, or restrictive CSP).
import { runCustomStrategy, type StrategyDefinition, type StrategyResult } from '@/lib/strategyEngine';
import type { OHLCV } from '@/lib/technicalIndicators';

let worker: Worker | null = null;
let nextId = 1;
const pending = new Map<
  number,
  { resolve: (r: StrategyResult) => void; reject: (e: Error) => void }
>();

function ensureWorker(): Worker | null {
  if (worker) return worker;
  if (typeof Worker === 'undefined') return null;
  try {
    worker = new Worker(new URL('../workers/backtest.worker.ts', import.meta.url), {
      type: 'module',
      name: 'backtest-worker',
    });
    worker.addEventListener('message', (ev: MessageEvent<any>) => {
      const { id, ok, result, error, elapsedMs } = ev.data || {};
      const p = pending.get(id);
      if (!p) return;
      pending.delete(id);
      if (ok) {
        if (typeof elapsedMs === 'number') {
          console.log(`[Backtest Worker] Completed in ${elapsedMs.toFixed(0)}ms`);
        }
        p.resolve(result as StrategyResult);
      } else {
        p.reject(new Error(error || 'Worker error'));
      }
    });
    worker.addEventListener('error', (ev) => {
      console.error('[Backtest Worker] Fatal error:', ev.message);
      // Reject all in-flight requests and drop the worker so the next call
      // tries to recreate it (or falls back to main thread).
      pending.forEach((p) => p.reject(new Error(ev.message || 'Worker crashed')));
      pending.clear();
      try { worker?.terminate(); } catch {}
      worker = null;
    });
    return worker;
  } catch (err) {
    console.warn('[Backtest Worker] Construction failed, will run on main thread:', err);
    return null;
  }
}

export function runCustomStrategyAsync(
  candles: OHLCV[],
  strategy: StrategyDefinition,
): Promise<StrategyResult> {
  const w = ensureWorker();
  if (!w) {
    // Fallback: yield once so the spinner can paint, then run inline.
    return new Promise((resolve, reject) => {
      setTimeout(() => {
        try { resolve(runCustomStrategy(candles, strategy)); }
        catch (e: any) { reject(e); }
      }, 0);
    });
  }
  const id = nextId++;
  return new Promise<StrategyResult>((resolve, reject) => {
    pending.set(id, { resolve, reject });
    w.postMessage({ id, type: 'run', candles, strategy });
  });
}

export function terminateBacktestWorker() {
  if (worker) {
    try { worker.terminate(); } catch {}
    worker = null;
    pending.forEach((p) => p.reject(new Error('Worker terminated')));
    pending.clear();
  }
}
