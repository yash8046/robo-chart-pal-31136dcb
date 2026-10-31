import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { z } from 'npm:zod@3.23.8';
import { adminClient, authenticateRequest, rateLimitCheck } from '../_shared/edgeGuard.ts';
import { applyReplayAction, assertReplaySpeed, createReplayLedger, rebuildReplayLedger, replayCapabilities, replayTimeline, REPLAY_TIMEFRAMES, validateDataset } from '../_shared/replay/engine.ts';
import { SAMPLE_REPLAY_DATES, SAMPLE_DATASET_ID, sampleReplayDataset } from '../_shared/replay/fixtures.ts';
import type { ReplayAction, ReplayCapabilities, ReplayDataset, ReplaySession } from '../_shared/replay/types.ts';
import { accessibleReplayDates } from '../_shared/replay/access.ts';
import { settingsFromFlags } from '../_shared/options/settings.ts';

const Action = z.object({ id: z.string().uuid(), index: z.number().int().min(0), type: z.enum(['open', 'close']), contractId: z.string().min(1).max(100), side: z.enum(['buy','sell']).optional(), lots: z.number().int().min(1).max(100).optional(), positionId: z.string().uuid().optional() });
const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('catalog') }),
  z.object({ action: z.literal('dataset'), datasetId: z.string().max(100) }),
  z.object({ action: z.literal('start'), datasetId: z.string().max(100), contractId: z.string().max(100), cursor: z.number().int().min(0).default(0) }),
  z.object({ action: z.literal('resume'), sessionId: z.string().uuid() }),
  z.object({ action: z.literal('checkpoint'), sessionId: z.string().uuid(), version: z.number().int().min(0), cursor: z.number().int().min(0), speed: z.number(), timeframe: z.number().int(), contractId: z.string().max(100), order: Action.optional() }),
]);
const respond = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

