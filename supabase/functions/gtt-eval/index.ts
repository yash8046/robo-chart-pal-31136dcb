// Scheduled GTT evaluator. Runs per minute during market hours while active GTTs exist
// (the schedule is armed/disarmed by the gtt_orders trigger). Trigger detection uses the
// same server model price as limit orders; placement goes through the existing order path
// with account CAS, and the GTT status flip is an atomic guard so overlapping runs cannot
// double-place. OCO siblings cancel in the same request.
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { adminClient } from '../_shared/edgeGuard.ts';
import { rejectUntrustedJobCaller } from '../_shared/auth/cronGuard.ts';
import { createPushBatcher, must, startJobRun } from '../_shared/notifications/jobRun.ts';
import { loadFnoRuntime } from '../_shared/options/runtime.ts';
import { findInstrument, instrumentForExpiry, isFnoMarketOpen, istDate } from '../_shared/options/instruments.ts';
import { loadQuote, marketOf } from '../_shared/options/quote.ts';
import { priceLeg, openFnoPosition, closeFnoPosition, type FnoAccount } from '../_shared/options/ledger.ts';
import { placeLimitOrder, afterPositionsClosed, orderLeg, contractLabel, type FnoOrder } from '../_shared/options/orders.ts';
import { canCheckFnoOrders, quoteIsFresh } from '../_shared/options/orderWorker.ts';
import { orderNotification } from '../_shared/options/orderNotifications.ts';
import { effectiveFnoMargin } from '../_shared/tools/margin.ts';
import { hasContractPrice, type MarketInputs } from '../_shared/options/chain.ts';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
});

