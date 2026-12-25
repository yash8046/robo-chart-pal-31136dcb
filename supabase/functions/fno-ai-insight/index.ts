// F&O AI Insight: observational read-outs of the option chain and of a strategy's risk
// profile, plus a "describe a view" starting-point leg generator. All numbers are computed
// here from the server quote; output is filtered to BULLISH/BEARISH/NEUTRAL bias +
// observations, never directives. Credit-gated like nl-to-strategy.
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { z } from 'npm:zod@3.23.8';
import { adminClient, authenticateRequest, checkDailyTokenQuota, enforceLimits, fetchWithTimeout, newRequestId, TimeoutError } from '../_shared/edgeGuard.ts';
import { logAiUsage } from '../_shared/aiUsageLogger.ts';
import { aiIdempotencyKey, consumeAfterSuccess, precheckBalance } from '../_shared/aiCredits.ts';
import { getAiGatewayBase, getApiSetting } from '../_shared/apiSettings.ts';
import { withWritingQuality } from '../_shared/ai/writingQuality.ts';
import { aiPaused } from "../_shared/featureFlags.ts";
import { fetchChart } from '../_shared/market/yahoo.ts';
import { findInstrument, instrumentForExpiry, isMonthlyExpiry, validateFnoExpiry } from '../_shared/options/instruments.ts';
import { validateLegs } from '../_shared/options/ledger.ts';
import { indiaVix, loadQuote, marketOf } from '../_shared/options/quote.ts';
import { withExchangePrices } from '../_shared/options/exchangeQuote.ts';
import { loadFnoRuntime } from '../_shared/options/runtime.ts';
import { chainFacts, sanitizeGeneratedLegs, sanitizeInsight, strategyFacts, vixContext } from '../_shared/options/aiFacts.ts';

const FN = 'fno-ai-insight';
const DEFAULT_MODEL = 'google/gemini-3.1-flash-lite';
/** Same per-call cost as the Strategy Builder's AI generate (nl-to-strategy). */
const COST = 2;

const Leg = z.object({ kind: z.enum(['option', 'future']), optionType: z.enum(['CE', 'PE']).optional(), strike: z.number().positive().max(1_000_000).optional(), side: z.enum(['buy', 'sell']), lots: z.number().int().min(1).max(50) });
const Base = { symbol: z.string().min(1).max(20), expiry: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) };
const Body = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('chain'), ...Base }),
  z.object({ mode: z.literal('strategy'), ...Base, legs: z.array(Leg).min(1).max(4) }),
  z.object({ mode: z.literal('generate'), ...Base, view: z.string().trim().min(8).max(400) }),
]);
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

const VOICE = `You are Algo Insight's F&O observation engine. You describe structure; you never advise.
Hard rules:
- Output a single JSON object, no markdown fences.
- Use ONLY the numbers in FACTS. Never invent prices, strikes, levels, OI or probabilities.
- Never tell the reader to buy, sell, enter, exit, go long/short, or hold. No price targets, stop levels, strike picks or profit claims.
- Refer to legs as "purchased" or "written" legs. Bias words allowed: BULLISH, BEARISH, NEUTRAL (observational tilt of the structure, not a forecast).
- If a fact is marked not available, say it is not available rather than estimating it.
- Each observation is one plain sentence under 30 words.`;

