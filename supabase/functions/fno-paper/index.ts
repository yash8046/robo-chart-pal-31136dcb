// F&O practice trading (virtual money). Every fill is priced here from the live
// underlying + model IV with the shared Black-Scholes library; the app never sends prices.
// Account ledger, orders and closed-trade rows commit together through fno_commit_account.
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { z } from 'npm:zod@3.23.8';
import { adminClient, authenticateRequest, rateLimitCheck } from '../_shared/edgeGuard.ts';
import { findInstrument, instrumentForExpiry, isFnoMarketOpen, isMarketOpenFor, isInstrumentActive, type FnoInstrument } from '../_shared/options/instruments.ts';
import { hasContractPrice, type MarketInputs } from '../_shared/options/chain.ts';
import { closeFnoPosition, createFnoAccount, openFnoPosition, priceLeg, validateLegs, type FnoAccount, type FnoLeg } from '../_shared/options/ledger.ts';
import { liveLtpLookupFor } from '../_shared/options/liveLtp.ts';
import { totalSpanMargin } from '../_shared/options/spanMargin.ts';
import { afterPositionsClosed, cancelOrder, isActive, modifyBracket, modifyLimitOrder, placeBracketOrder, placeLimitOrder, sessionDayFor, type BookResult, type FnoOrder, type TradeRow } from '../_shared/options/orders.ts';
import { settleAccount } from '../_shared/options/settlement.ts';
import { loadQuote, marketOf, settlementCloses, type FnoServerQuote } from '../_shared/options/quote.ts';
import { fnoFillOrder, quoteIsFresh } from '../_shared/options/orderWorker.ts';
import { loadFnoRuntime } from '../_shared/options/runtime.ts';
import { effectiveFnoMargin } from '../_shared/tools/margin.ts';

