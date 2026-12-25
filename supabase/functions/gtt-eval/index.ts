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
import { findInstrument, instrumentForExpiry, isAnyFnoMarketOpen, isMarketOpenFor, istDate } from '../_shared/options/instruments.ts';
import { marketLoader, marketOf } from '../_shared/options/quote.ts';
import { commitFnoAccount, loadFnoAccount } from '../_shared/options/accountStore.ts';
import { priceLeg, closableLots, executeFnoOrder } from '../_shared/options/ledger.ts';
import { placeLimitOrder, afterPositionsClosed, orderLeg, contractLabel, type FnoOrder } from '../_shared/options/orders.ts';
import { canCheckFnoOrders, quoteIsFresh } from '../_shared/options/orderWorker.ts';
import { gttWaitingNotification, orderNotification } from '../_shared/options/orderNotifications.ts';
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
    if (!isAnyFnoMarketOpen(started)) return json({ ok: true, skipped: 'market_closed' });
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

    const prices = marketLoader();
    await prices.need(gtts.filter(g => { const inst = findInstrument(g.instrument); return inst && isMarketOpenFor(inst, started); }));
    const marketFor = (symbol: string): MarketInputs | null => {
      const quote = prices.quote(symbol);
      return quote && quoteIsFresh(quote.asOf, Date.now()) ? marketOf(quote) : null;
    };

    const batcher = createPushBatcher(admin, c, 'gtt-eval');
    let triggered = 0, deferred = 0;
    for (const gtt of gtts) {
      c.records_examined++;
      if (Date.now() - started > 40_000) { deferred++; continue; }
      try {
        const inst0 = findInstrument(gtt.instrument);
        if (!inst0 || !isMarketOpenFor(inst0, started)) continue;
        const inst = { ...instrumentForExpiry(inst0, gtt.expiry), lotSize: gtt.lot_size };
        const market = marketFor(gtt.instrument);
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
        const accountRow = await loadFnoAccount(admin, gtt.user_id);
        if (!accountRow) throw new Error('F&O account missing');
        const activeOrders = must('orders', await admin.from('fno_orders').select('*').eq('user_id', gtt.user_id).in('status', ['pending', 'open'])) as FnoOrder[];

        // An OCO pair always protects a position, so it cancels when that position is gone.
        const exitIntent = gtt.gtt_type === 'oco';
        const held = closableLots(accountRow.state, { instrument: gtt.instrument, expiry: gtt.expiry, lotSize: gtt.lot_size }, leg);
        if (exitIntent && !held) {
          await admin.from('gtt_orders').update({ status: 'cancelled', last_reason: 'no_position' }).eq('id', gtt.id);
          if (gtt.gtt_type === 'oco') await admin.from('gtt_orders').update({ status: 'cancelled', last_reason: 'oco_sibling_cancelled' })
            .eq('group_id', gtt.group_id).eq('status', 'active');
          continue;
        }

        const marginPct = await effectiveFnoMargin(admin, gtt.user_id, settings.marginPct);
        const ctx = { nowMs: Date.now(), marginPct, entriesBlocked: false, market: (s: string) => (s === gtt.instrument ? market : null) };
        let result;
        try {
          if (held || gtt.order_type === 'market') {
            // Closes only the lots this GTT was set for; a protecting pair never opens the other side.
            const lots = exitIntent ? Math.min(gtt.lots, held) : gtt.lots;
            const done = executeFnoOrder(accountRow.state, { id: crypto.randomUUID(), inst, expiry: gtt.expiry, legs: [{ ...leg, lots, id: crypto.randomUUID(), entryPrice: price }], market, marginPct });
            result = afterPositionsClosed(done.account, activeOrders, done.closed, Date.now());
            result.events.push({ orderId: gtt.id, type: 'filled', category: 'limit', label, price, closedLots: done.closedLots, openedLots: done.openedLots, ...(done.realized === null ? {} : { realized: done.realized }) });
          } else {
            result = placeLimitOrder(accountRow.state, activeOrders, {
              id: crypto.randomUUID(), inst, expiry: gtt.expiry, leg,
              limitPrice: gtt.limit_price ?? price, timeInForce: 'DAY', market,
            }, ctx);
          }
        } catch (e) {
          await admin.from('gtt_orders').update({ status: 'rejected', last_reason: (e as Error).message }).eq('id', gtt.id);
          await batcher.add(orderNotification(gtt.user_id, { orderId: gtt.id, type: 'rejected', category: 'limit', label, reason: (e as Error).message }));
          continue;
        }

        const saved = await commitFnoAccount(admin, gtt.user_id, accountRow, result)
          .catch(e => { console.warn('gtt-eval commit failed', gtt.id, (e as Error).message); return null; });
        if (!saved) {
          await admin.from('gtt_orders').update({ status: 'active', triggered_at: null }).eq('id', gtt.id).eq('status', 'triggered');
          deferred++;
          continue;
        }
        triggered++;
        c.records_processed++;
        if (gtt.gtt_type === 'oco') await admin.from('gtt_orders').update({ status: 'cancelled', last_reason: 'oco_sibling_filled' })
          .eq('group_id', gtt.group_id).eq('status', 'active');
        // A limit order can still be waiting: only a fill is called a fill. The outbox uses the same key, so nobody hears it twice.
        const fill = result.events.find(e => e.type === 'filled');
        await batcher.add(fill ? orderNotification(gtt.user_id, fill) : gttWaitingNotification(gtt.user_id, gtt.id, label, gtt.limit_price ?? price));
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
