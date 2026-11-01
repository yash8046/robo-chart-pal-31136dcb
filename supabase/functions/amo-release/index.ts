// Scheduled AMO release. Parked after-market orders are re-validated at the next
// session open and released through the existing order book; failures reject with a
// reason, holidays roll the release forward, and the parked -> released flip is an
// atomic guard so a double cron run cannot place twice.
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { adminClient } from '../_shared/edgeGuard.ts';
import { rejectUntrustedJobCaller } from '../_shared/auth/cronGuard.ts';
import { createPushBatcher, must, startJobRun } from '../_shared/notifications/jobRun.ts';
import { loadFnoRuntime } from '../_shared/options/runtime.ts';
import { findInstrument, instrumentForExpiry, isFnoMarketOpen, isInstrumentActive, istDate } from '../_shared/options/instruments.ts';
import { loadQuote, marketOf } from '../_shared/options/quote.ts';
import { fnoFillOrder, quoteIsFresh } from '../_shared/options/orderWorker.ts';
import { sessionDayFor, contractLabel, type FnoOrder } from '../_shared/options/orders.ts';
import { orderNotification } from '../_shared/options/orderNotifications.ts';
import { effectiveFnoMargin } from '../_shared/tools/margin.ts';
import type { FnoAccount } from '../_shared/options/ledger.ts';
import type { MarketInputs } from '../_shared/options/chain.ts';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
});

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  const denied = await rejectUntrustedJobCaller(req, corsHeaders);
  if (denied) return denied;
  const admin = adminClient();
  const started = Date.now();
  let run: Awaited<ReturnType<typeof startJobRun>> | null = null;
  try {
    const settings = await loadFnoRuntime(admin, true);
    const today = istDate(started);
    const holidays = must('trading_holidays', await admin.from('trading_holidays')
      .select('exchange').eq('holiday_date', today).eq('is_full_day', true).in('exchange', ['NSE', 'BSE'])) as { exchange: string }[];
    const isSession = !holidays.length && new Date(`${today}T12:00:00+05:30`).getUTCDay() % 6 !== 0;

    const parked = must('parked amos', await admin.from('fno_orders').select('*')
      .eq('amo_status', 'parked').eq('status', 'pending').lte('release_at', new Date(started).toISOString()).limit(200)) as FnoOrder[];
    if (!parked.length) return json({ ok: true, released: 0 });

    run = await startJobRun(admin, 'amo-release');
    const c = run.counters;
    const batcher = createPushBatcher(admin, c, 'amo-release');

    // Weekend/holiday: roll the release to the next real session and keep parked.
    if (!isSession) {
      const nextDay = sessionDayFor(started + 86_400_000);
      const releaseAt = new Date(`${nextDay}T09:12:00+05:30`).toISOString();
      await admin.from('fno_orders').update({ release_at: releaseAt, parked_session: nextDay })
        .eq('amo_status', 'parked').eq('status', 'pending').lte('release_at', new Date(started).toISOString());
      await run.complete({ rolled: parked.length, next: nextDay });
      return json({ ok: true, rolled: parked.length, next: nextDay });
    }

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

    let released = 0, rejected = 0, deferred = 0;
    const byUser = new Map<string, FnoOrder[]>();
    for (const o of parked) {
      const list = byUser.get(o.user_id) ?? [];
      list.push(o);
      byUser.set(o.user_id, list);
    }

    for (const [userId, orders] of byUser) {
      c.records_examined += orders.length;
      if (Date.now() - started > 40_000) { deferred += orders.length; continue; }
      try {
        const accountRow = must('account', await admin.from('fno_paper_accounts').select('state,version').eq('user_id', userId).single()) as { state: FnoAccount; version: number };
        const activeOrders = must('orders', await admin.from('fno_orders').select('*').eq('user_id', userId).in('status', ['pending', 'open'])) as FnoOrder[];
        const marginPct = await effectiveFnoMargin(admin, userId, settings.marginPct);

        for (const order of orders) {
          const label = contractLabel(order);
          // Atomic claim: parked -> released guard prevents double placement.
          const { data: claimed } = await admin.from('fno_orders')
            .update({ amo_status: 'released', status: 'pending', trading_day: today })
            .eq('id', order.id).eq('amo_status', 'parked').select('id');
          if (!claimed?.length) continue;

          // Re-validate as if placed now.
          const inst0 = findInstrument(order.instrument);
          const reject = async (reason: string) => {
            rejected++;
            await admin.from('fno_orders').update({ amo_status: 'rejected', status: 'cancelled', cancel_reason: reason, cancelled_at: new Date().toISOString() })
              .eq('id', order.id);
            await batcher.add(orderNotification(userId, { orderId: order.id, type: 'rejected', category: 'limit', label, reason }));
          };
          if (!inst0 || !isInstrumentActive(order.instrument)) { await reject('Instrument is not tradable.'); continue; }
          let inst;
          try { inst = { ...instrumentForExpiry(inst0, order.expiry), lotSize: order.lot_size }; }
          catch { await reject('Contract metadata needs review.'); continue; }
          if (order.expiry < today) { await reject('Contract expired before release.'); continue; }
          const market = await quoteFor(order.instrument);
          if (!market) {
            // Price unavailable at the open: roll to the next check rather than rejecting.
            await admin.from('fno_orders').update({ amo_status: 'parked', release_at: new Date(Date.now() + 5 * 60_000).toISOString() }).eq('id', order.id);
            deferred++;
            continue;
          }

          // Release through the existing order book so funds/margin re-check and marketable fills happen server-side.
          const releasedOrder = { ...order, amo_status: 'released' as const, status: 'pending' as const, trading_day: today };
          const others = activeOrders.filter(o => o.id !== order.id);
          const filled = await fnoFillOrder({ state: accountRow.state, version: accountRow.version }, [...others, releasedOrder], { ...settings, marginPct }, Date.now(),
            s => (s === order.instrument ? market : quotes.get(s) ?? null), {
            commit: async (expected, result) => {
              const response = await admin.rpc('fno_commit_order_account', {
                _user_id: userId, _expected_version: expected, _state: result.account,
                _orders: result.changed, _trades: result.trades, _events: result.events,
              });
              if (response.error) throw new Error(response.error.message);
              return typeof response.data === 'number' ? response.data : null;
            },
          });
          if (filled.conflict || filled.version === null) {
            await admin.from('fno_orders').update({ amo_status: 'parked', status: 'pending' }).eq('id', order.id).eq('amo_status', 'released');
            deferred++;
            continue;
          }
          released++;
          c.records_processed++;
          const event = filled.result.events.find(e => e.orderId === order.id);
          if (event) await batcher.add(orderNotification(userId, event));
          else await batcher.add({
            user_ids: [userId], category: 'price_alert', ignore_daily_cap: true, server_track: true,
            title: `AMO released: ${label}`,
            body: 'Your after-market practice order is now live for this session (virtual).',
            data: { type: 'fno_amo_released', order_id: order.id, dedupe_key: `amo_released:${order.id}:${today}`, url: '/fno?tab=orders', deep_link: '/fno?tab=orders' },
          });
        }
      } catch (e) {
        console.warn('amo-release user deferred', userId, e instanceof Error ? e.message : String(e));
        deferred += orders.length;
      }
    }
    await batcher.flush();
    const details = { released, rejected, deferred, elapsed_ms: Date.now() - started };
    await run.complete(details);
    return json({ ok: true, ...details });
  } catch (e) {
    await run?.fail(e);
    console.error('amo-release failed', e instanceof Error ? e.message : String(e));
    return json({ error: 'AMO release failed; parked orders preserved.' }, 500);
  }
});
