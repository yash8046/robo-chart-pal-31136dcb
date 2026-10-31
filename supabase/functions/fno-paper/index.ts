// F&O practice trading (virtual money). Every fill is priced here from the live
// underlying + model IV with the shared Black-Scholes library; the app never sends prices.
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { z } from 'npm:zod@3.23.8';
import { adminClient, authenticateRequest, rateLimitCheck } from '../_shared/edgeGuard.ts';
import { fetchChart, fetchLivePrice } from '../_shared/market/yahoo.ts';
import { expiryMs, findInstrument, isFnoMarketOpen, isMonthlyExpiry, istDate, listExpiries, type FnoInstrument } from '../_shared/options/instruments.ts';
import type { MarketInputs } from '../_shared/options/chain.ts';
import { closeFnoPosition, createFnoAccount, openFnoPosition, priceLeg, settlementPrices, validateLegs, type FnoAccount, type FnoLeg } from '../_shared/options/ledger.ts';

const Symbol = z.string().min(1).max(20);
const Leg = z.object({ kind: z.enum(['option', 'future']), optionType: z.enum(['CE', 'PE']).optional(), strike: z.number().positive().max(1_000_000).optional(), side: z.enum(['buy', 'sell']), lots: z.number().int().min(1).max(50) });
const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('quote'), symbol: Symbol }),
  z.object({ action: z.literal('account') }),
  z.object({ action: z.literal('open'), version: z.number().int().min(0), symbol: Symbol, expiry: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), strategyName: z.string().max(40).optional(), legs: z.array(Leg).min(1).max(4) }),
  z.object({ action: z.literal('close'), version: z.number().int().min(0), positionId: z.string().uuid() }),
  z.object({ action: z.literal('reset'), version: z.number().int().min(0) }),
]);
const respond = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

interface Quote { symbol: string; spot: number; prevClose: number | null; iv: number; ivSource: 'india_vix' | 'fallback'; asOf: number; marketOpen: boolean; expiries: string[]; futuresExpiries: string[]; lotSize: number; strikeStep: number }

const QUOTE_TTL_MS = 10_000;
const quoteCache = new Map<string, { at: number; quote: Quote }>();
const quoteInflight = new Map<string, Promise<Quote>>();
let vixCache: { at: number; value: number | null } | null = null;

async function indiaVix(): Promise<number | null> {
  if (vixCache && Date.now() - vixCache.at < 60_000) return vixCache.value;
  try {
    const v = (await fetchLivePrice('^INDIAVIX')).regularMarketPrice;
    vixCache = { at: Date.now(), value: v && v > 0 && v < 150 ? v : null };
  } catch { vixCache = { at: Date.now(), value: null }; }
  return vixCache.value;
}

async function loadQuote(inst: FnoInstrument): Promise<Quote> {
  const hit = quoteCache.get(inst.symbol);
  if (hit && Date.now() - hit.at < QUOTE_TTL_MS) return hit.quote;
  const pending = quoteInflight.get(inst.symbol);
  if (pending) return pending;
  const job = (async () => {
    const [live, vix] = await Promise.all([fetchLivePrice(inst.underlyingYahoo), indiaVix()]);
    if (!(live.regularMarketPrice && live.regularMarketPrice > 0)) throw new Error('no_spot');
    const now = Date.now();
    const quote: Quote = {
      symbol: inst.symbol, spot: live.regularMarketPrice, prevClose: live.previousClose,
      iv: vix ? (vix / 100) * inst.ivFactor : inst.fallbackIv, ivSource: vix ? 'india_vix' : 'fallback',
      asOf: now, marketOpen: isFnoMarketOpen(now),
      expiries: listExpiries(inst, now), futuresExpiries: listExpiries({ ...inst, expiry: { ...inst.expiry, weekly: false } }, now),
      lotSize: inst.lotSize, strikeStep: inst.strikeStep,
    };
    quoteCache.set(inst.symbol, { at: now, quote });
    return quote;
  })().finally(() => quoteInflight.delete(inst.symbol));
  quoteInflight.set(inst.symbol, job);
  return job;
}

