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

/**
 * Collects per-user personal sends and delivers them through send-push `batch`
 * requests (max 50 items each). The platform rate-limits function-to-function
 * calls (~30 per trace); one invoke per user silently failed every send after
 * the 30th. Each item keeps its exact personal-send semantics in send-push.
 */
export const PUSH_BATCH_SIZE = 50;
export function createPushBatcher(admin: any, c: JobCounters, label: string) {
  type Item = { payload: Record<string, unknown>; onResult?: (ok: boolean, r: any) => Promise<void> | void };
  let queue: Item[] = [];
  let calls = 0;
  const flush = async () => {
    while (queue.length) {
      const chunk = queue.slice(0, PUSH_BATCH_SIZE);
      queue = queue.slice(PUSH_BATCH_SIZE);
      calls++;
      let results: any[] | null = null;
      let transportErr: string | null = null;
      try {
        const data = await invokeSendPush(admin, { batch: chunk.map((i) => i.payload) });
        results = Array.isArray(data?.results) ? data.results : null;
        if (!results || results.length !== chunk.length) transportErr = "send-push batch returned malformed results";
      } catch (e) { transportErr = String((e as any)?.message ?? e); }
      for (let k = 0; k < chunk.length; k++) {
        const r = transportErr ? null : results![k];
        const ok = !transportErr && !r?.error;
        if (ok) {
          c.notifications_queued++;
          c.sent += r?.sent ?? 0;
          c.failed += r?.failed ?? 0;
          c.devices_found += r?.devices ?? 0;
        } else {
          c.failed++;
          console.warn(`[${label}] send failed`, String(transportErr ?? r?.error).slice(0, 300));
        }
        try { await chunk[k].onResult?.(ok, r); } catch (e) { console.warn(`[${label}] onResult threw`, String(e)); }
      }
    }
  };
  return {
    add: async (payload: Record<string, unknown>, onResult?: Item["onResult"]) => {
      queue.push({ payload, onResult });
      if (queue.length >= PUSH_BATCH_SIZE) await flush();
    },
    flush,
    get calls() { return calls; },
  };
}