async function getDataset(id: string, caps: ReplayCapabilities): Promise<ReplayDataset> {
  const sampleDate = SAMPLE_REPLAY_DATES.find(date => SAMPLE_DATASET_ID(date) === id);
  if (sampleDate) return sampleReplayDataset(sampleDate);
  const { data, error } = await adminClient().from('replay_datasets').select('*').eq('id', id).maybeSingle();
  if (error) throw new Error('Historical data could not be loaded.');
  if (!data || Date.parse(data.available_after) > Date.now()) throw new Error('Historical contract data is unavailable for this date.');
  if (data.min_plan === 'pro' && !caps.advanced) throw new Error('This historical dataset requires Pro or Elite.');
  const dataset = validateDataset(data.payload as ReplayDataset);
  if (dataset.id !== id || dataset.date !== data.trading_date || !data.permission_evidence) throw new Error('Dataset identity or permission evidence is invalid.');
  return dataset;
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  const auth = await authenticateRequest(req, corsHeaders);
  if (auth.error || !auth.userId) return auth.error ?? respond({ error: 'Sign in required.' }, 401);
  const userId = auth.userId;
  try {
    const limit = await rateLimitCheck({ scope: 'fno-replay', key: userId, max: 120, windowSeconds: 60 });
    if (!limit.allowed) return respond({ error: 'Too many replay actions. Wait a moment.' }, 429);
    const parsed = Body.safeParse(await req.json());
    if (!parsed.success) return respond({ error: 'Invalid replay action.', details: parsed.error.flatten().fieldErrors }, 400);
    const body = parsed.data;
    const admin = adminClient();
    const { data: profile, error: profileError } = await admin.from('profiles').select('onboarding_completed').eq('id', userId).maybeSingle();
    if (profileError || !profile?.onboarding_completed) return respond({ error: 'Complete account setup before replay trading.' }, 403);
    const { error: syncError } = await admin.rpc('sync_expired_google_play_entitlement', { _user_id: userId });
    if (syncError) return respond({ error: 'Could not verify plan access. Please retry.' }, 503);
    const { data: subscription, error: subscriptionError } = await admin.from('user_subscriptions').select('plan,billing_cycle_end').eq('user_id', userId).maybeSingle();
    if (subscriptionError) return respond({ error: 'Could not verify plan access. Please retry.' }, 503);
    const caps = replayCapabilities(subscription?.plan ?? null, subscription?.billing_cycle_end ?? null, Date.now());
    let catalog: { id: string; trading_date: string; source: string; synthetic: boolean; min_plan?: string }[] = [];
    if (body.action === 'catalog' || body.action === 'dataset' || body.action === 'start') {
    const { data: dateFlags, error: flagError } = await admin.from('feature_flags').select('key,enabled,value').eq('key', 'fno_free_replay_dates');
    if (flagError) throw new Error('Replay date access unavailable. Please retry.');
    const freeDates = settingsFromFlags(dateFlags).freeReplayDates;
    const { data: availableDatasets, error: catalogError } = await admin.from('replay_datasets').select('id,trading_date,source,min_plan').lte('available_after', new Date().toISOString()).order('trading_date', { ascending: false }).limit(100);
    if (catalogError) throw new Error('Historical catalog is unavailable.');
    catalog = accessibleReplayDates([...SAMPLE_REPLAY_DATES.map(date => ({ id: SAMPLE_DATASET_ID(date), trading_date: date, source: 'Synthetic sample', synthetic: true, min_plan: 'free' })), ...(availableDatasets ?? []).map(item => ({ ...item, synthetic: false }))], caps.advanced, freeDates);
    }
    if (body.action === 'catalog') {
      const { data: sessions, error: sessionsError } = await admin.from('replay_sessions').select('id,dataset_id,contract_id,cursor,updated_at').eq('user_id', userId).order('updated_at', { ascending: false }).limit(8);
      if (sessionsError) throw new Error('Saved replay sessions could not be loaded.');
      return respond({ capabilities: caps, datasets: catalog, sessions });
    }
    if ((body.action === 'dataset' || body.action === 'start') && !catalog.some(d => d.id === body.datasetId)) return respond({ error: 'This date is outside your plan’s available replay dates.' }, 403);
    if (body.action === 'dataset') return respond({ dataset: await getDataset(body.datasetId, caps), capabilities: caps });
    if (body.action === 'start') {
      const dataset = await getDataset(body.datasetId, caps);
      if (!dataset.contracts.some(contract => contract.id === body.contractId) || body.cursor >= replayTimeline(dataset).length) return respond({ error: 'Invalid contract or start timestamp.' }, 400);
      const { data: balance, error } = await admin.from('portfolio_balance').select('initial_balance').eq('user_id', userId).eq('market', 'stock').maybeSingle();
      if (error || !(Number(balance?.initial_balance) > 0)) return respond({ error: 'Your practice account must be set up first.' }, 409);
      const cash = Number(balance.initial_balance);
      const { data: session, error: insertError } = await admin.from('replay_sessions').insert({ user_id: userId, dataset_id: dataset.id, contract_id: body.contractId, cursor: body.cursor, initial_cash: cash, state: createReplayLedger(cash) }).select('*').single();
      if (insertError) throw new Error('Replay session could not be created.');
      return respond({ session, capabilities: caps });
    }
    const { data: row, error } = await admin.from('replay_sessions').select('*').eq('id', body.sessionId).eq('user_id', userId).maybeSingle();
    if (error || !row) return respond({ error: 'Replay session not found.' }, 404);
    const session = row as ReplaySession;
    const dataset = await getDataset(session.dataset_id, caps);
    if (body.action === 'resume') return respond({ session: { ...session, speed: Math.min(Number(session.speed), caps.maxSpeed) }, dataset, capabilities: caps });
    if (session.version !== body.version) return respond({ error: 'Session changed in another window. Resume it again.', code: 'session_conflict' }, 409);
    assertReplaySpeed(body.speed, caps);
    if (body.cursor >= replayTimeline(dataset).length || !REPLAY_TIMEFRAMES.includes(body.timeframe) || body.timeframe < dataset.intervalSeconds || body.timeframe % dataset.intervalSeconds !== 0 || !dataset.contracts.some(contract => contract.id === body.contractId)) return respond({ error: 'Invalid replay cursor, timeframe or contract.' }, 400);
    const actions = session.state.actions ?? [];
    // Viewing the future never executes orders. Rewinding abandons future trades.
    let state = rebuildReplayLedger(Number(session.initial_cash), actions, dataset, body.cursor);
    if (body.order) {
      if (body.order.index !== body.cursor || body.order.contractId !== body.contractId) return respond({ error: 'Order does not match the replay clock or contract.' }, 400);
      state = applyReplayAction(state, body.order as ReplayAction, dataset);
    }
    const { data: committed, error: commitError } = await admin.rpc('replay_commit_checkpoint', { _session_id: session.id, _user_id: userId, _expected_version: body.version, _cursor: body.cursor, _speed: body.speed, _timeframe: body.timeframe, _contract_id: body.contractId, _state: state });
    if (commitError) throw new Error('Replay action could not be saved.');
    if (committed?.error) return respond({ error: 'Session changed in another window. Resume it again.', code: 'session_conflict' }, 409);
    return respond({ session: committed, capabilities: caps });
  } catch (error) {
    return respond({ error: error instanceof Error ? error.message : 'Replay unavailable. Please retry.' }, 400);
  }
});