const Symbol = z.string().min(1).max(20);
const Expiry = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const Version = z.number().int().min(0);
const Leg = z.object({ kind: z.enum(['option', 'future']), optionType: z.enum(['CE', 'PE']).optional(), strike: z.number().positive().max(1_000_000).optional(), side: z.enum(['buy', 'sell']), lots: z.number().int().min(1).max(50) });
const Price = z.number().positive().max(10_000_000);
const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('quote'), symbol: Symbol }),
  z.object({ action: z.literal('account') }),
  z.object({ action: z.literal('open'), version: Version, symbol: Symbol, expiry: Expiry, strategyName: z.string().max(40).optional(), legs: z.array(Leg).min(1).max(4) }),
  z.object({ action: z.literal('close'), version: Version, positionId: z.string().uuid() }),
  z.object({ action: z.literal('reset'), version: Version }),
  z.object({ action: z.literal('place_limit'), version: Version, symbol: Symbol, expiry: Expiry, leg: Leg, limitPrice: Price, timeInForce: z.enum(['DAY', 'IOC']), amo: z.boolean().optional() }),
  z.object({ action: z.literal('place_bracket'), version: Version, symbol: Symbol, expiry: Expiry, leg: Leg, stopLoss: Price, target: Price }),
  z.object({ action: z.literal('cancel_order'), version: Version, orderId: z.string().uuid() }),
  z.object({ action: z.literal('modify_sl_tp'), version: Version, groupId: z.string().uuid(), stopLoss: Price, target: Price }),
  z.object({ action: z.literal('modify_amo'), version: Version, orderId: z.string().uuid(), limitPrice: Price }),
  z.object({ action: z.literal('fill_orders') }),
]);
const respond = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
const conflict = () => respond({ error: 'Account changed in another window. Refresh.', code: 'conflict' }, 409);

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
    const admin = adminClient();
    const settings = await loadFnoRuntime(admin, true);

    if (body.action === 'quote') {
      const inst = findInstrument(body.symbol);
      if (!inst) return respond({ error: 'Unsupported instrument.' }, 400);
      try { return respond({ status: 'available', quote: await loadQuote(inst) }); }
      catch (e) { console.warn('fno-paper quote unavailable', inst.symbol, e instanceof Error ? e.message : e); return respond({ status: 'unavailable', message: 'Underlying price is unavailable right now.', retryAfterSeconds: 15 }); }
    }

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
    const { data: activeRows, error: ordersError } = await admin.from('fno_orders').select('*').eq('user_id', userId).in('status', ['pending', 'open']);
    if (ordersError) throw new Error('Orders could not be loaded.');

    let version = row.version as number;
    let account = row.state as FnoAccount;
    let orders = (activeRows ?? []) as FnoOrder[];

    const commit = async (state: FnoAccount, expected: number, changed: FnoOrder[] = [], trades: TradeRow[] = [], events: BookResult['events'] = []): Promise<number | null> => {
      const { data, error: rpcError } = await admin.rpc('fno_commit_order_account', { _user_id: userId, _expected_version: expected, _state: state, _orders: changed, _trades: trades, _events: events });
      if (rpcError) { console.error('fno-paper commit failed', rpcError.code, rpcError.message); throw new Error('Practice account could not be saved.'); }
      return typeof data === 'number' ? data : null;
    };
    const recentOrders = async () => {
      const { data } = await admin.from('fno_orders').select('*').eq('user_id', userId).order('updated_at', { ascending: false }).limit(60);
      return (data ?? []) as FnoOrder[];
    };
    const reply = async (extra: Record<string, unknown> = {}) => respond({ account, version, marketOpen: isFnoMarketOpen(Date.now()), orders: await recentOrders(), ...extra });

    if (body.action !== 'account' && body.action !== 'fill_orders' && body.version !== version) {
      return respond({ error: 'Account changed in another window. Refresh.', code: 'conflict', account, version }, 409);
    }

    // Fallback settlement (the scheduled fno-settle-expiries job is the source of truth).
    const settled = await settleAccount(account, orders, Date.now(), settlementCloses());
    if (settled.changedAny) {
      const v = await commit(settled.account, version, settled.changed, settled.trades);
      if (v === null) return conflict();
      account = settled.account; orders = settled.orders.filter(isActive); version = v;
    }
    if (body.action === 'account') return reply({ settings: { tradingKill: settings.tradingKill, marginPct: await effectiveFnoMargin(admin, userId, settings.marginPct) } });

    if (body.action === 'reset') {
      if (account.positions.length) return respond({ error: 'Square off all positions before resetting.' }, 400);
      if (orders.some(isActive)) return respond({ error: 'Cancel open orders before resetting.' }, 400);
      const fresh = createFnoAccount(Number(row.initial_cash));
      const v = await commit(fresh, version);
      if (v === null) return conflict();
      account = fresh; version = v;
      return reply();
    }

    if (!settings.enabled) return respond({ error: 'F&O practice is turned off right now.', code: 'fno_disabled' }, 403);
    const entryAction = body.action === 'open' || body.action === 'place_limit' || body.action === 'place_bracket';
    if (entryAction && settings.tradingKill) return respond({ error: 'New F&O practice orders are paused right now. Existing positions and orders are unaffected.', code: 'trading_paused' }, 423);

    const quotes = new Map<string, FnoServerQuote | null>();
    const quoteFor = async (inst: FnoInstrument) => {
      if (!quotes.has(inst.symbol)) { try { quotes.set(inst.symbol, await loadQuote(inst)); } catch { quotes.set(inst.symbol, null); } }
      return quotes.get(inst.symbol) ?? null;
    };
    const marginPct = await effectiveFnoMargin(admin, userId, settings.marginPct);
    const ctxBase = { nowMs: Date.now(), marginPct, entriesBlocked: settings.tradingKill || !settings.enabled };
    const marketMap = (): ((s: string) => MarketInputs | null) => s => { const q = quotes.get(s); return q && quoteIsFresh(q.asOf, ctxBase.nowMs) ? marketOf(q, ctxBase.nowMs) : null; };
    const finish = async (result: BookResult, extra: Record<string, unknown> = {}) => {
      const v = await commit(result.account, version, result.changed, result.trades, result.events);
      if (v === null) return conflict();
      account = result.account; version = v;
      return reply({ events: result.events, ...extra });
    };

    if (body.action === 'fill_orders') {
      const symbols = [...new Set(orders.filter(isActive).map(o => o.instrument))];
      await Promise.all(symbols.map(s => { const i = findInstrument(s); return i ? quoteFor(i) : null; }));
      const filled = await fnoFillOrder({ state: account, version }, orders, { ...settings, marginPct }, ctxBase.nowMs, marketMap(), {
        commit: (expected, result) => commit(result.account, expected, result.changed, result.trades, result.events),
      });
      if (filled.conflict || filled.version === null) return conflict();
      account = filled.result.account; version = filled.version;
      return reply({ events: filled.result.events });
    }

    if (body.action === 'cancel_order') {
      try { return await finish(cancelOrder(account, orders, body.orderId, ctxBase.nowMs)); }
      catch (e) { return respond({ error: (e as Error).message }, 400); }
    }

    if (body.action === 'modify_sl_tp') {
      const sample = orders.find(o => o.bracket_group_id === body.groupId);
      const inst = sample ? findInstrument(sample.instrument) : undefined;
      if (!inst) return respond({ error: 'Bracket not found.' }, 404);
      await quoteFor(inst);
      try { return await finish(modifyBracket(account, orders, body.groupId, body.stopLoss, body.target, { ...ctxBase, market: marketMap() })); }
      catch (e) { return respond({ error: (e as Error).message }, 400); }
    }

    if (body.action === 'modify_amo') {
      // Also moves ordinary resting limits; the action name is kept for installed apps.
      const order = orders.find(o => o.id === body.orderId);
      if (!order || !isActive(order) || order.order_category !== 'limit') return respond({ error: 'This order is no longer open.', code: 'order_not_open' }, 409);
      const inst0 = findInstrument(order.instrument);
      if (!inst0) return respond({ error: 'Instrument not found.' }, 404);
      const quote = await quoteFor(inst0);
      if (!quote) return respond({ status: 'unavailable', message: 'Underlying price is unavailable; order not changed.', retryAfterSeconds: 15 });
      const inst = { ...instrumentForExpiry(inst0, order.expiry), tickSize: (order.kind === 'future' ? quote.futureTick : quote.optionTick) ?? inst0.tickSize };
      try { return await finish(modifyLimitOrder(account, orders, order.id, body.limitPrice, inst, marketOf(quote, ctxBase.nowMs), { ...ctxBase, market: marketMap() })); }
      catch (e) { return respond({ error: (e as Error).message }, 400); }
    }

    // Remaining actions open or close positions.
    if (body.action === 'close') {
      const position = account.positions.find(p => p.id === body.positionId);
      if (!position) return respond({ error: 'Position not found.' }, 404);
      const inst = findInstrument(position.instrument)!;
      if (!isMarketOpenFor(inst, ctxBase.nowMs)) return respond({ error: inst.exchange === 'MCX' ? 'MCX market is closed. Square-off is available 9:00 AM – 11:30 PM IST on trading days.' : 'F&O market is closed. Square-off is available 9:15 AM – 3:30 PM IST on trading days.', code: 'market_closed' }, 409);
      const quote = await quoteFor(inst);
      if (!quote) return respond({ status: 'unavailable', message: 'Underlying price is unavailable; position not squared off.', retryAfterSeconds: 15 });
      const market = marketOf(quote);
      if (!position.legs.every(l => hasContractPrice(l, position.expiry, market))) return respond({ status: 'unavailable', message: 'The exchange has no price for this contract right now; position not squared off.', retryAfterSeconds: 15 });
      // Square-off fills at live contract LTP when a fresh snapshot covers the
      // legs; otherwise falls back to the shared Black-Scholes model.
      const liveLtp = await liveLtpLookupFor(inst.symbol);
      const next = closeFnoPosition(account, position.id, position.legs.map(l => priceLeg(l, inst, position.expiry, market, liveLtp(l, position.expiry))), 'square_off', market.nowMs);
      return finish(afterPositionsClosed(next, orders, [next.history[0]], ctxBase.nowMs), { closed: next.history[0] });
    }

    const baseInst = findInstrument(body.symbol);
    let inst: FnoInstrument | undefined;
    try { inst = baseInst ? instrumentForExpiry(baseInst, body.expiry) : undefined; }
    catch { return respond({ error: 'Stock contract metadata needs review for this expiry.' }, 400); }
    if (!inst || !isInstrumentActive(inst.symbol)) return respond({ error: 'This instrument is not open for practice trading.' }, 400);
    const legs = body.action === 'open' ? body.legs : [body.leg];
    const quote = await quoteFor(inst);
    if (!quote) return respond({ status: 'unavailable', message: 'Underlying price is unavailable; order not placed.', retryAfterSeconds: 15 });
    // MCX lots and strike steps are the exchange's own for this contract month.
    if (quote.listed) inst = { ...inst, lotSize: quote.lotSizesByExpiry?.[body.expiry] ?? inst.lotSize, strikeStep: quote.strikeStep };
    try { validateLegs(legs, inst); } catch (e) { return respond({ error: (e as Error).message }, 400); }
    const hasFuture = legs.some(l => l.kind === 'future');
    if (quote.listed && !(hasFuture ? quote.futuresExpiries : quote.expiries).length) return respond({ status: 'unavailable', message: 'Exchange contracts are unavailable right now; order not placed.', retryAfterSeconds: 15 });
    if (!quote.expiries.includes(body.expiry) && !quote.futuresExpiries.includes(body.expiry)) return respond({ error: 'Expiry is not open for trading.' }, 400);
    if (hasFuture && !quote.futuresExpiries.includes(body.expiry)) return respond({ error: 'Futures trade on monthly expiries only.' }, 400);
    if (legs.some(l => l.kind === 'option') && !quote.expiries.includes(body.expiry)) return respond({ error: 'Options are not listed for this expiry.' }, 400);
    const market = marketOf(quote, ctxBase.nowMs);
    if (!legs.every(l => hasContractPrice(l, body.expiry, market))) return respond({ status: 'unavailable', message: 'The exchange has no price for this contract right now; order not placed.', retryAfterSeconds: 15 });
    inst = { ...inst, tickSize: (hasFuture ? quote.futureTick : quote.optionTick) ?? inst.tickSize };
    const ctx = { ...ctxBase, market: marketMap() };

    if (body.action === 'place_limit') {
      if (body.amo) {
        // After-market order: accepted only while closed, parked until the next session open.
        if (isFnoMarketOpen(ctxBase.nowMs)) return respond({ error: 'The market is open — place a normal order instead.', code: 'amo_not_in_window' }, 409);
        const amoFlags = await admin.from('feature_flags').select('key,enabled').in('key', ['amo_enabled', 'amo_trading_kill']);
        const amoOn = (k: string, fb: boolean) => amoFlags.data?.find((r: { key: string }) => r.key === k)?.enabled ?? fb;
        if (!amoOn('amo_enabled', true)) return respond({ error: 'After-market orders are turned off right now.', code: 'amo_disabled' }, 403);
        if (amoOn('amo_trading_kill', false)) return respond({ error: 'After-market orders are paused right now.', code: 'trading_paused' }, 423);
        try {
          const result = placeLimitOrder(account, orders, { id: crypto.randomUUID(), inst, expiry: body.expiry, leg: body.leg, limitPrice: body.limitPrice, timeInForce: 'DAY', market }, ctx);
          const day = sessionDayFor(ctxBase.nowMs + 60_000);
          const releaseAt = new Date(`${day}T09:12:00+05:30`).toISOString();
          const parked = result.changed.map(o => ({ ...o, is_amo: true, amo_status: 'parked', parked_session: day, release_at: releaseAt }));
          const v = await commit(result.account, version, parked, result.trades, result.events);
          if (v === null) return conflict();
          account = result.account; version = v;
          return reply({ amo: { status: 'parked', release_at: releaseAt, session: day } });
        } catch (e) { return respond({ error: (e as Error).message }, 400); }
      }
      try { return await finish(placeLimitOrder(account, orders, { id: crypto.randomUUID(), inst, expiry: body.expiry, leg: body.leg, limitPrice: body.limitPrice, timeInForce: body.timeInForce, market }, ctx)); }
      catch (e) { return respond({ error: (e as Error).message }, 400); }
    }

    if (!isMarketOpenFor(inst, ctxBase.nowMs)) return respond({ error: inst.exchange === 'MCX' ? 'MCX market is closed. Market and bracket orders are accepted 9:00 AM – 11:30 PM IST on trading days; use a DAY limit to queue.' : 'F&O market is closed. Market and bracket orders are accepted 9:15 AM – 3:30 PM IST on trading days; use a DAY limit to queue.', code: 'market_closed' }, 409);

    if (body.action === 'place_bracket') {
      try { return await finish(placeBracketOrder(account, orders, { entryOrderId: crypto.randomUUID(), positionId: crypto.randomUUID(), inst, expiry: body.expiry, leg: body.leg, stopLoss: body.stopLoss, target: body.target, market }, ctx)); }
      catch (e) { return respond({ error: (e as Error).message }, 400); }
    }

    // Market entry fills at live contract LTP when the fno-live store has a
    // fresh snapshot for this symbol; legs the snapshot can't cover fall back
    // to the Black-Scholes model via priceLeg's override.
    const liveLtp = await liveLtpLookupFor(inst.symbol);
    const priced: FnoLeg[] = body.legs.map(l => ({ ...l, id: crypto.randomUUID(), entryPrice: priceLeg(l, inst, body.expiry, market, liveLtp(l, body.expiry)) }));
    // Compute SPAN+exposure from Zerodha for sell/futures legs so the amount
    // we block matches the ticket's displayed "Margin (SPAN+Exp)". Falls back
    // to the ledger's flat-% heuristic when the proxy was unreachable AND the
    // cache was empty — never silently under-blocks.
    let marginOverride: number | null = null;
    try {
      marginOverride = await totalSpanMargin(priced, inst, body.expiry);
    } catch (e) {
      console.error('fno-paper: SPAN proxy failed, falling back to heuristic', e);
    }
    let next: FnoAccount;
    try { next = openFnoPosition(account, { id: crypto.randomUUID(), inst, expiry: body.expiry, legs: priced, strategyName: body.strategyName, market, marginPct, marginOverride: marginOverride ?? undefined }); }
    catch (e) { return respond({ error: (e as Error).message }, 400); }
    return finish({ account: next, orders, changed: [], trades: [], events: [] });
  } catch (e) {
    console.error('fno-paper error', e);
    return respond({ error: e instanceof Error ? e.message : 'Unexpected error.' }, 500);
  }
});
