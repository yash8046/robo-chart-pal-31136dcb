/**
 * Background-safe AI analysis job runner.
 *
 * Guarantees:
 *   1. A job started on one page keeps running even after the user navigates
 *      away, presses Back, or backgrounds the app (Capacitor WebView survives).
 *   2. Concurrent callers for the same key share the same in-flight promise —
 *      no duplicate AI calls, no wasted credits.
 *   3. When a job completes, the result is written to the shared cache and,
 *      if the user isn't looking at the corresponding AI Insights tab, a
 *      local notification fires.
 *
 * NOTE: on true app-kill (process torn down mid-flight) the runner cannot
 * survive — that would require a server-side job queue. The runner covers
 * every in-session and background-app case, which is what causes the vast
 * majority of "AI analysis was lost" reports.
 */
import { AssetType, notifyAiReady } from './localAiNotifications';

type Job<T> = { promise: Promise<T>; startedAt: number };

const inflight = new Map<string, Job<any>>();

let jobCounter = 0;
function nextJobId() {
  jobCounter += 1;
  return `${Date.now().toString(36)}-${jobCounter}`;
}

export interface AiJobMeta {
  assetType: AssetType;
  symbol: string;
  displaySymbol?: string;
}

/**
 * Runs `task` once per `key`. Concurrent calls receive the same promise.
 * On success (result === true means cache-hit — no notification), fires a
 * local notification if the user is off the AI tab.
 */
export function runAiJob<T>(
  key: string,
  meta: AiJobMeta,
  task: () => Promise<T>,
): Promise<T> {
  const existing = inflight.get(key);
  if (existing) return existing.promise;

  const jobId = nextJobId();
  const promise = (async () => {
    try {
      const result = await task();
      // If the task returned literal true it means "served from cache" — do
      // not fire a notification; the user hasn't waited for anything.
      if ((result as any) !== true) {
        notifyAiReady({
          jobId,
          assetType: meta.assetType,
          symbol: meta.symbol,
          displaySymbol: meta.displaySymbol,
        }).catch(() => {});
      }
      return result;
    } finally {
      // Small delay before releasing so a re-mount within the same tick
      // still deduplicates.
      setTimeout(() => {
        if (inflight.get(key)?.promise === promise) inflight.delete(key);
      }, 250);
    }
  })();

  inflight.set(key, { promise, startedAt: Date.now() });
  return promise;
}

export function isAiJobInflight(key: string): boolean {
  return inflight.has(key);
}

/**
 * Returns the promise of an in-flight job for `key`, or null. Used by hooks
 * that re-mount after navigation so they can re-attach to a running job
 * (show the "Analyzing…" animation, then hydrate the result on completion)
 * without triggering a duplicate AI call.
 */
export function getAiJobPromise<T = unknown>(key: string): Promise<T> | null {
  const job = inflight.get(key);
  return job ? (job.promise as Promise<T>) : null;
}
