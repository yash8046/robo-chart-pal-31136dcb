import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { z } from 'npm:zod@3.23.8';
import { adminClient, anonRateKey, authenticateOptional, rateLimitCheck } from '../_shared/edgeGuard.ts';
import { applyReplayAction, assertReplaySpeed, createReplayLedger, rebuildReplayLedger, replayCapabilities, replayTimeline, REPLAY_TIMEFRAMES, validateDataset } from '../_shared/replay/engine.ts';
import { hasSampleReplay, SAMPLE_REPLAY_DATES, sampleReplayPayload } from '../_shared/replay/fixtures.ts';
import type { ReplayAction, ReplayCapabilities, ReplayDataset, ReplaySession } from '../_shared/replay/types.ts';
import { accessibleReplayDates } from '../_shared/replay/access.ts';
import { settingsFromFlags } from '../_shared/options/settings.ts';
import { loadFnoRuntime } from '../_shared/options/runtime.ts';
import { findInstrument, isInstrumentActive, type FnoInstrument } from '../_shared/options/instruments.ts';
import { assertReplaySpecs, buildReplayDataset, historicalDatasetId, parseReplayDatasetId, REPLAY_PAYLOAD_FORMAT, sampleDatasetId, type ReplayUnderlyingPayload } from '../_shared/replay/historical.ts';
import { candidateReplayDates, completedReplayDate, replayIntervalFor } from '../_shared/replay/calendar.ts';
import { fetchUnderlyingDay, ingestUnderlyingDay } from '../_shared/replay/ingest.ts';

const SymbolParam = z.string().regex(/^[A-Z0-9&_-]{1,20}$/);
const DatasetId = z.string().min(1).max(100);
const Action = z.object({ id: z.string().uuid(), index: z.number().int().min(0), type: z.enum(['open', 'close']), contractId: z.string().min(1).max(100), side: z.enum(['buy','sell']).optional(), lots: z.number().int().min(1).max(100).optional(), positionId: z.string().uuid().optional() });
const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('catalog'), symbol: SymbolParam.optional() }),
  z.object({ action: z.literal('dataset'), datasetId: DatasetId }),
  z.object({ action: z.literal('start'), datasetId: DatasetId, contractId: z.string().max(100), cursor: z.number().int().min(0).default(0) }),
  z.object({ action: z.literal('resume'), sessionId: z.string().uuid() }),
  z.object({ action: z.literal('delete'), sessionId: z.string().uuid() }),
  z.object({ action: z.literal('checkpoint'), sessionId: z.string().uuid(), version: z.number().int().min(0), cursor: z.number().int().min(0), speed: z.number(), timeframe: z.number().int(), contractId: z.string().max(100), order: Action.optional(), actions: z.array(Action).max(500).optional() }),
]);
const respond = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
class HttpError extends Error { constructor(message: string, public status: number) { super(message); } }
/** Market-data source could not supply the day: typed unavailable state, not a server error. */
class UnavailableError extends Error {}

interface CatalogDay { id: string; trading_date: string; interval: number | null; stored: boolean; synthetic: boolean; source: string; min_plan: string }
/** What the client needs to rebuild the identical dataset: compact payload + the live spec used. */
type DatasetSource = { payload: ReplayUnderlyingPayload; instrument: FnoInstrument } | { dataset: ReplayDataset };

type Admin = ReturnType<typeof adminClient>;

/** Real days for one underlying (stored ∪ still fetchable), plus a synthetic fallback only when none is stored. */
async function catalogFor(admin: Admin, inst: FnoInstrument, caps: ReplayCapabilities, freeDates: number, nowMs: number): Promise<{ days: CatalogDay[]; samples: CatalogDay[] }> {
  const { data: stored, error } = await admin.from('replay_datasets').select('id,trading_date,interval_seconds,source,min_plan').eq('underlying', inst.symbol).lte('available_after', new Date(nowMs).toISOString()).order('trading_date', { ascending: false }).limit(120);
  if (error) throw new Error('Historical catalog is unavailable.');
  const byDate = new Map<string, { id: string; interval_seconds: number | null; source: string; min_plan: string }>((stored ?? []).map((row: { trading_date: string; id: string; interval_seconds: number | null; source: string; min_plan: string }) => [row.trading_date, row]));
  const dates = [...new Set([...candidateReplayDates(nowMs), ...byDate.keys()])].sort().reverse();
  const entries: CatalogDay[] = dates.map(date => {
    const row = byDate.get(date);
    return row
      ? { id: row.id, trading_date: date, interval: row.interval_seconds, stored: true, synthetic: false, source: row.source, min_plan: row.min_plan ?? 'free' }
      : { id: historicalDatasetId(inst.symbol, date), trading_date: date, interval: replayIntervalFor(date, nowMs), stored: false, synthetic: false, source: 'Yahoo Finance underlying candles', min_plan: 'free' };
  });
  const days = accessibleReplayDates(entries, caps.advanced, freeDates);
  const samples = byDate.size === 0 && hasSampleReplay(inst.symbol)
    ? SAMPLE_REPLAY_DATES.map(date => ({ id: sampleDatasetId(inst.symbol, date), trading_date: date, interval: 60, stored: true, synthetic: true, source: 'Synthetic development sample', min_plan: 'free' }))
    : [];
  return { days, samples };
}