const CHAIN_TASK = `Return {"bias":"BULLISH|BEARISH|NEUTRAL","headline":string,"observations":[3-5 strings]} describing what the chain structure implies: implied move vs spot, IV level vs the 20-day India VIX average/percentile, time to expiry and time-value, and the model smile shape. Bias reflects the observed tilt only (use NEUTRAL when facts are balanced). Never write about any fact being missing, unavailable, not connected or not observable — skip those topics entirely and only describe facts you do have values for.`;
const STRATEGY_TASK = `Return {"bias":"BULLISH|BEARISH|NEUTRAL","headline":string,"observations":[3-5 strings]} describing the position's risk and behaviour: payoff shape, defined vs unlimited risk, breakevens relative to spot, net premium, sensitivity to time (theta), volatility (vega) and direction (delta), and the market view this structure expresses. Bias = the directional tilt the structure expresses.`;
const GENERATE_TASK = `The user describes a market view. Return {"name":string,"description":string,"legs":[1-4 of {"type":"CE"|"PE"|"FUT","side":"buy"|"sell","strikeOffset":integer steps from ATM (negative = lower),"lots":1-3}]} giving one common textbook structure that matches the described view, for the user's own review. The description explains the structure neutrally in one sentence (no advice, no targets).`;

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  const startedAt = Date.now();
  const requestId = newRequestId();
  const auth = await authenticateRequest(req, corsHeaders);
  if (!auth.userId || auth.error) return auth.error ?? json({ error: 'Sign in required.' }, 401);
  const userId = auth.userId;
  const MODEL = (await getApiSetting('MODEL_FNO_AI_INSIGHT')) || DEFAULT_MODEL;

  const paused = await aiPaused(corsHeaders);
  if (paused) return paused;
  const blocked = await enforceLimits([
    { scope: `user:${FN}`, key: userId, max: 10, windowSeconds: 60 },
    { scope: `user:${FN}:burst`, key: userId, max: 3, windowSeconds: 10 },
  ]);
  if (blocked) return json({ error: 'Rate limited. Try again in a moment.' }, 429);

  try {
    const parsed = Body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return json({ error: 'Invalid request.', details: parsed.error.flatten().fieldErrors }, 400);
    const body = parsed.data;
    const admin = adminClient();
    const settings = await loadFnoRuntime(admin);
    if (!settings.enabled || !settings.aiEnabled) return json({ error: 'F&O AI Insight is turned off right now.', code: 'fno_ai_disabled' }, 403);

    const baseInst = findInstrument(body.symbol);
    let inst;
    try { inst = baseInst ? instrumentForExpiry(baseInst, body.expiry) : undefined; }
    catch { return json({ error: 'Stock contract metadata needs review for this expiry.' }, 400); }
    if (!inst) return json({ error: 'Unsupported instrument.' }, 400);
    let quote;
    try {
      quote = await loadQuote(inst);
      if (body.mode === 'strategy') quote = await withExchangePrices(quote, inst, body.legs.map(l => ({ kind: l.kind, expiry: body.expiry })));
    } catch { return json({ status: 'unavailable', message: 'Underlying price is unavailable right now.' }); }
    const expiryError = validateFnoExpiry(inst, body.expiry, quote.expiries, quote.futuresExpiries);
    if (expiryError) return json({ error: expiryError }, 400);
    const market = marketOf(quote);

    let facts: unknown;
    let task: string;
    if (body.mode === 'chain') {
      let closes: number[] = [];
      try { const c = await fetchChart({ symbol: '^INDIAVIX', interval: '1d', range: '3mo', timeoutMs: 6000 }); closes = c.quote.close.filter((x): x is number => typeof x === 'number'); } catch { /* VIX context marked unavailable */ }
      facts = chainFacts(inst, body.expiry, market, vixContext(closes, await indiaVix()));
      task = CHAIN_TASK;
    } else if (body.mode === 'strategy') {
      try { validateLegs(body.legs, inst); } catch (e) { return json({ error: (e as Error).message }, 400); }
      if (body.legs.some(l => l.kind === 'future') && !quote.futuresExpiries.includes(body.expiry)) return json({ error: 'Futures legs need a monthly expiry.' }, 400);
      facts = strategyFacts(inst, body.expiry, body.legs, market, settings.marginPct);
      task = STRATEGY_TASK;
    } else {
      facts = { instrument: inst.symbol, spot: market.spot, strikeStep: inst.strikeStep, expiry: body.expiry, monthlyExpiry: isMonthlyExpiry(inst, body.expiry), view: body.view };
      task = GENERATE_TASK;
    }

    const pre = await precheckBalance(userId, COST);
    if (!pre.ok) return json({ error: 'INSUFFICIENT_CREDITS', credits: pre.total }, 402);
    const quota = await checkDailyTokenQuota(userId, 1200);
    if (!quota.allowed) return json({ error: 'DAILY_AI_LIMIT_REACHED' }, 429);
    const key = await getApiSetting('LOVABLE_API_KEY');
    const AI_GATEWAY_BASE = await getAiGatewayBase();
    if (!key) return json({ error: 'AI service not configured' }, 503);

    let response: Response;
    try {
      response = await fetchWithTimeout(`${AI_GATEWAY_BASE}/chat/completions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: MODEL,
          messages: [
            { role: 'system', content: withWritingQuality(`${VOICE}\n\n${task}`, 'market') },
            { role: 'user', content: `FACTS:\n${JSON.stringify(facts)}` },
          ],
          response_format: { type: 'json_object' },
          reasoning: { effort: 'minimal' },
        }),
        timeoutMs: 22000,
      });
    } catch (e) {
      logAiUsage({ user_id: userId, function_name: FN, model: MODEL, status: 'error', latency_ms: Date.now() - startedAt, error: e instanceof TimeoutError ? 'timeout' : String(e), request_id: requestId });
      return json({ error: e instanceof TimeoutError ? 'AI request timed out' : 'AI service unavailable' }, 504);
    }
    if (!response.ok) {
      logAiUsage({ user_id: userId, function_name: FN, model: MODEL, status: response.status === 429 ? 'rate_limited' : 'error', latency_ms: Date.now() - startedAt, error: `gateway ${response.status}`, request_id: requestId, upstream_status: response.status });
      if (response.status === 429) return json({ error: 'AI provider rate limited. Try again.' }, 429);
      if (response.status === 402) return json({ error: 'AI_CREDITS_EXHAUSTED', message: 'AI provider credits exhausted.' });
      return json({ error: 'AI service temporarily unavailable' }, 502);
    }
    const data = await response.json();
    const raw = data?.choices?.[0]?.message?.content;
    let obj: unknown = null;
    if (typeof raw === 'string') { try { obj = JSON.parse(raw); } catch { const m = raw.match(/\{[\s\S]*\}/); if (m) { try { obj = JSON.parse(m[0]); } catch { /* ignore */ } } } }

    const result = body.mode === 'generate' ? sanitizeGeneratedLegs(obj, inst, market.spot) : sanitizeInsight(obj, facts);
    if (!result) {
      logAiUsage({ user_id: userId, function_name: FN, model: MODEL, status: 'error', latency_ms: Date.now() - startedAt, error: 'unusable_output', request_id: requestId });
      return json({ error: 'AI returned no usable observations. No credits were used.' }, 502);
    }
    if (body.mode === 'generate') {
      const gen = result as ReturnType<typeof sanitizeGeneratedLegs> & object;
      if (gen.legs.some(l => l.kind === 'future') && !quote.futuresExpiries.includes(body.expiry)) gen.legs = gen.legs.filter(l => l.kind !== 'future');
      if (!gen.legs.length) return json({ error: 'AI returned no usable legs. No credits were used.' }, 502);
    }

    const usage = data?.usage || {};
    const consume = await consumeAfterSuccess(userId, COST, `ai:${FN}`, aiIdempotencyKey(FN, userId, requestId), { mode: body.mode, symbol: inst.symbol, model: MODEL, request_id: requestId });
    logAiUsage({ user_id: userId, function_name: FN, model: MODEL, status: 'success', latency_ms: Date.now() - startedAt, prompt_tokens: usage.prompt_tokens, completion_tokens: usage.completion_tokens, total_tokens: usage.total_tokens, credits_cost: consume.ok ? COST : 0, replayed: consume.replayed ?? false, request_id: requestId, upstream_status: response.status, metadata: { mode: body.mode, symbol: inst.symbol } });
    return json({ mode: body.mode, result, facts, credits_remaining: consume.total, credits_consumed: consume.ok ? COST : 0, request_id: requestId, disclaimer: 'AI Insight — observations only, not investment advice. Model prices, not exchange quotes.' });
  } catch (e) {
    console.error(`${FN} error`, e);
    logAiUsage({ user_id: userId, function_name: FN, model: MODEL, status: 'error', latency_ms: Date.now() - startedAt, error: e instanceof Error ? e.message : 'unknown', request_id: requestId });
    return json({ error: 'Internal error' }, 500);
  }
});
