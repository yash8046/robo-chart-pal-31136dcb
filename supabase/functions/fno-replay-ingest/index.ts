// Scheduler-only: after each session, stores the completed day's real underlying candles for
// active index instruments so they stay replayable after the provider's 1-minute window ends.
// Stock days are ingested on demand when a user opens them. Idempotent: stored days are skipped.
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { adminClient } from '../_shared/edgeGuard.ts';
import { rejectUntrustedJobCaller } from '../_shared/auth/cronGuard.ts';
import { startJobRun } from '../_shared/notifications/jobRun.ts';
import { loadFnoRuntime } from '../_shared/options/runtime.ts';
import { activeInstruments } from '../_shared/options/instruments.ts';
import { candidateReplayDates } from '../_shared/replay/calendar.ts';
import { historicalDatasetId } from '../_shared/replay/historical.ts';
import { ingestUnderlyingDay } from '../_shared/replay/ingest.ts';

const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
/** Recent sessions to (re)check each run: catches a missed run without re-fetching stored days. */
const DAYS_PER_RUN = 3;

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  const denied = await rejectUntrustedJobCaller(req, corsHeaders);
  if (denied) return denied;
  const admin = adminClient();
  await loadFnoRuntime(admin, true);
  const run = await startJobRun(admin, 'fno-replay-ingest', {});
  const c = run.counters;
  const stored: string[] = [], failed: { id: string; reason: string }[] = [];
  try {
    const dates = candidateReplayDates(Date.now()).slice(0, DAYS_PER_RUN);
    const indices = activeInstruments().filter(inst => inst.kind === 'index');
    const ids = indices.flatMap(inst => dates.map(date => ({ inst, date, id: historicalDatasetId(inst.symbol, date) })));
    const { data: existing, error } = await admin.from('replay_datasets').select('id').in('id', ids.map(item => item.id));
    if (error) throw new Error(`replay_datasets lookup failed: ${error.message}`);
    const have = new Set((existing ?? []).map((row: { id: string }) => row.id));
    for (const item of ids) {
      c.records_examined++;
      if (have.has(item.id)) continue;
      try { await ingestUnderlyingDay(admin, item.inst, item.date); stored.push(item.id); c.records_processed++; }
      catch (e) { failed.push({ id: item.id, reason: e instanceof Error ? e.message : String(e) }); }
    }
    await run.complete({ stored, failed });
    return json({ ok: true, stored, failed });
  } catch (e) {
    await run.fail(e, { stored, failed });
    console.error('fno-replay-ingest failed', e);
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});
