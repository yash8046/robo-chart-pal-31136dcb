// F&O practice trading (virtual money). Every fill is priced here from the live
// underlying + model IV with the shared Black-Scholes library; the app never sends prices.
// Ledger, orders and closed-trade rows commit together (_shared/options/accountStore.ts).
// The cash is portfolio_balance, the same pool that stocks and crypto use.
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { z } from 'npm:zod@3.23.8';
import { adminClient, authenticateRequest, rateLimitCheck } from '../_shared/edgeGuard.ts';
import { findInstrument, instrumentForExpiry, isFnoMarketOpen, isMarketOpenFor, isInstrumentActive, type FnoInstrument } from '../_shared/options/instruments.ts';
import { commitFnoAccount, loadFnoAccount, resetFnoAccount } from '../_shared/options/accountStore.ts';
import { hasContractPrice, type MarketInputs } from '../_shared/options/chain.ts';
import { closeFnoLots, closeFnoPosition, createFnoAccount, executeFnoOrder, matchOpenPairs, openingLegs, priceLeg, validateLegs, type FnoAccount, type FnoExecution, type FnoLeg } from '../_shared/options/ledger.ts';
import { totalSpanMargin } from '../_shared/options/spanMargin.ts';
import { afterPositionsClosed, cancelOrder, isActive, modifyBracket, modifyLimitOrder, placeBracketOrder, placeLimitOrder, sessionDayFor, type BookResult, type FnoOrder, type TradeRow } from '../_shared/options/orders.ts';
import { settleAccount } from '../_shared/options/settlement.ts';
import { loadQuote, marketLoader, marketOf, settlementCloses } from '../_shared/options/quote.ts';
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
  z.object({ action: z.literal('close'), version: Version, positionId: z.string().uuid(), lots: z.number().int().min(1).max(5000).optional() }),
  z.object({ action: z.literal('match_pairs'), version: Version }),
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

    let stored = await loadFnoAccount(admin, userId);
    if (!stored) {
      const { data: balance } = await admin.from('portfolio_balance').select('initial_balance').eq('user_id', userId).eq('market', 'stock').maybeSingle();
      const cash = Number(balance?.initial_balance);
      if (!(cash > 0)) return respond({ error: 'Your practice account must be set up first.' }, 409);
      await admin.from('fno_paper_accounts').upsert({ user_id: userId, initial_cash: cash, state: createFnoAccount(cash), version: 0 }, { onConflict: 'user_id', ignoreDuplicates: true });
      stored = await loadFnoAccount(admin, userId);
      if (!stored) throw new Error('Practice account could not be created.');
    }
    let base = stored;
    const { data: activeRows, error: ordersError } = await admin.from('fno_orders').select('*').eq('user_id', userId).in('status', ['pending', 'open']);
    if (ordersError) throw new Error('Orders could not be loaded.');

    let version = base.version;
    let account = base.state;
    let orders = (activeRows ?? []) as FnoOrder[];

    const commit = async (state: FnoAccount, expected: number, changed: FnoOrder[] = [], trades: TradeRow[] = [], events: BookResult['events'] = []): Promise<number | null> => {
      if (expected !== base.version) return null;
      const next = await commitFnoAccount(admin, userId, base, { account: state, changed, trades, events });
      if (next) base = next;
      return next ? next.version : null;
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
      let fresh: FnoAccount;
      try { fresh = resetFnoAccount(base); } catch (e) { return respond({ error: (e as Error).message }, 400); }
      const v = await commit(fresh, version);
      if (v === null) return conflict();
      account = fresh; version = v;
      return reply();
    }

    if (body.action === 'match_pairs') {
      // Accounts from before orders were matched can hold a contract on both sides.
      const matched = matchOpenPairs(account, Date.now());
      if (!matched.closed.length) return reply();
      const after = afterPositionsClosed(matched.account, orders, matched.closed, Date.now());
      const v = await commit(after.account, version, after.changed, after.trades, after.events);
      if (v === null) return conflict();
      account = after.account; version = v;
      return reply({ matched: matched.closed.length });
    }

    if (!settings.enabled) return respond({ error: 'F&O practice is turned off right now.', code: 'fno_disabled' }, 403);
    const entryAction = body.action === 'open' || body.action === 'place_limit' || body.action === 'place_bracket';
    if (entryAction && settings.tradingKill) return respond({ error: 'New F&O practice orders are paused right now. Existing positions and orders are unaffected.', code: 'trading_paused' }, 423);

    const quotes = marketLoader();
    /** Quote with the exchange prices of the contracts an action trades. */
    const quoteFor = async (inst: FnoInstrument, expiry: string, legs: { kind: 'option' | 'future' }[]) => {
      await quotes.need(legs.map(l => ({ instrument: inst.symbol, expiry, kind: l.kind })));
      return quotes.quote(inst.symbol);
    };
    const marginPct = await effectiveFnoMargin(admin, userId, settings.marginPct);
    const ctxBase = { nowMs: Date.now(), marginPct, entriesBlocked: settings.tradingKill || !settings.enabled };
    const marketMap = (): ((s: string) => MarketInputs | null) => s => { const q = quotes.quote(s); return q && quoteIsFresh(q.asOf, ctxBase.nowMs) ? marketOf(q, ctxBase.nowMs) : null; };
    const finish = async (result: BookResult, extra: Record<string, unknown> = {}) => {
      const v = await commit(result.account, version, result.changed, result.trades, result.events);
      if (v === null) return conflict();
      account = result.account; version = v;
      return reply({ events: result.events, ...extra });
    };

    if (body.action === 'fill_orders') {
      await quotes.need(orders.filter(isActive));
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
      await quoteFor(inst, sample!.expiry, [sample!]);
      try { return await finish(modifyBracket(account, orders, body.groupId, body.stopLoss, body.target, { ...ctxBase, market: marketMap() })); }
      catch (e) { return respond({ error: (e as Error).message }, 400); }
    }

    if (body.action === 'modify_amo') {
      // Also moves ordinary resting limits; the action name is kept for installed apps.
      const order = orders.find(o => o.id === body.orderId);
      if (!order || !isActive(order) || order.order_category !== 'limit') return respond({ error: 'This order is no longer open.', code: 'order_not_open' }, 409);
      const inst0 = findInstrument(order.instrument);
      if (!inst0) return respond({ error: 'Instrument not found.' }, 404);
      const quote = await quoteFor(inst0, order.expiry, [order]);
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
      if (!isMarketOpenFor(inst, ctxBase.nowMs)) return respond({ error: inst.exchange === 'MCX' ? 'MCX market is closed. Square-off is available from 9:00 AM until late evening on trading days.' : 'F&O market is closed. Square-off is available 9:15 AM – 3:45 PM IST on trading days.', code: 'market_closed' }, 409);
      const quote = await quoteFor(inst, position.expiry, position.legs);
      if (!quote) return respond({ status: 'unavailable', message: 'Underlying price is unavailable; position not squared off.', retryAfterSeconds: 15 });
      const market = marketOf(quote);
      if (!position.legs.every(l => hasContractPrice(l, position.expiry, market))) return respond({ status: 'unavailable', message: 'The exchange has no price for this contract right now; position not squared off.', retryAfterSeconds: 15 });
      const exits = position.legs.map(l => priceLeg(l, inst, position.expiry, market));
      let next: FnoAccount;
      try {
        next = body.lots !== undefined && position.legs.length === 1 && body.lots < position.legs[0].lots
          ? closeFnoLots(account, position.id, body.lots, exits[0], market.nowMs)
          : closeFnoPosition(account, position.id, exits, 'square_off', market.nowMs);
      } catch (e) { return respond({ error: (e as Error).message }, 400); }
      return finish(afterPositionsClosed(next, orders, [next.history[0]], ctxBase.nowMs), { closed: next.history[0] });
    }

    const baseInst = findInstrument(body.symbol);
    let inst: FnoInstrument | undefined;
    try { inst = baseInst ? instrumentForExpiry(baseInst, body.expiry) : undefined; }
    catch { return respond({ error: 'Stock contract metadata needs review for this expiry.' }, 400); }
    if (!inst || !isInstrumentActive(inst.symbol)) return respond({ error: 'This instrument is not open for practice trading.' }, 400);
    const legs = body.action === 'open' ? body.legs : [body.leg];
    const quote = await quoteFor(inst, body.expiry, legs);
    if (!quote) return respond({ status: 'unavailable', message: 'Underlying price is unavailable; order not placed.', retryAfterSeconds: 15 });
    // MCX lots and strike steps are the exchange's own for this contract month.
    if (inst.exchange === 'MCX') inst = { ...inst, lotSize: quote.lotSizesByExpiry?.[body.expiry] ?? inst.lotSize, strikeStep: quote.strikeStep };
    try { validateLegs(legs, inst); } catch (e) { return respond({ error: (e as Error).message }, 400); }
    const hasFuture = legs.some(l => l.kind === 'future');
    if (inst.exchange === 'MCX' && !(hasFuture ? quote.futuresExpiries : quote.expiries).length) return respond({ status: 'unavailable', message: 'Exchange contracts are unavailable right now; order not placed.', retryAfterSeconds: 15 });
    if (!quote.expiries.includes(body.expiry) && !quote.futuresExpiries.includes(body.expiry)) return respond({ error: 'Expiry is not open for trading.' }, 400);
    if (hasFuture && !quote.futuresExpiries.includes(body.expiry)) return respond({ error: 'Futures trade on monthly expiries only.' }, 400);
    if (legs.some(l => l.kind === 'option') && !quote.expiries.includes(body.expiry)) return respond({ error: 'Options are not listed for this expiry.' }, 400);
    const market = marketOf(quote, ctxBase.nowMs);
    // A waiting NSE or BSE order names its own price, so it can be placed while the exchange feed is down.
    if ((body.action !== 'place_limit' || inst.exchange === 'MCX') && !legs.every(l => hasContractPrice(l, body.expiry, market))) return respond({ status: 'unavailable', message: 'The exchange has no price for this contract right now; order not placed.', retryAfterSeconds: 15 });
    inst = { ...inst, tickSize: (hasFuture ? quote.futureTick : quote.optionTick) ?? inst.tickSize };
    const ctx = { ...ctxBase, market: marketMap() };

    if (body.action === 'place_limit') {
      if (body.amo) {
        // After-market order: accepted only while closed, parked until the next session open.
        if (isMarketOpenFor(inst, ctxBase.nowMs)) return respond({ error: 'The market is open — place a normal order instead.', code: 'amo_not_in_window' }, 409);
        const amoFlags = await admin.from('feature_flags').select('key,enabled').in('key', ['amo_enabled', 'amo_trading_kill']);
        const amoOn = (k: string, fb: boolean) => amoFlags.data?.find((r: { key: string }) => r.key === k)?.enabled ?? fb;
        if (!amoOn('amo_enabled', true)) return respond({ error: 'After-market orders are turned off right now.', code: 'amo_disabled' }, 403);
        if (amoOn('amo_trading_kill', false)) return respond({ error: 'After-market orders are paused right now.', code: 'trading_paused' }, 423);
        try {
          const result = placeLimitOrder(account, orders, { id: crypto.randomUUID(), inst, expiry: body.expiry, leg: body.leg, limitPrice: body.limitPrice, timeInForce: 'DAY', market }, ctx);
          const day = sessionDayFor(ctxBase.nowMs + 60_000, inst);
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

    if (!isMarketOpenFor(inst, ctxBase.nowMs)) return respond({ error: inst.exchange === 'MCX' ? 'MCX market is closed. Market and bracket orders are accepted from 9:00 AM until late evening on trading days; use a DAY limit to queue.' : 'F&O market is closed. Market and bracket orders are accepted 9:15 AM – 3:45 PM IST on trading days; use a DAY limit to queue.', code: 'market_closed' }, 409);

    if (body.action === 'place_bracket') {
      try { return await finish(placeBracketOrder(account, orders, { entryOrderId: crypto.randomUUID(), positionId: crypto.randomUUID(), inst, expiry: body.expiry, leg: body.leg, stopLoss: body.stopLoss, target: body.target, market }, ctx)); }
      catch (e) { return respond({ error: (e as Error).message }, 400); }
    }

    const priced: FnoLeg[] = body.legs.map(l => ({ ...l, id: crypto.randomUUID(), entryPrice: priceLeg(l, inst, body.expiry, market) }));
    // Lots that close a holding need no margin: only the rest is priced for it.
    const opening = openingLegs(account, { instrument: inst.symbol, expiry: body.expiry, lotSize: inst.lotSize }, priced);
    // Compute SPAN+exposure from Zerodha for sell/futures legs so the amount
    // we block matches the ticket's displayed "Margin (SPAN+Exp)". Falls back
    // to the ledger's flat-% heuristic when the proxy was unreachable AND the
    // cache was empty — never silently under-blocks.
    let marginOverride: number | null = null;
    try {
      if (opening.length) marginOverride = await totalSpanMargin(opening, inst, body.expiry);
    } catch (e) {
      console.error('fno-paper: SPAN proxy failed, falling back to heuristic', e);
    }
    let done: FnoExecution;
    try { done = executeFnoOrder(account, { id: crypto.randomUUID(), inst, expiry: body.expiry, legs: priced, strategyName: body.strategyName, market, marginPct, marginOverride: marginOverride ?? undefined }); }
    catch (e) { return respond({ error: (e as Error).message }, 400); }
    // Also ends waiting stop-loss, target and exit orders of what this order closed.
    return finish(afterPositionsClosed(done.account, orders, done.closed, ctxBase.nowMs), {
      execution: { closedLots: done.closedLots, openedLots: done.openedLots, realized: done.realized, price: priced.length === 1 ? priced[0].entryPrice : null },
    });
  } catch (e) {
    console.error('fno-paper error', e);
    return respond({ error: e instanceof Error ? e.message : 'Unexpected error.' }, 500);
  }
});
