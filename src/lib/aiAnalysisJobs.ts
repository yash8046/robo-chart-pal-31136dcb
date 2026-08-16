/**
 * Server-persisted AI analysis job lifecycle.
 *
 * Jobs live in `public.ai_analysis_jobs`. The client starts a job (RPC dedupes
 * against any already-running job or still-valid analysis), runs the AI
 * pipeline through the existing edge functions, then persists the result with
 * its dynamically-calculated expiry. Completion also creates the in-app
 * "AI Analysis Ready" notification (server-side, once per job).
 */
import { supabase } from '@/integrations/supabase/client';
import type { ExpiryResult } from '@/lib/analysisExpiry';

export type JobStatus = 'queued' | 'processing' | 'completed' | 'failed' | 'expired';

export interface AiAnalysisJobRow {
  id: string;
  user_id: string;
  asset_key: string;
  asset_type: 'stock' | 'crypto' | string;
  symbol: string;
  display_symbol: string | null;
  timeframe: string | null;
  status: JobStatus;
  progress: number;
  result: any | null;
  error: string | null;
  generated_at: string | null;
  expires_at: string | null;
  expiration_reason: string | null;
  market_state: string | null;
  market_session: string | null;
  volatility_snapshot: any | null;
  data_timestamp: string | null;
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
  failed_at: string | null;
}

const db = supabase as any;

/** Stable per-asset key. Timeframe is part of it so 1h vs 1d are distinct. */
export function buildAssetKey(parts: {
  assetType: 'stock' | 'crypto';
  symbol: string;
  timeframe?: string;
  marketRegion?: string;
}) {
  return [parts.assetType, parts.symbol, parts.timeframe ?? '', parts.marketRegion ?? '']
    .join(':')
    .toUpperCase();
}

export async function startJob(input: {
  assetKey: string;
  assetType: 'stock' | 'crypto';
  symbol: string;
  displaySymbol?: string;
  timeframe?: string;
  /** Force a brand-new job row even if a still-valid analysis exists. */
  force?: boolean;
}): Promise<AiAnalysisJobRow | null> {
  const { data, error } = await db.rpc('ai_analysis_start_job', {
    _asset_key: input.assetKey,
    _asset_type: input.assetType,
    _symbol: input.symbol,
    _display_symbol: input.displaySymbol ?? null,
    _timeframe: input.timeframe ?? null,
    _force: input.force ?? false,
  });
  if (error) {
    console.warn('[ai-jobs] startJob failed', error.message);
    return null;
  }
  return (data as AiAnalysisJobRow) ?? null;
}

export async function completeJob(
  jobId: string,
  result: unknown,
  expiry: ExpiryResult,
): Promise<AiAnalysisJobRow | null> {
  const { data, error } = await db.rpc('ai_analysis_complete_job', {
    _job_id: jobId,
    _result: result as any,
    _expires_at: new Date(expiry.expiresAt).toISOString(),
    _expiration_reason: expiry.expirationReason,
    _market_state: expiry.marketState,
    _market_session: expiry.marketSession,
    _volatility_snapshot: expiry.volatilitySnapshot as any,
    _data_timestamp: new Date(expiry.generatedAt).toISOString(),
    _notify: true,
  });
  if (error) {
    console.warn('[ai-jobs] completeJob failed', error.message);
    return null;
  }
  return (data as AiAnalysisJobRow) ?? null;
}

export async function failJob(jobId: string, message: string) {
  const { error } = await db.rpc('ai_analysis_fail_job', { _job_id: jobId, _error: message });
  if (error) console.warn('[ai-jobs] failJob failed', error.message);
}

/**
 * Releases a job that produced no persistable result (cache hit, or the caller
 * supplied no expiry). Without this the row stays 'processing' forever and the
 * UI wedges on "Analysis in progress".
 */
export async function releaseJob(jobId: string, reason?: string) {
  const { error } = await db.rpc('ai_analysis_release_job', {
    _job_id: jobId,
    _reason: reason ?? null,
  });
  if (error) console.warn('[ai-jobs] releaseJob failed', error.message);
}

export async function fetchLatestJob(assetKey: string): Promise<AiAnalysisJobRow | null> {
  const { data, error } = await db.rpc('ai_analysis_latest', { _asset_key: assetKey });
  if (error) {
    console.warn('[ai-jobs] fetchLatestJob failed', error.message);
    return null;
  }
  return (data as AiAnalysisJobRow) ?? null;
}

export function jobIsValid(job: AiAnalysisJobRow | null): boolean {
  return (
    !!job &&
    job.status === 'completed' &&
    !!job.expires_at &&
    new Date(job.expires_at).getTime() > Date.now()
  );
}

export interface AnalysisMeta {
  jobId: string;
  generatedAt: number;
  expiresAt: number;
  expirationReason: string;
  marketSession: string | null;
  marketState: string | null;
  volatility: any;
}

export function jobMeta(job: AiAnalysisJobRow): AnalysisMeta | null {
  if (!job.generated_at || !job.expires_at) return null;
  return {
    jobId: job.id,
    generatedAt: new Date(job.generated_at).getTime(),
    expiresAt: new Date(job.expires_at).getTime(),
    expirationReason: job.expiration_reason ?? '',
    marketSession: job.market_session,
    marketState: job.market_state,
    volatility: job.volatility_snapshot,
  };
}