const BUILT_LIMIT = 6;
const built = new Map<string, ReplayDataset>();
const specKey = (inst: FnoInstrument) => JSON.stringify([inst.lotSize, inst.strikeStep, inst.tickSize, inst.expiry, inst.contractMonths ?? null]);

/** Loads (and if needed ingests) a dataset, rebuilding it with the live spec and validating that spec. */
async function resolveDataset(admin: Admin, id: string, userId: string, allowIngest: boolean): Promise<{ dataset: ReplayDataset; source: DatasetSource }> {
  const parsed = parseReplayDatasetId(id);
  if (parsed) {
    const inst = findInstrument(parsed.symbol);
    if (!inst) throw new HttpError('This instrument is no longer available for replay.', 404);
    let payload: ReplayUnderlyingPayload | null = null;
    if (parsed.kind === 'sample') payload = sampleReplayPayload(parsed.symbol, parsed.date);
    else {
      const read = async () => {
        const { data, error } = await admin.from('replay_datasets').select('payload').eq('id', id).lte('available_after', new Date().toISOString()).maybeSingle();
        if (error) throw new Error('Historical data could not be loaded.');
        return (data?.payload ?? null) as ReplayUnderlyingPayload | null;
      };
      payload = await read();
      if (!payload) {
        if (!allowIngest) throw new HttpError('This historical day has not been loaded yet.', 404);
        const limit = await rateLimitCheck({ scope: 'fno-replay-ingest', key: userId, max: 8, windowSeconds: 600 });
        if (!limit.allowed) throw new HttpError('Too many new days loaded. Try a saved day or wait a few minutes.', 429);
        try { await ingestUnderlyingDay(admin, inst, parsed.date); }
        catch (e) { console.warn('fno-replay ingest unavailable', id, e instanceof Error ? e.message : e); throw new UnavailableError(e instanceof Error ? e.message : 'Historical candles are unavailable for this day.'); }
        // Re-read so every caller replays the single stored copy.
        payload = await read();
        if (!payload) throw new Error('Historical day could not be saved.');
      }
      if (payload.format !== REPLAY_PAYLOAD_FORMAT || payload.id !== id || payload.date !== parsed.date) throw new Error('Dataset identity is invalid.');
    }
    const key = `${id}:${specKey(inst)}`;
    let dataset = built.get(key);
    if (!dataset) {
      dataset = buildReplayDataset(payload, inst);
      if (built.size >= BUILT_LIMIT) built.delete(built.keys().next().value ?? '');
      built.set(key, dataset);
    }
    return { dataset, source: { payload, instrument: inst } };
  }
  // Legacy full-contract datasets: provenance + per-underlying live spec checks.
  const { data, error } = await admin.from('replay_datasets').select('*').eq('id', id).maybeSingle();
  if (error) throw new Error('Historical data could not be loaded.');
  if (!data || Date.parse(data.available_after) > Date.now()) throw new HttpError('Historical contract data is unavailable for this date.', 404);
  const dataset = validateDataset(data.payload as ReplayDataset);
  if (dataset.id !== id || dataset.date !== data.trading_date || !data.permission_evidence) throw new Error('Dataset identity or permission evidence is invalid.');
  for (const contract of dataset.contracts) {
    const inst = findInstrument(contract.underlying);
    if (!inst) throw new Error(`Unknown replay underlying ${contract.underlying}.`);
    assertReplaySpecs({ ...dataset, contracts: [contract] }, inst);
  }
  return { dataset, source: { dataset } };
}

