// Closed-app order execution. Never accepts a user, symbol, clock, or price from callers.
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { adminClient } from '../_shared/edgeGuard.ts';
import { rejectUntrustedJobCaller } from '../_shared/auth/cronGuard.ts';
import { createPushBatcher, must, startJobRun } from '../_shared/notifications/jobRun.ts';
import { loadFnoRuntime } from '../_shared/options/runtime.ts';
import { findInstrument, isFnoMarketOpen, istDate } from '../_shared/options/instruments.ts';
import { loadQuote, marketOf } from '../_shared/options/quote.ts';
import { canCheckFnoOrders, fnoFillOrder, quoteIsFresh, isOrderMaintenanceMinute, type OrderAccount } from '../_shared/options/orderWorker.ts';
import { orderNotification } from '../_shared/options/orderNotifications.ts';
import type { FnoOrder, OrderEvent } from '../_shared/options/orders.ts';
import type { MarketInputs } from '../_shared/options/chain.ts';
import { effectiveFnoMargin } from '../_shared/tools/margin.ts';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
});

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  const denied = await rejectUntrustedJobCaller(req, corsHeaders);
  if (denied) return denied;
  const admin = adminClient();
  const token = crypto.randomUUID();
  const started = Date.now();
  let claimed = false;
  let run: Awaited<ReturnType<typeof startJobRun>> | null = null;
  try {
    const settings = await loadFnoRuntime(admin, true);
    // Explicit NSE/BSE DB closures, fail closed if calendar cannot be read.
    const holidays = must('trading_holidays', await admin.from('trading_holidays')
      .select('exchange').eq('holiday_date', istDate(started)).eq('is_full_day', true).in('exchange', ['NSE', 'BSE'])) as { exchange: string }[];
    if (holidays.length) return json({ ok: true, skipped: 'trading_holiday' });
    // At exactly the closing minute run maintenance only; no fresh trades at 15:30.
    const closeMinute = isOrderMaintenanceMinute(started);
    if (!isFnoMarketOpen(started) && !closeMinute) return json({ ok: true, skipped: 'market_closed' });
    claimed = must('fno_claim_order_tick', await admin.rpc('fno_claim_order_tick', { _token: token })) === true;
    if (!claimed) return json({ ok: true, skipped: 'overlap' });
    run = await startJobRun(admin, 'fno-check-orders');
    const counters = run.counters;
    const quotes = new Map<string, MarketInputs | null>();
    let conflicts = 0, fills = 0, failedAccounts = 0;
    const quoteFor = async (symbol: string) => {
      if (quotes.has(symbol)) return;
      const inst = findInstrument(symbol);
      if (!inst) { quotes.set(symbol, null); return; }
      try {
        const q = await loadQuote(inst);
        quotes.set(symbol, quoteIsFresh(q.asOf, Date.now()) ? marketOf(q) : null);
      } catch { quotes.set(symbol, null); }
    };
    const config = must('worker cursor', await admin.from('fno_order_worker_config').select('cursor_user_id').eq('id', true).single()) as { cursor_user_id: string | null };
    let after = config.cursor_user_id;
    let more = true;
    while (more && Date.now() - started < 35_000) {
      const users = must('fno_order_candidates', await admin.rpc('fno_order_candidates', { _after: after, _limit: 100 })) as { user_id: string }[];
      if (!users.length) { after = null; break; }
      for (const { user_id } of users) {
        if (Date.now() - started >= 35_000) break;
        counters.records_examined++;
        try {
          const row = must('account', await admin.from('fno_paper_accounts').select('state,version').eq('user_id', user_id).single()) as OrderAccount;
          const orders = must('orders', await admin.from('fno_orders').select('*').eq('user_id', user_id).in('status', ['pending', 'open'])) as FnoOrder[];
          if (canCheckFnoOrders(Date.now(), settings)) await Promise.all([...new Set(orders.map(o => o.instrument))].map(quoteFor));
          const nowMs = Date.now();
          const marginPct = await effectiveFnoMargin(admin, user_id, settings.marginPct);
          const filled = await fnoFillOrder(row, orders, { ...settings, marginPct }, nowMs, s => {
            const market = quotes.get(s);
            return market && quoteIsFresh(market.nowMs, nowMs) ? { ...market, nowMs } : null;
          }, {
            commit: async (expected, result) => {
              const response = await admin.rpc('fno_commit_order_account', {
                _user_id: user_id, _expected_version: expected, _state: result.account,
                _orders: result.changed, _trades: result.trades, _events: result.events,
              });
              if (response.error) throw new Error(response.error.message);
              return typeof response.data === 'number' ? response.data : null;
            },
          });
          if (filled.conflict) conflicts++;
          else if (filled.result.changed.length) {
            counters.records_processed++;
            fills += filled.result.events.filter(e => e.type === 'filled').length;
          }
        } catch (e) { failedAccounts++; console.warn('fno order account deferred', e instanceof Error ? e.message : String(e)); }
        after = user_id;
      }
      const lastUser = users[users.length - 1]?.user_id;
      more = users.length === 100 || after !== lastUser;
      if (!more) after = null;
    }
    must('save cursor', await admin.from('fno_order_worker_config').update({ cursor_user_id: after }).eq('lease_token', token));
    // Durable event outbox: only the lease owner sends; same key survives retries.
    const batcher = createPushBatcher(admin, counters, 'fno-check-orders');
    const events = must('claim events', await admin.rpc('fno_claim_order_events', { _token: token, _limit: 50 })) as {
      event_key: string; user_id: string; event: OrderEvent; attempts: number;
    }[];
    for (const event of events) {
      counters.recipients_found++;
      await batcher.add(orderNotification(event.user_id, event.event), async (ok, response) => {
        const delivered = ok && !(response?.failed > 0);
        must('finish event', await admin.from('fno_order_events').update({
          status: delivered ? 'sent' : event.attempts >= 3 ? 'failed' : 'pending',
          completed_at: delivered ? new Date().toISOString() : null,
          last_error: delivered ? null : 'Push delivery failed; bounded retry',
        }).eq('event_key', event.event_key).eq('claim_token', token));
      });
    }
    await batcher.flush();
    const details = { fills, conflicts, failed_accounts: failedAccounts, quote_symbols: quotes.size,
      unavailable_symbols: [...quotes.values()].filter(q => q === null).length, elapsed_ms: Date.now() - started };
    if (failedAccounts) await run.fail(new Error('Some accounts were deferred'), details);
    else await run.complete(details);
    return json({ ok: failedAccounts === 0, ...details });
  } catch (e) {
    await run?.fail(e);
    console.error('fno-check-orders failed', e instanceof Error ? e.message : String(e));
    return json({ error: 'F&O order checking failed; existing orders preserved.' }, 500);
  } finally {
    if (claimed) await admin.rpc('fno_release_order_tick', { _token: token });
  }
});