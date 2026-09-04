/**
 * Background-safe AI analysis job runner.
 *
 * Guarantees:
 *   1. A job started on one page keeps running even after the user navigates
 *      away, presses Back, or backgrounds the app (Capacitor WebView survives).
 *   2. Concurrent callers for the same key share the same in-flight promise —
 *      no duplicate AI calls, no wasted credits.
 *   3. The job lifecycle is persisted server-side in `public.ai_analysis_jobs`
 *      (queued/processing → completed/failed) together with the analysis
 *      result and its dynamically-calculated expiry, so returning to the asset
 *      later loads the analysis instantly without re-generating it.
 *   4. When a job completes, the server creates an in-app notification
 *      ("AI Analysis Ready") and — on native — a local device notification is
 *      fired if the user isn't already looking at that AI tab.
 */
import { toast } from 'sonner';
import { AssetType, notifyAiReady, isUserViewingAi } from './localAiNotifications';
import { completeJob, failJob, releaseJob, startJob, type AiAnalysisJobRow } from './aiAnalysisJobs';
import type { ExpiryResult } from './analysisExpiry';

type Job<T> = { promise: Promise<T>; startedAt: number; jobId: string | null };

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
  /** Stable server-side key (see buildAssetKey). Enables persistence. */
  assetKey?: string;
  timeframe?: string;
}

export interface AiJobOptions<T> {
  /**
   * Skip the server-side cache and always generate a fresh analysis.
   * Default false: a still-valid completed job (expires_at > now, evaluated by
   * the database using server time) is returned without calling the AI.
   */
  force?: boolean;
  /** Called when a still-valid cached analysis was served from the database. */
  onCacheHit?: (row: AiAnalysisJobRow) => void;
  /** Computes the dynamic expiry for the produced analysis. */
  computeExpiry?: (result: T) => ExpiryResult;
  /** Called with the persisted job row once the result is stored. */
  onPersisted?: (row: AiAnalysisJobRow) => void;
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
  options: AiJobOptions<T> = {},
): Promise<T> {
  const existing = inflight.get(key);
  if (existing) return existing.promise;

  const localId = nextJobId();
  const promise = (async () => {
    // Register the job server-side first so other devices/sessions and a page
    // reload can see "Analysis in progress" instead of starting a duplicate.
    let serverJobId: string | null = null;
    if (meta.assetKey) {
      let row = await startJob({
        assetKey: meta.assetKey,
        assetType: meta.assetType,
        symbol: meta.symbol,
        displaySymbol: meta.displaySymbol,
        timeframe: meta.timeframe,
        force: options.force ?? false,
      });
      // Cache-first: the RPC returns a completed row when a stored analysis is
      // still inside its dynamically-calculated expiry window. Serve it and
      // never touch the AI provider. Guard against broken/legacy rows with a
      // missing or already-past expiry.
      if (
        row &&
        row.status === 'completed' &&
        row.result &&
        row.expires_at &&
        new Date(row.expires_at).getTime() > Date.now()
      ) {
        options.onCacheHit?.(row);
        return row.result as T;
      }
      if (row && row.error === 'LOCKED') {
        // A still-valid stored analysis exists but the user could not be
        // charged for it. Never regenerate (that would hand out a fresh
        // analysis for free) — surface the credit error instead.
        toast.error('Not enough credits', {
          description: 'You need credits to view this AI analysis.',
        });
        const err: any = new Error('INSUFFICIENT_CREDITS');
        err.code = 'INSUFFICIENT_CREDITS';
        throw err;
      }
      if (row && row.status === 'completed') {

        // Expired/invalid stored analysis — force a brand-new job row.
        const fresh = await startJob({
          assetKey: meta.assetKey,
          assetType: meta.assetType,
          symbol: meta.symbol,
          displaySymbol: meta.displaySymbol,
          timeframe: meta.timeframe,
          force: true,
        });
        if (fresh) row = fresh;
      }
      if (row) {
        serverJobId = row.id;
        const rec = inflight.get(key);
        if (rec) rec.jobId = row.id;
      }
    }

    try {
      const result = await task();
      // If the task returned literal true it means "served from cache" — do
      // not persist or notify; the user hasn't waited for anything. The server
      // job must still be released, otherwise the row stays 'processing'.
      if ((result as any) === true) {
        if (serverJobId) await releaseJob(serverJobId, 'Served from cache').catch(() => {});
        return result;
      }

      let persisted = false;
      if (serverJobId && options.computeExpiry) {
        try {
          const expiry = options.computeExpiry(result);
          const row = await completeJob(serverJobId, result, expiry);
          if (row) {
            persisted = true;
            options.onPersisted?.(row);
          }
        } catch (e) {
          console.warn('[ai-jobs] persist failed', e);
        }
      }
      // Never abandon a registered job: release it so the UI can recover.
      if (serverJobId && !persisted) {
        await releaseJob(serverJobId, 'Completed without a stored result').catch(() => {});
      }
      notifyAiReady({
        jobId: localId,
        assetType: meta.assetType,
        symbol: meta.symbol,
        displaySymbol: meta.displaySymbol,
      }).catch(() => {});
      // Small in-app toast so the user gets feedback even when the analysis
      // finished while they were on another screen.
      if (!isUserViewingAi(meta.assetType, meta.symbol)) {
        const label = meta.displaySymbol || meta.symbol;
        toast.success('AI analysis ready', {
          description: `${label} insights have been generated.`,
          duration: 5000,
          action: {
            label: 'View',
            onClick: () => {
              const route = meta.assetType === 'crypto' ? 'crypto' : 'stock';
              try {
                window.location.hash = `#/${route}/${encodeURIComponent(meta.symbol)}?tab=ai`;
              } catch {}
            },
          },
        });
      }

      return result;
    } catch (e: any) {
      if (serverJobId) {
        await failJob(serverJobId, e?.message || 'AI analysis failed').catch(() => {});
      }
      throw e;
    } finally {
      // Small delay before releasing so a re-mount within the same tick
      // still deduplicates.
      setTimeout(() => {
        if (inflight.get(key)?.promise === promise) inflight.delete(key);
      }, 250);
    }
  })();

  inflight.set(key, { promise, startedAt: Date.now(), jobId: null });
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
