// Scheduled F&O practice settlement (source of truth). Runs after each session close
// and once intraday as catch-up: settles expired positions at the official close of the
// actual last trading day, expires DAY orders, releases locked funds, records trades
// (reason expiry_settlement) and notifies each user. Idempotent and version-checked.
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { adminClient } from '../_shared/edgeGuard.ts';
import { rejectUntrustedJobCaller } from '../_shared/auth/cronGuard.ts';
import { createPushBatcher, must, startJobRun } from '../_shared/notifications/jobRun.ts';
import { loadFnoRuntime } from '../_shared/options/runtime.ts';
import { dailyCloses } from '../_shared/options/quote.ts';
import { settleAccount } from '../_shared/options/settlement.ts';
import { istDate } from '../_shared/options/instruments.ts';
import type { FnoAccount } from '../_shared/options/ledger.ts';
import type { FnoOrder } from '../_shared/options/orders.ts';

const PAGE = 200;
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
const inr = (n: number) => `${n < 0 ? '-' : '+'}₹${Math.abs(n).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  const denied = await rejectUntrustedJobCaller(req, corsHeaders);
  if (denied) return denied;
  let reqBody: { dry_run?: boolean } = {};
  try { reqBody = await req.json(); } catch { /* cron sends {} */ }
  const dryRun = reqBody?.dry_run === true;

  const admin = adminClient();
  await loadFnoRuntime(admin);
  const run = await startJobRun(admin, 'fno-settle-expiries', { dry_run: dryRun });
  const c = run.counters;
  const batcher = createPushBatcher(admin, c, 'fno-settle-expiries');
  const closes = new Map<string, Map<string, number> | null>();
  let settledPositions = 0, conflicts = 0;
  try {
    let after: string | null = null;
    for (;;) {
      const rows = must('fno_settlement_candidates', await admin.rpc('fno_settlement_candidates', { _after: after, _limit: PAGE })) as { user_id: string }[];
      if (!rows.length) break;
      for (const { user_id } of rows) {
        c.records_examined++;
        const acct = must('fno_paper_accounts', await admin.from('fno_paper_accounts').select('state,version').eq('user_id', user_id).single()) as { state: FnoAccount; version: number };
        const orders = must('fno_orders', await admin.from('fno_orders').select('*').eq('user_id', user_id).in('status', ['pending', 'open'])) as FnoOrder[];
        const result = await settleAccount(acct.state, orders, Date.now(), async (inst, ymd) => {
          if (!closes.has(inst.symbol)) { try { closes.set(inst.symbol, await dailyCloses(inst)); } catch { closes.set(inst.symbol, null); } }
          return closes.get(inst.symbol)?.get(ymd) ?? null;
        });
        if (!result.changedAny) continue;
        if (dryRun) { settledPositions += result.settled.length; continue; }
        const { data: v, error } = await admin.rpc('fno_commit_account', { _user_id: user_id, _expected_version: acct.version, _state: result.account, _orders: result.changed, _trades: result.trades });
        if (error) throw new Error(`commit failed: ${error.message}`);
        if (v === null) { conflicts++; continue; } // user acted concurrently; next run retries
        c.records_processed++;
        if (!result.settled.length) continue;
        settledPositions += result.settled.length;
        c.recipients_found++;
        const total = result.settled.reduce((s, x) => s + x.realized, 0);
        const names = [...new Set(result.settled.map(s => s.instrument))].join(', ');
        const day = result.settled[0].expiry;
        const dedupe = `fno_settle:${user_id}:${istDate(Date.now())}`;
        await batcher.add({
          user_ids: [user_id], category: 'price_alert', topic: 'fno_settlement', topic_key: dedupe, ignore_daily_cap: true,
          title: `F&O practice: ${result.settled.length} position${result.settled.length > 1 ? 's' : ''} settled at expiry`,
          body: `${names} (${day}) settled at the official close · realized ${inr(total)} virtual. Margin released.`,
          data: { deep_link: '/fno/market?tab=positions', url: '/fno/market?tab=positions', dedupe_key: dedupe, type: 'fno_settlement' },
        });
      }
      after = rows[rows.length - 1].user_id;
      if (rows.length < PAGE) break;
    }
    await batcher.flush();
    await run.complete({ settled_positions: settledPositions, conflicts, push_calls: batcher.calls });
    return json({ ok: true, dry_run: dryRun, examined: c.records_examined, processed: c.records_processed, settled_positions: settledPositions, conflicts });
  } catch (e) {
    await batcher.flush().catch(() => {});
    await run.fail(e, { settled_positions: settledPositions, conflicts });
    console.error('fno-settle-expiries failed', e);
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});
