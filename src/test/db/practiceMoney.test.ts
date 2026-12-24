// Closing shorts, reserved cash, the profit of shorts and the waiting time of scheduled jobs:
// the live database functions plus the migrations of 24 December 2026 on a throwaway Postgres.
// Skipped unless THROWAWAY_PG_DIR is set, see throwawayPostgres.ts.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { applyMarketBuy, applyMarketSell } from '@/lib/localDb/portfolioMath';
import { calculateCharges } from '@/lib/tradingCharges';
import type { LocalPaperPosition, LocalPortfolioBalance } from '@/lib/localDb/schema';
import { startPostgres, THROWAWAY_PG_DIR, type Client, type ThrowawayPostgres } from './throwawayPostgres';

const file = (path: string) => readFileSync(path, 'utf8').replace(/\r\n/g, '\n');
const migration = (name: string) => file(`supabase/migrations/${name}.sql`);
const JOB = `select net.http_post(
  url:='https://example.invalid/functions/v1/sip-cron',
  headers:=jsonb_build_object('Authorization', concat('Bearer ', public.get_cron_secret())),
  body:=concat('{"time": "', now(), '"}')::jsonb`;

describe.skipIf(!THROWAWAY_PG_DIR)('practice money on a throwaway Postgres', () => {
  let server: ThrowawayPostgres;
  let old: Client; // the functions that are live today
  let db: Client;  // the same after the migrations

  const user = async (client: Client, cash = 100_000, locked = 0) => {
    const id = randomUUID();
    await client.query('insert into auth.users (id) values ($1)', [id]);
    await client.query(`insert into portfolio_balance (user_id, market, balance, initial_balance, locked_balance) values ($1, 'stock', $2, $2, $3)`, [id, cash, locked]);
    return id;
  };
  const pool = async (id: string, client = db) =>
    (await client.query(`select balance, locked_balance as locked from portfolio_balance where user_id = $1`, [id])).rows[0] as { balance: number; locked: number };
  const positions = async (id: string, client = db) =>
    (await client.query('select side, quantity, entry_price, collateral, borrowed_notional from paper_positions where user_id = $1 order by created_at, id', [id])).rows;
  type Options = { client?: Client; charges?: number; product?: string; release?: number; trade?: string; symbol?: string };
  const buy = async (id: string, price: number, quantity: number, { client = db, charges = 0, product = 'delivery', release = 0, trade = randomUUID(), symbol = 'TCS' }: Options = {}) =>
    (await client.query(`select pt_market_buy_v2($1, 'stock', $2, $3, $4, $5, '{}', 'INR', $6, $7, $8, $9) as r`, [id, symbol, price, quantity, charges, trade, randomUUID(), release, product])).rows[0].r;
  const sell = async (id: string, price: number, quantity: number, { client = db, charges = 0, product = 'intraday', trade = randomUUID(), symbol = 'TCS' }: Options = {}) =>
    (await client.query(`select pt_market_sell_v2($1, 'stock', $2, null, $3, $4, $5, '{}', $6, $7) as r`, [id, symbol, price, quantity, charges, trade, product])).rows[0].r;

  beforeAll(async () => {
    server = await startPostgres();
    const admin = await server.connect();
    const prepare = async (name: string) => {
      await admin.query(`create database ${name}`);
      const client = await server.connect(name);
      await client.query(file('src/test/db/fnoLiveDefinitions.sql'));
      await client.query(file('src/test/db/practiceMoneyLiveDefinitions.sql'));
      await client.query(`set test.role = 'service_role'`);
      await client.query('insert into cron.job (jobname, schedule, command) values ($1, $2, $3), ($4, $2, $5), ($6, $2, $7), ($8, $2, $9), ($10, $2, $11)', [
        'plain', '*/5 * * * *', `${JOB}\n);\n`, 'named', `${JOB}\n) as request_id;`, 'has-timeout', `${JOB}, timeout_milliseconds := 30000);`,
        'sql-only', 'select public.cleanup();', 'two-steps', `delete from auth.users; ${JOB});`,
      ]);
      return client;
    };
    old = await prepare('live');
    db = await prepare('repaired');
    for (const name of ['20261224121000_fno_shared_cash', '20261224130000_short_cover_cash', '20261224140000_reserved_cash_and_short_pnl', '20261224150000_job_http_timeout']) {
      await db.query(migration(name));
      await db.query(migration(name)); // safe to run twice
    }
  }, 60_000);
  afterAll(async () => { await server?.stop(); }, 30_000);

  describe('closing a short', () => {
    it('shows the bug with the function that is live today', async () => {
      const id = await user(old);
      await sell(id, 1_000, 10, { client: old });
      await buy(id, 1_000, 10, { client: old });
      expect((await pool(id, old)).balance).toBe(100_000 - 7_500); // sold and bought back at the same price
    });

    it.each([['at a profit', 900, 1_000], ['at a loss', 1_100, -1_000], ['at the same price', 1_000, 0]])('%s changes the cash by the profit or loss and the charges', async (_name, price, profit) => {
      const id = await user(db);
      await sell(id, 1_000, 10, { charges: 7 });
      expect(await pool(id)).toEqual({ balance: 99_993, locked: 2_500 });
      const r = await buy(id, price, 10, { charges: 5 });
      expect(r).toMatchObject({ result: 'success', cover_qty: 10, cover_pnl: profit, cover_margin_released: 2_500, net_amount: price * 10 + 5 });
      expect(await pool(id)).toEqual({ balance: 99_988 + profit, locked: 0 });
      expect(await positions(id)).toEqual([]);
      const { rows } = await db.query(`select pnl, net_amount from paper_trades where user_id = $1 and side = 'buy'`, [id]);
      expect(rows).toEqual([{ pnl: profit, net_amount: price * 10 + 5 }]);
    });

    it('in part keeps the margin of the rest', async () => {
      const id = await user(db);
      await sell(id, 1_000, 10);
      await buy(id, 900, 4);
      expect(await pool(id)).toEqual({ balance: 100_400, locked: 1_500 });
      expect(await positions(id)).toEqual([{ side: 'short', quantity: 6, entry_price: 1_000, collateral: 1_500, borrowed_notional: 0 }]);
      await buy(id, 900, 6);
      expect(await pool(id)).toEqual({ balance: 101_000, locked: 0 });
    });

    it.each([['delivery', 1], ['intraday', 5]])('and buying more (%s) pays only for the new shares', async (product, leverage) => {
      const id = await user(db);
      await sell(id, 1_000, 10);
      const r = await buy(id, 900, 30, { product });
      expect(r.net_amount).toBeCloseTo(9_000 + 18_000 / leverage, 6);
      expect(await pool(id)).toEqual({ balance: 101_000 - 18_000 / leverage, locked: 0 });
      expect(await positions(id)).toEqual([{ side: 'long', quantity: 20, entry_price: 900, collateral: 18_000 / leverage, borrowed_notional: 18_000 - 18_000 / leverage }]);
    });

    it('takes several shorts in the order they were opened', async () => {
      const id = await user(db);
      for (const [price, minute] of [[1_000, 1], [1_100, 2], [1_200, 3]]) {
        await db.query(`insert into paper_positions (user_id, symbol, side, entry_price, quantity, current_price, collateral, created_at) values ($1, 'TCS', 'short', $2, 10, $2, $2 * 2.5, timestamptz '2026-12-24 10:00+05:30' + make_interval(mins => $3))`, [id, price, minute]);
      }
      await db.query('update portfolio_balance set locked_balance = 8250 where user_id = $1', [id]);
      const r = await buy(id, 1_000, 15);
      expect(r).toMatchObject({ cover_qty: 15, cover_pnl: 500, cover_margin_released: 2_500 + 1_375 });
      expect(await pool(id)).toEqual({ balance: 100_500, locked: 4_375 });
      expect((await positions(id)).map(p => [p.entry_price, p.quantity, p.collateral])).toEqual([[1_100, 5, 1_375], [1_200, 10, 3_000]]);
    });

    it('works while the cash is reserved and when the loss is larger than the cash', async () => {
      const reserved = await user(db, 12_500, 10_000);
      await sell(reserved, 1_000, 10);
      expect((await buy(reserved, 1_000, 10)).result).toBe('success');
      expect(await pool(reserved)).toEqual({ balance: 12_500, locked: 10_000 });
      const loss = await user(db, 2_500);
      await sell(loss, 1_000, 10);
      expect((await buy(loss, 1_400, 10)).result).toBe('success');
      expect(await pool(loss)).toEqual({ balance: -1_500, locked: 0 });
    });

    it('new shares need free cash: margin and profit of the short count, its loss too', async () => {
      const id = await user(db, 2_600);
      await sell(id, 1_000, 10);
      expect(await buy(id, 900, 15)).toEqual({ error: 'insufficient_balance', required: 3_500, available: 2_600 });
      expect(await buy(id, 1_100, 12)).toEqual({ error: 'insufficient_balance', required: 3_200, available: 2_600 });
      expect(await positions(id)).toHaveLength(1); // a refused order changes nothing
      expect(await pool(id)).toEqual({ balance: 2_600, locked: 2_500 });
      expect((await buy(id, 900, 14)).result).toBe('success');
      expect(await pool(id)).toEqual({ balance: 0, locked: 0 });
    });

    it('through a waiting order gives back what the order held; a repeated trade changes nothing', async () => {
      const id = await user(db);
      await sell(id, 1_000, 10);
      await db.query('update portfolio_balance set locked_balance = locked_balance + 9500 where user_id = $1', [id]);
      const trade = randomUUID();
      await buy(id, 950, 10, { release: 9_500, trade });
      expect(await pool(id)).toEqual({ balance: 100_500, locked: 0 });
      expect((await buy(id, 950, 10, { release: 9_500, trade })).result).toBe('duplicate');
      expect(await pool(id)).toEqual({ balance: 100_500, locked: 0 });
    });

    it('leaves plain buys as they were', async () => {
      for (const [quantity, product, charges] of [[10, 'delivery', 12.5], [40, 'intraday', 3], [150, 'delivery', 0]] as const) {
        const [a, b] = [await user(old), await user(db)];
        const [before, after] = [await buy(a, 1_000, quantity, { client: old, product, charges }), await buy(b, 1_000, quantity, { product, charges })];
        for (const r of [before, after]) { delete r.trade_id; delete r.position_id; }
        expect(after).toEqual(before);
        expect(await positions(b)).toEqual(await positions(a, old));
      }
    });
  });

  it('only an intraday sale opens a short', async () => {
    const today = await user(old);
    expect((await sell(today, 1_000, 10, { client: old, product: 'delivery' })).short_qty).toBe(10); // the bug

    const id = await user(db);
    expect(await sell(id, 1_000, 10, { product: 'delivery' })).toEqual({ error: 'insufficient_quantity', held: 0 });
    await buy(id, 1_000, 10);
    expect(await sell(id, 1_000, 11, { product: 'delivery' })).toEqual({ error: 'insufficient_quantity', held: 10 });
    const trade = randomUUID();
    expect((await sell(id, 1_000, 10, { product: 'delivery', trade })).result).toBe('success');
    expect((await sell(id, 1_000, 10, { product: 'delivery', trade })).result).toBe('duplicate'); // a retry of the same order
    expect(await pool(id)).toEqual({ balance: 100_000, locked: 0 });
    expect((await sell(id, 1_000, 10)).short_qty).toBe(10);
  });

  it('a limit order can only sell owned shares', async () => {
    const place = async (client: Client, id: string, quantity: number, ...more: string[]) => {
      await client.query(`set test.role = 'authenticated'; set test.uid = '${id}'`);
      try {
        return (await client.query(`select place_limit_sell_order($1, 'TCS', 'TCS.NS', 'TCS', 1200, $2${more.map(v => `, ${v}`).join('')}) as r`, [id, quantity])).rows[0].r;
      } finally { await client.query(`set test.role = 'service_role'; set test.uid = ''`); }
    };
    const newer = [`'DAY'::text`, 'false', 'null::timestamptz', 'null::timestamptz'];
    const today = await user(old);
    await sell(today, 1_000, 10, { client: old });
    expect((await place(old, today, 5, ...newer)).error).toBeUndefined(); // the bug

    const id = await user(db);
    await sell(id, 1_000, 10);
    expect(await place(db, id, 5, ...newer)).toMatchObject({ error: 'insufficient_quantity' });
    await buy(id, 1_000, 5, { symbol: 'INFY' });
    await db.query(`insert into paper_positions (user_id, symbol, side, entry_price, quantity) values ($1, 'TCS', 'long', 1000, 4)`, [id]);
    expect(await place(db, id, 5, ...newer)).toMatchObject({ error: 'insufficient_quantity' });
    expect((await place(db, id, 4, ...newer)).error).toBeUndefined();
    const { rows } = await db.query(`select count(*)::int as n from pg_proc where proname = 'place_limit_sell_order' and prosrc like '%side = ''long''%'`);
    expect(rows).toEqual([{ n: 2 }]);
  });

  it('the device and the server agree on every order', async () => {
    let seed = 20261224;
    const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    const id = await user(db, 1_000_000);
    let balance: LocalPortfolioBalance = { user_id: id, market: 'stock', balance: 1_000_000, locked_balance: 0, initial_balance: 1_000_000, updated_at: '' };
    let held: LocalPaperPosition[] = [];
    const seen = { success: 0, refused: 0, covered: 0, shorted: 0 };
    for (let i = 0; i < 300; i++) {
      const net = held.reduce((sum, p) => sum + (p.side === 'short' ? -p.quantity : p.quantity), 0);
      const side = random() < (net > 0 ? 0.25 : 0.75) ? 'buy' as const : 'sell' as const; // swings between long and short
      const order = { price: 800 + Math.round(random() * 400), quantity: 1 + Math.floor(random() * 400), product: random() < 0.6 ? 'intraday' as const : 'delivery' as const };
      const input = { user_id: id, market: 'stock' as const, symbol: 'TCS', currency: 'INR' as const, trade_id: `t${i}`, balance, positions: held, ...order };
      let local: ReturnType<typeof applyMarketBuy> | null = null;
      try { local = side === 'buy' ? applyMarketBuy({ ...input, position_id: `p${i}` }) : applyMarketSell({ ...input, position_id: null }); } catch { /* refused */ }
      const options = { product: order.product, charges: calculateCharges({ market: 'in_stock', notional: order.price * order.quantity, side, product: order.product }).total };
      const remote = side === 'buy' ? await buy(id, order.price, order.quantity, options) : await sell(id, order.price, order.quantity, options);
      expect([i, !!local], JSON.stringify(remote)).toEqual([i, remote.result === 'success']);
      if (!local) { seen.refused++; continue; }
      const gone = new Set([...local.mutations.positions_delete, ...local.mutations.positions_upsert.map(p => p.id)]);
      // Each new row a second later, so that "oldest first" does not depend on the speed of the test.
      const stamp = (p: LocalPaperPosition) => (held.some(h => h.id === p.id) ? p : { ...p, created_at: new Date(Date.UTC(2026, 0, 1) + i * 1_000).toISOString() });
      held = [...held.filter(p => !gone.has(p.id)), ...local.mutations.positions_upsert.map(stamp)];
      balance = local.balance;
      const now = await pool(id);
      expect(Math.abs(now.balance - balance.balance), `cash after order ${i}`).toBeLessThan(0.02 * (i + 1));
      expect(Math.abs(now.locked - balance.locked_balance), `reserved after order ${i}`).toBeLessThan(0.02 * (i + 1));
      const serverPnl = side === 'buy' ? (remote.cover_qty ? remote.cover_pnl : null) : remote.short_qty === order.quantity ? null : remote.pnl;
      expect(serverPnl === null, `profit shown on order ${i}`).toBe(local.pnl === null);
      expect(Math.abs((serverPnl ?? 0) - (local.pnl ?? 0)), `profit of order ${i}`).toBeLessThan(0.1);
      seen.success++;
      if (local.cover_qty) seen.covered++;
      if (local.short_qty) seen.shorted++;
    }
    expect(Math.min(...Object.values(seen)), JSON.stringify(seen)).toBeGreaterThan(20);
  });

  describe('SIP purchases', () => {
    const run = async (client: Client, id: string, amount: number, withTarget: boolean) => {
      const plan = randomUUID();
      await client.query('insert into sip_plans (id, user_id) values ($1, $2)', [plan, id]);
      const last = withTarget ? `current_date, 'test'::text` : `'test'::text`; // two versions of the function exist
      const { rows } = await client.query(`select execute_sip_allocation($1, $2, 'stock', 'TCS', 'stock', $3::numeric, 100::numeric, $3::numeric / 100, $4, now(), ${last}) as r`, [plan, id, amount, randomUUID()]);
      return rows[0].r;
    };

    it('shows the bug: today a SIP spends money that is held for an order', async () => {
      const id = await user(old, 10_000, 8_000);
      expect((await run(old, id, 5_000, true)).result).toBe('success');
      expect(await pool(id, old)).toEqual({ balance: 5_000, locked: 8_000 });
    });

    it.each([true, false])('leaves reserved cash alone (newer version: %s)', async (withTarget) => {
      const id = await user(db, 10_000, 8_000);
      expect(await run(db, id, 5_000, withTarget)).toMatchObject({ result: 'failed', reason: 'Insufficient balance' });
      expect(await pool(id)).toEqual({ balance: 10_000, locked: 8_000 });
      const { rows } = await db.query('select status, metadata from sip_transactions where user_id = $1', [id]);
      expect(rows).toMatchObject([{ status: 'failed', metadata: { available_balance: 2_000 } }]);
      expect((await run(db, id, 2_000, withTarget)).result).toBe('success');
      expect(await pool(id)).toEqual({ balance: 8_000, locked: 8_000 });
    });
  });

  describe('profit of an open short', () => {
    const account = async (client: Client) => {
      const id = await user(client);
      await client.query(`insert into paper_positions (user_id, symbol, side, entry_price, quantity, current_price) values ($1, 'TCS', 'short', 1000, 10, 900), ($1, 'INFY', 'long', 500, 10, 520)`, [id]);
      return id;
    };
    const numbers = async (client: Client, id: string) => {
      const boards = (await client.query('select admin_trading_leaderboards() as r')).rows[0].r;
      const stats = (await client.query('select admin_user_detail($1) as r', [id])).rows[0].r.stats;
      const { pos_native } = (await client.query('select pos_native from milestone_portfolio_candidates(null, 1000) where user_id = $1', [id])).rows[0];
      const row = [...boards.top_profit, ...boards.top_loss].find((r: { user_id: string }) => r.user_id === id);
      return { board: row?.total_pnl, unrealized: stats.unrealized_pnl, total: stats.total_pnl, owned: pos_native };
    };

    it('counts as a gain when the price fell', async () => {
      expect(await numbers(old, await account(old))).toEqual({ board: -800, unrealized: -800, total: -800, owned: 9_000 + 5_200 }); // the bug
      expect(await numbers(db, await account(db))).toEqual({ board: 1_200, unrealized: 1_200, total: 1_200, owned: 1_000 + 5_200 });
    });
  });

  describe('scheduled jobs', () => {
    const command = async (name: string, client = db) => (await client.query('select command, schedule, active from cron.job where jobname = $1', [name])).rows[0];

    it('get a waiting time, nothing else changes', async () => {
      const timeout = ',\n    timeout_milliseconds := 55000\n  ) ';
      expect(await command('plain')).toEqual({ command: `${JOB}${timeout};`, schedule: '*/5 * * * *', active: true });
      expect((await command('named')).command).toBe(`${JOB}${timeout}as request_id;`);
      for (const name of ['has-timeout', 'sql-only', 'two-steps']) expect(await command(name)).toEqual(await command(name, old));
      await expect(db.query((await command('plain')).command)).rejects.toThrow('a test must not call net.http_post'); // valid text
    });

    it('so do the functions that send the email queue', async () => {
      const { rows } = await db.query(`select prosrc from pg_proc where proname in ('email_queue_dispatch', 'email_queue_wake')`);
      expect(rows).toHaveLength(2);
      for (const { prosrc } of rows) expect(prosrc.match(/timeout_milliseconds := 55000/g)).toHaveLength(1);
    });
  });

  it('a migration stops when the live function is a different one', async () => {
    const id = randomUUID().slice(0, 8);
    const admin = await server.connect();
    await admin.query(`create database other_${id}`);
    const other = await server.connect(`other_${id}`);
    await other.query(file('src/test/db/fnoLiveDefinitions.sql'));
    await other.query(file('src/test/db/practiceMoneyLiveDefinitions.sql'));
    await other.query(`create or replace function admin_trading_leaderboards() returns jsonb language sql as $$ select '{}'::jsonb $$;
      create or replace function pt_market_buy(_user_id uuid, _market text, _symbol text, _price numeric, _quantity numeric, _charges numeric, _breakdown jsonb, _currency text, _trade_id uuid, _position_id uuid, _release_order_amount numeric default 0) returns jsonb language sql as $$ select '{}'::jsonb $$;`);
    await expect(other.query(migration('20261224130000_short_cover_cash'))).rejects.toThrow('Nothing was changed');
    await expect(other.query(migration('20261224140000_reserved_cash_and_short_pnl'))).rejects.toThrow('Nothing was changed');
    const { rows } = await other.query(`select count(*)::int as n from pg_proc where proname = 'execute_sip_allocation' and prosrc like '%COALESCE(_balance.locked_balance, 0) < _amount%'`);
    expect(rows).toEqual([{ n: 0 }]);
  });
});