const marketOf = (q: Quote, nowMs = Date.now()): MarketInputs => ({ spot: q.spot, prevClose: q.prevClose, iv: q.iv, nowMs });

/** Settles positions whose expiry close has passed, at the official daily close of the expiry date. */
async function settleExpired(account: FnoAccount): Promise<{ account: FnoAccount; changed: boolean }> {
  const now = Date.now();
  const due = account.positions.filter(p => expiryMs(p.expiry) <= now);
  if (!due.length) return { account, changed: false };
  const closes = new Map<string, Map<string, number>>();
  let next = account, changed = false;
  for (const position of due) {
    const inst = findInstrument(position.instrument);
    if (!inst) continue;
    if (!closes.has(inst.symbol)) {
      const daily = new Map<string, number>();
      try {
        const chart = await fetchChart({ symbol: inst.underlyingYahoo, interval: '1d', range: '3mo', timeoutMs: 6000 });
        chart.timestamps.forEach((t, i) => { const c = chart.quote.close[i]; if (c && c > 0) daily.set(istDate(t * 1000), c); });
      } catch { /* retried on the next account load */ }
      closes.set(inst.symbol, daily);
    }
    const settle = closes.get(inst.symbol)!.get(position.expiry);
    if (!settle) continue;
    next = closeFnoPosition(next, position.id, settlementPrices(position, settle), 'expiry', expiryMs(position.expiry));
    changed = true;
  }
  return { account: next, changed };
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  const auth = await authenticateRequest(req, corsHeaders);
  if (auth.error || !auth.userId) return auth.error ?? respond({ error: 'Sign in required.' }, 401);
  const userId = auth.userId;
  try {
    const limit = await rateLimitCheck({ scope: 'fno-paper', key: userId, max: 90, windowSeconds: 60 });
    if (!limit.allowed) return respond({ error: 'Too many requests. Wait a moment.' }, 429);
    const parsed = Body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return respond({ error: 'Invalid request.', details: parsed.error.flatten().fieldErrors }, 400);
    const body = parsed.data;

    if (body.action === 'quote') {
      const inst = findInstrument(body.symbol);
      if (!inst) return respond({ error: 'Unsupported instrument.' }, 400);
      try { return respond({ status: 'available', quote: await loadQuote(inst) }); }
      catch (e) { console.warn('fno-paper quote unavailable', inst.symbol, e instanceof Error ? e.message : e); return respond({ status: 'unavailable', message: 'Underlying price is unavailable right now.', retryAfterSeconds: 15 }); }
    }

    const admin = adminClient();
    const { data: profile, error: profileError } = await admin.from('profiles').select('onboarding_completed').eq('id', userId).maybeSingle();
    if (profileError || !profile?.onboarding_completed) return respond({ error: 'Complete account setup before practice trading.' }, 403);

    let { data: row, error } = await admin.from('fno_paper_accounts').select('state,version,initial_cash').eq('user_id', userId).maybeSingle();
    if (error) throw new Error('Practice account could not be loaded.');
    if (!row) {
      const { data: balance } = await admin.from('portfolio_balance').select('initial_balance').eq('user_id', userId).eq('market', 'stock').maybeSingle();
      const cash = Number(balance?.initial_balance);
      if (!(cash > 0)) return respond({ error: 'Your practice account must be set up first.' }, 409);
      await admin.from('fno_paper_accounts').upsert({ user_id: userId, initial_cash: cash, state: createFnoAccount(cash), version: 0 }, { onConflict: 'user_id', ignoreDuplicates: true });
      ({ data: row, error } = await admin.from('fno_paper_accounts').select('state,version,initial_cash').eq('user_id', userId).single());
      if (error || !row) throw new Error('Practice account could not be created.');
    }

    let version = row.version as number;
    const commit = async (state: FnoAccount, expected: number) => {
      const { data, error: updateError } = await admin.from('fno_paper_accounts').update({ state, version: expected + 1, updated_at: new Date().toISOString() }).eq('user_id', userId).eq('version', expected).select('version');
      if (updateError) throw new Error('Practice account could not be saved.');
      if (!data?.length) return null;
      return expected + 1;
    };

    let account = row.state as FnoAccount;
    const settled = await settleExpired(account);
    if (settled.changed) {
      const v = await commit(settled.account, version);
      if (v === null) return respond({ error: 'Account changed in another window. Refresh.', code: 'conflict' }, 409);
      account = settled.account; version = v;
    }
    if (body.action === 'account') return respond({ account, version, marketOpen: isFnoMarketOpen(Date.now()) });

    if (body.version !== row.version && !(settled.changed && body.version === row.version)) {
      return respond({ error: 'Account changed in another window. Refresh.', code: 'conflict', account, version }, 409);
    }
    if (body.action === 'reset') {
      if (account.positions.length) return respond({ error: 'Square off all positions before resetting.' }, 400);
      const fresh = createFnoAccount(Number(row.initial_cash));
      const v = await commit(fresh, version);
      if (v === null) return respond({ error: 'Account changed in another window. Refresh.', code: 'conflict' }, 409);
      return respond({ account: fresh, version: v });
    }

    if (!isFnoMarketOpen(Date.now())) return respond({ error: 'F&O market is closed. Orders are accepted 9:15 AM – 3:30 PM IST on trading days.', code: 'market_closed' }, 409);

    let nextAccount: FnoAccount;
    if (body.action === 'open') {
      const inst = findInstrument(body.symbol);
      if (!inst) return respond({ error: 'Unsupported instrument.' }, 400);
      try { validateLegs(body.legs, inst); } catch (e) { return respond({ error: (e as Error).message }, 400); }
      let quote: Quote;
      try { quote = await loadQuote(inst); } catch { return respond({ status: 'unavailable', message: 'Underlying price is unavailable; order not placed.', retryAfterSeconds: 15 }); }
      const hasFuture = body.legs.some(l => l.kind === 'future');
      if (!quote.expiries.includes(body.expiry) && !quote.futuresExpiries.includes(body.expiry)) return respond({ error: 'Expiry is not open for trading.' }, 400);
      if (hasFuture && !isMonthlyExpiry(inst, body.expiry)) return respond({ error: 'Futures trade on monthly expiries only.' }, 400);
      if (body.legs.some(l => l.kind === 'option') && !quote.expiries.includes(body.expiry)) return respond({ error: 'Options are not listed for this expiry.' }, 400);
      const market = marketOf(quote);
      const legs: FnoLeg[] = body.legs.map(l => ({ ...l, id: crypto.randomUUID(), entryPrice: priceLeg(l, inst, body.expiry, market) }));
      try { nextAccount = openFnoPosition(account, { id: crypto.randomUUID(), inst, expiry: body.expiry, legs, strategyName: body.strategyName, market }); }
      catch (e) { return respond({ error: (e as Error).message }, 400); }
    } else {
      const position = account.positions.find(p => p.id === body.positionId);
      if (!position) return respond({ error: 'Position not found.' }, 404);
      const inst = findInstrument(position.instrument)!;
      let quote: Quote;
      try { quote = await loadQuote(inst); } catch { return respond({ status: 'unavailable', message: 'Underlying price is unavailable; position not squared off.', retryAfterSeconds: 15 }); }
      const market = marketOf(quote);
      nextAccount = closeFnoPosition(account, position.id, position.legs.map(l => priceLeg(l, inst, position.expiry, market)), 'square_off', market.nowMs);
    }
    const v = await commit(nextAccount, version);
    if (v === null) return respond({ error: 'Account changed in another window. Refresh.', code: 'conflict' }, 409);
    return respond({ account: nextAccount, version: v });
  } catch (e) {
    console.error('fno-paper error', e);
    return respond({ error: e instanceof Error ? e.message : 'Unexpected error.' }, 500);
  }
});