interface GttRow {
  id: string; user_id: string; group_id: string; gtt_type: 'single' | 'oco';
  instrument: string; expiry: string; kind: 'option' | 'future';
  option_type: 'CE' | 'PE' | null; strike: number | null; side: 'buy' | 'sell';
  lots: number; lot_size: number; trigger_price: number; trigger_dir: 'above' | 'below';
  limit_price: number | null; order_type: 'limit' | 'market';
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  const denied = await rejectUntrustedJobCaller(req, corsHeaders);
  if (denied) return denied;
  const admin = adminClient();
  const started = Date.now();
  let run: Awaited<ReturnType<typeof startJobRun>> | null = null;
  try {
    const settings = await loadFnoRuntime(admin, true);
    const holidays = must('trading_holidays', await admin.from('trading_holidays')
      .select('exchange').eq('holiday_date', istDate(started)).eq('is_full_day', true).in('exchange', ['NSE', 'BSE'])) as { exchange: string }[];
    if (holidays.length) return json({ ok: true, skipped: 'trading_holiday' });
    if (!isFnoMarketOpen(started)) return json({ ok: true, skipped: 'market_closed' });
    run = await startJobRun(admin, 'gtt-eval');
    const c = run.counters;

    // Reaper: flip expired GTTs first.
    const reaped = must('expire gtts', await admin.from('gtt_orders').update({ status: 'expired', last_reason: 'expired' })
      .eq('status', 'active').lte('expires_at', new Date(started).toISOString()).select('id')) as { id: string }[];
    c.records_processed += reaped.length;
    // The admin pause stops GTTs too; they stay active and are checked again afterwards.
    if (!canCheckFnoOrders(started, settings)) {
      await run.complete({ reaped: reaped.length, paused: true });
      return json({ ok: true, skipped: 'trading_paused' });
    }

    const gtts = must('active gtts', await admin.from('gtt_orders').select('*')
      .eq('status', 'active').gt('expires_at', new Date(started).toISOString()).limit(500)) as GttRow[];
    if (!gtts.length) { await run.complete({ reaped: reaped.length }); return json({ ok: true, evaluated: 0 }); }

    const quotes = new Map<string, MarketInputs | null>();
    const quoteFor = async (symbol: string) => {
      if (quotes.has(symbol)) return quotes.get(symbol) ?? null;
      const inst = findInstrument(symbol);
      if (!inst) { quotes.set(symbol, null); return null; }
      try {
        const q = await loadQuote(inst);
        const m = quoteIsFresh(q.asOf, Date.now()) ? marketOf(q) : null;
        quotes.set(symbol, m);
        return m;
      } catch { quotes.set(symbol, null); return null; }
    };

    const batcher = createPushBatcher(admin, c, 'gtt-eval');
    let triggered = 0, deferred = 0;
    for (const gtt of gtts) {
      c.records_examined++;
      if (Date.now() - started > 40_000) { deferred++; continue; }
      try {
        const inst0 = findInstrument(gtt.instrument);
        if (!inst0) continue;
        const inst = { ...instrumentForExpiry(inst0, gtt.expiry), lotSize: gtt.lot_size };
        const market = await quoteFor(gtt.instrument);
        if (!market) { deferred++; continue; }
        const leg = orderLeg(gtt as unknown as FnoOrder);
        if (!hasContractPrice(leg, gtt.expiry, market)) { deferred++; continue; }
        const price = priceLeg(leg, inst, gtt.expiry, market);
        const hit = gtt.trigger_dir === 'above' ? price >= gtt.trigger_price : price <= gtt.trigger_price;
        if (!hit) continue;

        // Atomic claim: only the run that flips active -> triggered proceeds.
        const { data: claimed } = await admin.from('gtt_orders').update({ status: 'triggered', triggered_at: new Date().toISOString() })
          .eq('id', gtt.id).eq('status', 'active').select('id');
        if (!claimed?.length) continue;

        const label = `${contractLabel(gtt as unknown as FnoOrder)} GTT`;
        const accountRow = must('account', await admin.from('fno_paper_accounts').select('state,version').eq('user_id', gtt.user_id).single()) as { state: FnoAccount; version: number };
        const activeOrders = must('orders', await admin.from('fno_orders').select('*').eq('user_id', gtt.user_id).in('status', ['pending', 'open'])) as FnoOrder[];

        // An OCO pair always protects a position, so it cancels when that position is gone.
        const exitIntent = gtt.gtt_type === 'oco';
        const matching = accountRow.state.positions.filter(p => p.instrument === gtt.instrument && p.expiry === gtt.expiry
          && p.legs.some(l => l.kind === gtt.kind && l.optionType === (gtt.option_type ?? undefined) && l.strike === (gtt.strike ?? undefined) && l.side !== gtt.side));
        if (exitIntent && !matching.length) {
          await admin.from('gtt_orders').update({ status: 'cancelled', last_reason: 'no_position' }).eq('id', gtt.id);
          if (gtt.gtt_type === 'oco') await admin.from('gtt_orders').update({ status: 'cancelled', last_reason: 'oco_sibling_cancelled' })
            .eq('group_id', gtt.group_id).eq('status', 'active');
          continue;
        }

        // Another leg of the position has no exchange price: keep the GTT and try again next minute.
        if (matching.length && !matching[0].legs.every(l => hasContractPrice(l, gtt.expiry, market))) {
          await admin.from('gtt_orders').update({ status: 'active', triggered_at: null }).eq('id', gtt.id).eq('status', 'triggered');
          deferred++;
          continue;
        }

        const marginPct = await effectiveFnoMargin(admin, gtt.user_id, settings.marginPct);
        const ctx = { nowMs: Date.now(), marginPct, entriesBlocked: false, market: (s: string) => (s === gtt.instrument ? market : null) };
        let result;
        try {
          if (matching.length) {
            // Exit GTT: square off the matched position at the server price.
            const position = matching[0];
            const exitPrices = position.legs.map(l => priceLeg(l, inst, position.expiry, market));
            const next = closeFnoPosition(accountRow.state, position.id, exitPrices, 'square_off', Date.now());
            const closed = next.history[0];
            result = afterPositionsClosed(next, activeOrders, [closed], Date.now());
            result.events.push({ orderId: gtt.id, type: 'filled', category: 'limit', label, price, realized: closed.realized });
          } else if (gtt.order_type === 'market') {
            const priced = { ...leg, id: crypto.randomUUID(), entryPrice: price };
            const next = openFnoPosition(accountRow.state, { id: crypto.randomUUID(), inst, expiry: gtt.expiry, legs: [priced], strategyName: 'GTT', market, marginPct });
            result = { account: next, orders: activeOrders, changed: [] as FnoOrder[], trades: [], events: [{ orderId: gtt.id, type: 'filled' as const, category: 'limit' as const, label, price }] };
          } else {
            result = placeLimitOrder(accountRow.state, activeOrders, {
              id: crypto.randomUUID(), inst, expiry: gtt.expiry, leg,
              limitPrice: gtt.limit_price ?? price, timeInForce: 'DAY', market,
            }, ctx);
            result.events.push({ orderId: gtt.id, type: 'filled', category: 'limit', label, price });
          }
        } catch (e) {
          await admin.from('gtt_orders').update({ status: 'rejected', last_reason: (e as Error).message }).eq('id', gtt.id);
          await batcher.add(orderNotification(gtt.user_id, { orderId: gtt.id, type: 'rejected', category: 'limit', label, reason: (e as Error).message }));
          continue;
        }

        const { data: newVersion, error: rpcError } = await admin.rpc('fno_commit_order_account', {
          _user_id: gtt.user_id, _expected_version: accountRow.version, _state: result.account,
          _orders: result.changed, _trades: result.trades, _events: result.events,
        });
        if (rpcError || typeof newVersion !== 'number') {
          await admin.from('gtt_orders').update({ status: 'active', triggered_at: null }).eq('id', gtt.id).eq('status', 'triggered');
          deferred++;
          continue;
        }
        triggered++;
        c.records_processed++;
        if (gtt.gtt_type === 'oco') await admin.from('gtt_orders').update({ status: 'cancelled', last_reason: 'oco_sibling_filled' })
          .eq('group_id', gtt.group_id).eq('status', 'active');
        await batcher.add(orderNotification(gtt.user_id, { orderId: gtt.id, type: 'filled', category: 'limit', label, price }));
      } catch (e) {
        console.warn('gtt-eval row deferred', gtt.id, e instanceof Error ? e.message : String(e));
        deferred++;
      }
    }
    await batcher.flush();
    const details = { evaluated: gtts.length, triggered, deferred, reaped: reaped.length, elapsed_ms: Date.now() - started };
    await run.complete(details);
    return json({ ok: true, ...details });
  } catch (e) {
    await run?.fail(e);
    console.error('gtt-eval failed', e instanceof Error ? e.message : String(e));
    return json({ error: 'GTT evaluation failed; active GTTs preserved.' }, 500);
  }
});
