// Run lifecycle telemetry for notification jobs: one row per run in
// public.notification_job_runs (started → completed | failed). Never per-user.

export interface JobCounters {
  records_examined: number;
  records_processed: number;
  recipients_found: number;
  devices_found: number;
  notifications_queued: number;
  sent: number;
  failed: number;
  suppressed: number;
}

export class LookupFailedError extends Error {
  constructor(stage: string, cause: unknown) {
    super(`lookup_failed at ${stage}: ${(cause as any)?.message ?? String(cause)}`);
    this.name = "LookupFailedError";
  }
}

/** Unwrap a Supabase response; a query error is a failure, never "no rows". */
export function must<T>(stage: string, res: { data: T | null; error: any }): T {
  if (res.error) throw new LookupFailedError(stage, res.error);
  return (res.data ?? ([] as unknown as T));
}

export async function startJobRun(admin: any, job: string, details: Record<string, unknown> = {}) {
  const c: JobCounters = {
    records_examined: 0, records_processed: 0, recipients_found: 0, devices_found: 0,
    notifications_queued: 0, sent: 0, failed: 0, suppressed: 0,
  };
  let runId: string | null = null;
  try {
    const { data, error } = await admin.from("notification_job_runs")
      .insert({ job, status: "started", details }).select("id").single();
    if (error) console.warn(`[job-run] ${job} start insert failed`, error.message);
    runId = data?.id ?? null;
  } catch (e) {
    console.warn(`[job-run] ${job} start insert threw`, String(e));
  }

  const finish = async (status: "completed" | "failed", extra: Record<string, unknown> = {}, error?: string) => {
    const row = { status, completed_at: new Date().toISOString(), ...c, error: error ?? null, details: { ...details, ...extra } };
    console.log(JSON.stringify({ job, run_id: runId, ...row }));
    if (!runId) return;
    const { error: upErr } = await admin.from("notification_job_runs").update(row).eq("id", runId);
    if (upErr) console.warn(`[job-run] ${job} finish update failed`, upErr.message);
  };

  return { counters: c, runId, complete: (extra?: Record<string, unknown>) => finish("completed", extra), fail: (err: unknown, extra?: Record<string, unknown>) => finish("failed", extra, (err as any)?.message ?? String(err)) };
}

/** Invoke send-push; a transport or function error is a failure, not a silent zero. */
export async function invokeSendPush(admin: any, body: Record<string, unknown>): Promise<any> {
  const { data, error } = await admin.functions.invoke("send-push", { body });
  if (error) {
    let detail = String(error?.message ?? error);
    try { detail = await error.context?.text?.() || detail; } catch { /* keep message */ }
    throw new Error(`send-push failed: ${detail}`);
  }
  if (data?.error) throw new Error(`send-push failed: ${data.error}`);
  return data;
}