/** Default capabilities for anonymous callers: no plan gating, basic speeds. */
const ANON_CAPS: ReplayCapabilities = { maxSpeed: 1, plan: 'starter', advanced: false };
// 10 lakh = 10x the old ₹1 L floor. With margin collateral at 12 % this fits
// ~3 NIFTY lots (~₹2 L each) or many stock/index option lots and still leaves
// headroom; the full-notional legacy mode needs this much to open a single
// index future, so the previous ₹1 L immediately tripped
// "Insufficient virtual funds".
const ANON_INITIAL_CASH = 1_000_000;

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  // fno-replay serves anonymous callers for data-only actions (catalog, dataset)
  // so this function can run on a Supabase that is DIFFERENT from where the user
  // signs in. Per-user actions (start/resume/delete/checkpoint) still require a
  // valid user id from THIS project and otherwise return 401.
  const auth = await authenticateOptional(req, corsHeaders, true);
  if (auth.error) return auth.error;
  const userId = auth.userId;
  const rateKey = userId ?? anonRateKey(req);
  try {
    const limit = await rateLimitCheck({ scope: 'fno-replay', key: rateKey, max: 120, windowSeconds: 60 });
    if (!limit.allowed) return respond({ error: 'Too many replay actions. Wait a moment.' }, 429);
    const parsed = Body.safeParse(await req.json());
    if (!parsed.success) return respond({ error: 'Invalid replay action.', details: parsed.error.flatten().fieldErrors }, 400);
    const body = parsed.data;
    const admin = adminClient();

    // Anonymous path: historical catalog + dataset, driven entirely from the
    // trading-day calendar + the upstream charting_service. No DB tables required, so
    // this works on a fresh Supabase (storeless). Session persistence still
    // needs a verified user from THIS project; checkpoint/resume/delete 401.
    if (!userId) {
      try { await loadFnoRuntime(admin); } catch { /* defaults are fine when the DB has no fno tables */ }
      if (body.action === 'catalog') {
        const symbol = body.symbol ?? 'NIFTY';
        const inst = findInstrument(symbol);
        if (!inst) return respond({ error: 'This instrument is not available for replay.' }, 400);
        const nowMs = Date.now();
        // Candidate days = every past trading day within the provider's retention window.
        const days: CatalogDay[] = candidateReplayDates(nowMs).map(date => ({
          id: historicalDatasetId(inst.symbol, date),
          trading_date: date,
          interval: replayIntervalFor(date, nowMs),
          stored: false,
          synthetic: false,
          source: 'the upstream charting_service',
          min_plan: 'free',
        }));
        const samples = hasSampleReplay(inst.symbol)
          ? SAMPLE_REPLAY_DATES.map(date => ({
              id: sampleDatasetId(inst.symbol, date),
              trading_date: date,
              interval: 60,
              stored: true,
              synthetic: true,
              source: 'Synthetic development sample',
              min_plan: 'free',
            }))
          : [];
        return respond({ capabilities: ANON_CAPS, initialCash: ANON_INITIAL_CASH, symbol, days, samples, sessions: [] });
      }
      if (body.action === 'dataset') {
        const parsed = parseReplayDatasetId(body.datasetId);
        if (!parsed) return respond({ error: 'Invalid dataset id.' }, 400);
        const inst = findInstrument(parsed.symbol);
        if (!inst) return respond({ error: 'Unknown underlying.' }, 400);
        try {
          const payload = parsed.kind === 'sample'
            ? sampleReplayPayload(parsed.symbol, parsed.date)
            : await fetchUnderlyingDay(inst, parsed.date);
          if (!payload) return respond({ status: 'unavailable', message: 'Historical candles unavailable for this day.', retryAfterSeconds: 60 });
          return respond({ payload, instrument: inst, capabilities: ANON_CAPS });
        } catch (e) {
          return respond({ status: 'unavailable', message: e instanceof Error ? e.message : 'Historical candles unavailable.', retryAfterSeconds: 60 });
        }
      }
      return respond({ error: 'Sign in to save or resume replay sessions.' }, 401);
    }

    if (body.action === 'delete') {
      const { error } = await admin.from('replay_sessions').delete().eq('id', body.sessionId).eq('user_id', userId);
      if (error) throw new Error('Saved session could not be deleted.');
      return respond({ deleted: body.sessionId });
    }

    const { data: profile, error: profileError } = await admin.from('profiles').select('onboarding_completed').eq('id', userId).maybeSingle();
    if (profileError || !profile?.onboarding_completed) return respond({ error: 'Complete account setup before replay trading.' }, 403);
    const { error: syncError } = await admin.rpc('sync_expired_google_play_entitlement', { _user_id: userId });
    if (syncError) return respond({ error: 'Could not verify plan access. Please retry.' }, 503);
    const { data: subscription, error: subscriptionError } = await admin.from('user_subscriptions').select('plan,billing_cycle_end').eq('user_id', userId).maybeSingle();
    if (subscriptionError) return respond({ error: 'Could not verify plan access. Please retry.' }, 503);
    const caps = replayCapabilities(subscription?.plan ?? null, subscription?.billing_cycle_end ?? null, Date.now());
    // Live contract specs and holiday calendar (fno_instrument_specs / trading_holidays).
    await loadFnoRuntime(admin);

    let freeDates = 2;
    if (body.action === 'catalog' || body.action === 'dataset' || body.action === 'start') {
      const { data: dateFlags, error: flagError } = await admin.from('feature_flags').select('key,enabled,value').eq('key', 'fno_free_replay_dates');
      if (flagError) throw new Error('Replay date access unavailable. Please retry.');
      freeDates = settingsFromFlags(dateFlags).freeReplayDates;
    }

    if (body.action === 'catalog') {
      const symbol = body.symbol ?? 'NIFTY';
      const inst = findInstrument(symbol);
      if (!inst || !isInstrumentActive(symbol)) return respond({ error: 'This instrument is not available for replay.' }, 400);
      const { days, samples } = await catalogFor(admin, inst, caps, freeDates, Date.now());
      const { data: rows, error: sessionsError } = await admin.from('replay_sessions').select('id,dataset_id,contract_id,cursor,updated_at').eq('user_id', userId).order('updated_at', { ascending: false }).limit(30);
      if (sessionsError) throw new Error('Saved replay sessions could not be loaded.');
      const sessionRows = [...new Map((rows ?? []).map((row: ReplaySession) => [row.id, row])).values()] as Pick<ReplaySession, 'id' | 'dataset_id' | 'contract_id' | 'cursor' | 'updated_at'>[];
      const histIds = [...new Set(sessionRows.map(row => row.dataset_id).filter(id => parseReplayDatasetId(id)?.kind === 'historical'))];
      const { data: metaRows } = histIds.length ? await admin.from('replay_datasets').select('id,bar_count').in('id', histIds) : { data: [] };
      const barCounts = new Map<string, number>((metaRows ?? []).map((row: { id: string; bar_count: number | null }) => [row.id, Number(row.bar_count) || 0]));
      const sessions = sessionRows.map(row => {
        const meta = parseReplayDatasetId(row.dataset_id);
        const total = meta?.kind === 'sample' ? 375 : barCounts.get(row.dataset_id) ?? 0;
        return { ...row, date: meta?.date ?? null, underlying: meta?.symbol ?? null, synthetic: meta?.kind === 'sample', total, retired: !meta || (meta.kind === 'historical' && !barCounts.has(row.dataset_id)), progress: total > 1 ? Math.min(100, Math.round(row.cursor / (total - 1) * 100)) : null };
      });
      const { data: balance, error: balanceError } = await admin.from('portfolio_balance').select('initial_balance').eq('user_id', userId).eq('market', 'stock').maybeSingle();
      if (balanceError || !(Number(balance?.initial_balance) > 0)) throw new HttpError('Practice starting cash is unavailable.', 409);
      return respond({ capabilities: caps, initialCash: Number(balance.initial_balance), symbol, days, samples, sessions });
    }

    const assertAccessible = async (datasetId: string) => {
      const meta = parseReplayDatasetId(datasetId);
      if (!meta) return; // Legacy datasets keep their own min_plan rule below.
      const inst = findInstrument(meta.symbol);
      if (!inst) throw new HttpError('This instrument is not available for replay.', 400);
      const { days, samples } = await catalogFor(admin, inst, caps, freeDates, Date.now());
      if ([...days, ...samples].some(day => day.id === datasetId)) return;
      if (meta.kind === 'historical' && caps.advanced && completedReplayDate(meta.date, Date.now())) {
        const { data: archived, error: archiveError } = await admin.from('replay_datasets').select('id').eq('id', datasetId).lte('available_after', new Date().toISOString()).maybeSingle();
        if (archiveError) throw new Error('Historical archive could not be checked.');
        if (!archived && replayIntervalFor(meta.date, Date.now()) === null) throw new UnavailableError(`Intraday history for ${meta.date} is outside the current source's retention. A verified archival dataset is required.`);
        return;
      }
      throw new HttpError('This date is outside your plan’s available replay dates.', 403);
    };

    if (body.action === 'dataset') {
      await assertAccessible(body.datasetId);
      const { source } = await resolveDataset(admin, body.datasetId, userId, true);
      return respond({ ...source, capabilities: caps });
    }
    if (body.action === 'start') {
      await assertAccessible(body.datasetId);
      const { dataset, source } = await resolveDataset(admin, body.datasetId, userId, true);
      if (!dataset.contracts.some(contract => contract.id === body.contractId) || body.cursor >= replayTimeline(dataset).length) return respond({ error: 'Invalid contract or start timestamp.' }, 400);
      // One saved session per (user, day): reopening a day resumes it instead of creating a duplicate.
      const { data: existing, error: existingError } = await admin.from('replay_sessions').select('*').eq('user_id', userId).eq('dataset_id', dataset.id).order('updated_at', { ascending: false }).limit(1).maybeSingle();
      if (existingError) throw new Error('Saved replay sessions could not be loaded.');
      if (existing) return respond({ session: existing, resumed: true, capabilities: caps, ...source });
      const { data: balance, error } = await admin.from('portfolio_balance').select('initial_balance').eq('user_id', userId).eq('market', 'stock').maybeSingle();
      if (error || !(Number(balance?.initial_balance) > 0)) return respond({ error: 'Your practice account must be set up first.' }, 409);
      const cash = Number(balance.initial_balance);
      const { data: session, error: insertError } = await admin.from('replay_sessions').insert({ user_id: userId, dataset_id: dataset.id, contract_id: body.contractId, cursor: body.cursor, initial_cash: cash, state: createReplayLedger(cash) }).select('*').single();
      if (insertError) throw new Error('Replay session could not be created.');
      return respond({ session, resumed: false, capabilities: caps, ...source });
    }
    const { data: row, error } = await admin.from('replay_sessions').select('*').eq('id', body.sessionId).eq('user_id', userId).maybeSingle();
    if (error || !row) return respond({ error: 'Replay session not found.' }, 404);
    const session = row as ReplaySession;
    const { dataset, source } = await resolveDataset(admin, session.dataset_id, userId, false);
    if (body.action === 'resume') return respond({ session: { ...session, speed: Math.min(Number(session.speed), caps.maxSpeed) }, capabilities: caps, ...source });
    // Expected CAS contention is a recoverable application state, not a runtime failure.
    if (session.version !== body.version) return respond({ status: 'conflict', code: 'session_conflict', session, capabilities: caps });
    assertReplaySpeed(body.speed, caps);
    if (body.cursor >= replayTimeline(dataset).length || !REPLAY_TIMEFRAMES.includes(body.timeframe) || body.timeframe < dataset.intervalSeconds || body.timeframe % dataset.intervalSeconds !== 0 || !dataset.contracts.some(contract => contract.id === body.contractId)) return respond({ error: 'Invalid replay cursor, timeframe or contract.' }, 400);
    const actions = body.actions ?? session.state.actions ?? [];
    if (body.actions) {
      if (new Set(actions.map(a => a.id)).size !== actions.length || actions.some(a => a.index >= replayTimeline(dataset).length)) return respond({ error: 'Invalid replay action history.' }, 400);
      // Recompute every supplied action from immutable historical candles and server-owned initial cash.
      rebuildReplayLedger(Number(session.initial_cash), actions, dataset, replayTimeline(dataset).length - 1);
    }
    // Viewing the future never executes orders. Rewinding abandons future trades.
    let state = rebuildReplayLedger(Number(session.initial_cash), actions, dataset, body.cursor);
    if (body.order) {
      if (body.order.index !== body.cursor || body.order.contractId !== body.contractId) return respond({ error: 'Order does not match the replay clock or contract.' }, 400);
      state = applyReplayAction(state, body.order as ReplayAction, dataset);
    }
    if (body.actions) state = { ...state, actions: body.actions as ReplayAction[] };
    const { data: committed, error: commitError } = await admin.rpc('replay_commit_checkpoint', { _session_id: session.id, _user_id: userId, _expected_version: body.version, _cursor: body.cursor, _speed: body.speed, _timeframe: body.timeframe, _contract_id: body.contractId, _state: state });
    if (commitError) throw new Error('Replay action could not be saved.');
    if (committed?.error) {
      const { data: latest, error: latestError } = await admin.from('replay_sessions').select('*').eq('id', session.id).eq('user_id', userId).maybeSingle();
      if (latestError) throw new Error('Replay session could not be refreshed.');
      if (!latest) return respond({ error: 'Replay session not found.' }, 404);
      return respond({ status: 'conflict', code: 'session_conflict', session: latest, capabilities: caps });
    }
    return respond({ session: committed, capabilities: caps });
  } catch (error) {
    if (error instanceof UnavailableError) return respond({ status: 'unavailable', message: error.message, retryAfterSeconds: 60 });
    if (error instanceof HttpError) return respond({ error: error.message }, error.status);
    return respond({ error: error instanceof Error ? error.message : 'Replay unavailable. Please retry.' }, 400);
  }
});
