// Cash shared by stocks, crypto and F&O: the live database functions plus the migration on a
// throwaway Postgres, driven by the same TypeScript that the edge functions run.
// Skipped unless THROWAWAY_PG_DIR is set, see throwawayPostgres.ts.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { commitFnoAccount, loadFnoAccount, resetFnoAccount, type AccountDb, type StoredFnoAccount } from '../../../supabase/functions/_shared/options/accountStore';
import { findInstrument } from '../../../supabase/functions/_shared/options/instruments';
import { availableCash, closeFnoPosition, createFnoAccount, openFnoPosition, type FnoAccount } from '../../../supabase/functions/_shared/options/ledger';
import { afterPositionsClosed, cancelOrder, placeLimitOrder } from '../../../supabase/functions/_shared/options/orders';
import { fnoFillOrder } from '../../../supabase/functions/_shared/options/orderWorker';
import { DEFAULT_FNO_SETTINGS } from '../../../supabase/functions/_shared/options/settings';
import type { LegSpec } from '../../../supabase/functions/_shared/options/strategy';
import { startPostgres, THROWAWAY_PG_DIR, type Client, type ThrowawayPostgres } from './throwawayPostgres';

const CRORE = 10_000_000;
const file = (path: string) => readFileSync(path, 'utf8').replace(/\r\n/g, '\n');
const fixture = () => file('src/test/db/fnoLiveDefinitions.sql');
const migration = () => file('supabase/migrations/20261224120000_fno_shared_cash.sql');

const inst = findInstrument('NIFTY')!;
const now = Date.parse('2026-11-03T10:00:00+05:30');
const expiry = '2026-11-17';
const market = { spot: 24_000, iv: 0.14, prevClose: null, nowMs: now };
const CALL: LegSpec = { kind: 'option', optionType: 'CE', strike: 24_000, side: 'buy', lots: 1 };
const open = (a: FnoAccount, price: number, leg: LegSpec = CALL, id = randomUUID()) =>
  openFnoPosition(a, { id, inst, expiry, legs: [{ ...leg, id: randomUUID(), entryPrice: price }], market });
const close = (a: FnoAccount, price: number, id = a.positions[0].id) => {
  const next = closeFnoPosition(a, id, [price], 'square_off', now);
  return afterPositionsClosed(next, [], [next.history[0]], now);
};

describe.skipIf(!THROWAWAY_PG_DIR)('shared practice cash on a throwaway Postgres', () => {
  let server: ThrowawayPostgres;
  let db: Client;

  const rpcOn = (client: Client) => async (name: string, args: Record<string, unknown>) => {
    const keys = Object.keys(args);
    const values = keys.map(k => (args[k] !== null && typeof args[k] === 'object' ? JSON.stringify(args[k]) : args[k]));
    try {
      const { rows } = await client.query(`select public.${name}(${keys.map((k, i) => `${k} => $${i + 1}`).join(', ')}) as r`, values);
      return { data: rows[0].r, error: null };
    } catch (e) { return { data: null, error: { code: (e as { code: string }).code === '42883' ? 'PGRST202' : (e as { code: string }).code, message: (e as Error).message } }; }
  };
  const api = (client: Client): AccountDb => ({ rpc: rpcOn(client), from: () => { throw new Error('direct table access'); } });
  const connect = async (database: string) => {
    const client = await server.connect(database);
    await client.query(`set test.role = 'service_role'`);
    return client;
  };
  const user = async (client = db, fno = true) => {
    const id = randomUUID();
    await client.query('insert into auth.users values ($1)', [id]);
    await client.query(`insert into portfolio_balance (user_id, market, balance, initial_balance) values ($1, 'stock', $2, $2)`, [id, CRORE]);
    if (fno) await client.query('insert into fno_paper_accounts (user_id, initial_cash, state) values ($1, $2, $3)', [id, CRORE, JSON.stringify(createFnoAccount(CRORE))]);
    return id;
  };
  const pool = async (id: string, client = db) =>
    (await client.query(`select balance, locked_balance as locked from portfolio_balance where user_id = $1 and market = 'stock'`, [id])).rows[0] as { balance: number; locked: number };
  const buy = async (id: string, price: number, quantity: number, client = db, symbol = 'TCS') =>
    (await rpcOn(client)('pt_market_buy', { _user_id: id, _market: 'stock', _symbol: symbol, _price: price, _quantity: quantity, _charges: 0, _breakdown: {}, _currency: 'INR', _trade_id: randomUUID(), _position_id: randomUUID(), _release_order_amount: 0 })).data;
  const sell = async (id: string, price: number, quantity: number, client = db, symbol = 'TCS') => {
    const r = await rpcOn(client)('pt_market_sell', { _user_id: id, _market: 'stock', _symbol: symbol, _position_id: null, _price: price, _quantity: quantity, _charges: 0, _breakdown: {}, _trade_id: randomUUID() });
    if (r.error) throw new Error(r.error.message);
    return r.data;
  };
  const load = async (id: string, client = db) => (await loadFnoAccount(api(client), id))!;
  const save = (id: string, from: StoredFnoAccount, result: Parameters<typeof commitFnoAccount>[3], client = db) => commitFnoAccount(api(client), id, from, result);
  const asUser = async (id: string, sql: string, values: unknown[] = []) => {
    await db.query(`set test.role = 'authenticated'; set test.uid = '${id}'`);
    try { return (await db.query(sql, values)).rows[0]?.r; } finally { await db.query(`set test.role = 'service_role'; set test.uid = ''`); }
  };
  const limitBuy = async (id: string, price: number, quantity: number) =>
    asUser(id, `select place_limit_buy_order($1, 'INFY', 'INFY.NS', 'Infosys', $2, $3, 'DAY', false, null, null) as r`, [id, price, quantity]);

  beforeAll(async () => {
    server = await startPostgres();
    const admin = await server.connect();
    await admin.query('create database template_live');
    const template = await server.connect('template_live');
    await template.query(fixture());
    await template.end(); // a database with open connections cannot be copied
    await admin.query('create database live template template_live');
    await admin.query('create database shared template template_live');
    db = await connect('shared');
    await db.query(migration());
    await db.query(migration()); // safe to run twice
  }, 60_000);
  afterAll(async () => { await server?.stop(); }, 30_000);

  it('shows the bug with the functions that are live today', async () => {
    const old = await connect('live');
    const id = await user(old);
    await buy(id, 1_000, 1_000, old);                                       // shares for ₹10 lakh
    expect((await pool(id, old)).balance).toBe(9_000_000);
    const state = open(createFnoAccount(CRORE), 100);
    await rpcOn(old)('fno_commit_account', { _user_id: id, _expected_version: 0, _state: state });
    expect((await pool(id, old)).balance).toBe(state.cash);                 // the ₹10 lakh are back
    expect(state.cash).toBeGreaterThan(9_900_000);
  });

  it('stock buy, then F&O trade: both stay in the cash', async () => {
    const id = await user();
    await buy(id, 1_000, 1_000);
    const from = await load(id);
    expect(from.state.cash).toBe(9_000_000);
    const opened = open(from.state, 100);
    const spent = from.state.cash - opened.cash;
    expect(spent).toBeGreaterThan(100 * inst.lotSize);
    expect(await save(id, from, { account: opened })).not.toBeNull();
    expect((await pool(id)).balance).toBeCloseTo(9_000_000 - spent, 2);
    expect((await load(id)).state.cash).toBeCloseTo(9_000_000 - spent, 2);
  });

  it('F&O trade, then stock sell, then F&O close: every step counts once', async () => {
    const id = await user();
    await buy(id, 1_000, 1_000);
    let from = await load(id);
    from = (await save(id, from, { account: open(from.state, 100) }))!;
    const afterOpen = from.state.cash;
    await sell(id, 1_100, 1_000);                                           // ₹11 lakh come in
    expect((await pool(id)).balance).toBeCloseTo(afterOpen + 1_100_000, 2);

    from = await load(id);
    const done = close(from.state, 150);
    expect(await save(id, from, done)).not.toBeNull();
    const realized = done.account.history[0].realized;
    expect((await pool(id)).balance).toBeCloseTo(CRORE + 100_000 + realized, 1);
    expect((await load(id)).netCash).toBeCloseTo(realized, 1);
    expect((await db.query('select realized from paper_fno_trades where user_id = $1', [id])).rows).toEqual([{ realized }]);
  });

  it('several commits from one request keep counting from the last saved state', async () => {
    const id = await user();
    let from = await load(id);
    from = (await save(id, from, { account: open(from.state, 100) }))!;
    from = (await save(id, from, { account: open(from.state, 120) }))!;
    expect((await pool(id)).balance).toBeCloseTo(from.state.cash, 2);
    expect(from.version).toBe(2);
  });

  it('blocked margin, stock orders and shorts are reserved side by side', async () => {
    const id = await user();
    const order = await limitBuy(id, 1_000, 500);                           // ₹5 lakh wait
    await sell(id, 2_000, 200, db, 'SBIN');                                 // short, 25% of ₹4 lakh
    let from = await load(id);
    expect(from.state.cash).toBe(CRORE - 600_000);

    const future: LegSpec = { kind: 'future', side: 'sell', lots: 2 };
    from = (await save(id, from, { account: open(from.state, 24_000, future) }))!;
    const margin = from.state.blocked;
    expect(margin).toBeGreaterThan(300_000);
    expect((await pool(id)).locked).toBeCloseTo(600_000 + margin, 2);

    // The app asks for this on loading. It used to drop the F&O margin and the short.
    const resync = await asUser(id, 'select pt_resync_locked_balance() as r');
    expect(resync.locked_balance).toBeCloseTo(600_000 + margin, 2);

    // Nobody can spend what another market has reserved.
    const free = (await pool(id)).balance - (await pool(id)).locked;
    expect((await buy(id, free + 1, 1)).error).toBe('insufficient_balance');
    expect(availableCash((await load(id)).state)).toBeCloseTo(free, 2);

    await asUser(id, 'select cancel_limit_order($1, $2) as r', [id, order.order_id]);
    expect((await pool(id)).locked).toBeCloseTo(100_000 + margin, 2);

    from = await load(id);
    expect(await save(id, from, close(from.state, 24_000))).not.toBeNull();
    expect((await pool(id)).locked).toBeCloseTo(100_000, 2);                 // only the short is left
  });

  it('an F&O limit order locks, fills through the worker and leaves its records', async () => {
    const id = await user();
    await limitBuy(id, 1_000, 100);
    const stockLock = (await pool(id)).locked;
    const from = await load(id);
    const at = (spot: number, nowMs: number) => ({ spot, iv: 0.14, prevClose: null, nowMs });
    const placed = placeLimitOrder(from.state, [], { id: randomUUID(), inst, expiry, leg: CALL, limitPrice: 250, timeInForce: 'DAY', market: at(24_000, now) }, { nowMs: now, market: () => at(24_000, now) });
    expect(placed.orders[0].status).toBe('open');
    const resting = (await save(id, from, placed))!;
    expect((await pool(id)).balance).toBe(CRORE);
    expect((await pool(id)).locked).toBeCloseTo(stockLock + placed.orders[0].locked_amount, 2);

    await buy(id, 1_000, 1_000);
    const later = now + 60_000;
    const fresh = await load(id);
    expect(fresh.version).toBe(resting.version);
    const filled = await fnoFillOrder(fresh, placed.orders, DEFAULT_FNO_SETTINGS, later, () => at(23_300, later), {
      commit: async (_expected, result) => (await save(id, fresh, result))?.version ?? null,
    });
    expect(filled.conflict).toBe(false);
    expect(filled.result.orders[0].status).toBe('filled');
    const p = await pool(id);
    expect(p.balance - stockLock).toBeCloseTo(filled.result.account.cash, 2); // F&O does not see reserved money
    expect(p.balance).toBeLessThan(9_000_000);
    expect(p.locked).toBeCloseTo(stockLock, 2);
    expect((await db.query('select qty from executions where user_id = $1', [id])).rows).toEqual([{ qty: 1 }]);
    expect((await db.query(`select status, filled_qty from fno_orders where user_id = $1`, [id])).rows).toEqual([{ status: 'filled', filled_qty: 1 }]);
  });

  it('cancelling an F&O order frees only its own lock', async () => {
    const id = await user();
    await limitBuy(id, 1_000, 100);
    const from = await load(id);
    const placed = placeLimitOrder(from.state, [], { id: randomUUID(), inst, expiry, leg: CALL, limitPrice: 250, timeInForce: 'DAY', market }, { nowMs: now, market: () => market });
    const resting = (await save(id, from, placed))!;
    await save(id, resting, cancelOrder(resting.state, placed.orders, placed.orders[0].id, now));
    expect(await pool(id)).toEqual({ balance: CRORE, locked: 100_000 });
  });

  describe('two at once', () => {
    it('an F&O commit waits for a stock trade that is still running and adds to it', async () => {
      const id = await user();
      const other = await connect('shared');
      const from = await load(id);
      const opened = open(from.state, 100);
      await other.query('begin');
      await buy(id, 1_000, 1_000, other);
      let done = false;
      const commit = save(id, from, { account: opened }).then(r => { done = true; return r; });
      await new Promise(r => setTimeout(r, 300));
      expect(done).toBe(false);
      await other.query('commit');
      expect(await commit).not.toBeNull();
      expect((await pool(id)).balance).toBeCloseTo(9_000_000 - (CRORE - opened.cash), 2);
    });

    it('money that a stock trade took in the meantime cannot be used again', async () => {
      const id = await user();
      const from = await load(id);
      const opened = open(from.state, 100);
      await buy(id, 9_999_000, 1);
      expect(await save(id, from, { account: opened })).toBeNull();         // "changed, load again"
      expect((await pool(id)).balance).toBe(1_000);
      const again = await load(id);
      expect(again.version).toBe(0);
      expect(() => open(again.state, 100)).toThrow('Not enough virtual funds');
    });

    it('of two F&O trades from the same version only one is saved', async () => {
      const id = await user();
      const other = await connect('shared');
      const [a, b] = await Promise.all([load(id), load(id, other)]);
      const results = await Promise.all([save(id, a, { account: open(a.state, 100) }), save(id, b, { account: open(b.state, 100) }, other)]);
      expect(results.filter(Boolean)).toHaveLength(1);
      expect((await pool(id)).balance).toBeCloseTo(open(a.state, 100).cash, 2);
    });

    it('a loss is settled even when other trades used the cash', async () => {
      const id = await user();
      let from = await load(id);
      from = (await save(id, from, { account: open(from.state, 100, { kind: 'option', optionType: 'CE', strike: 24_000, side: 'sell', lots: 5 }) }))!;
      const free = availableCash(from.state);
      await buy(id, Math.floor(free) - 10, 1);
      // Read before the stock trade: refused once. Fresh figures always get through.
      expect(await save(id, from, close(from.state, 5_000))).toBeNull();
      const fresh = await load(id);
      const done = close(fresh.state, 5_000);
      expect(done.account.cash).toBeLessThan(0);
      expect(await save(id, fresh, done)).not.toBeNull();
      expect((await pool(id)).balance).toBeCloseTo(done.account.cash, 2);
      expect((await pool(id)).locked).toBe(0);
    });

    it('many parallel stock and F&O trades end with the exact cash and no deadlock', async () => {
      const id = await user();
      const clients = await Promise.all(Array.from({ length: 6 }, () => connect('shared')));
      let fno = 0, stocks = 0, conflicts = 0;
      await Promise.all(clients.map(async (client, n) => {
        for (let i = 0; i < 25; i++) {
          if (n < 3) {
            const symbol = `S${n}`;
            expect((await buy(id, 100 + i, 10, client, symbol)).result).toBe('success');
            expect((await sell(id, 101 + i, 10, client, symbol)).result).toBe('success');
            stocks += 10;
          } else {
            for (;;) {
              const from = await load(id, client);
              const mine = from.state.positions[0];
              const result = mine ? close(from.state, 60 + i) : { account: open(from.state, 50 + i) };
              if (await save(id, from, result, client)) { fno += result.account.cash - from.state.cash; break; }
              conflicts++;
            }
          }
        }
      }));
      expect(conflicts).toBeGreaterThan(0);
      expect((await pool(id)).balance).toBeCloseTo(CRORE + stocks + fno, 1);
      const end = await load(id);
      expect(end.netCash).toBeCloseTo(fno, 1);
      expect(end.version).toBe(75);
      expect((await pool(id)).locked).toBe(end.state.blocked);
    }, 40_000);
  });

  describe('reset', () => {
    const trade = async (id: string, from: number, to: number) => {
      const opened = (await save(id, await load(id), { account: open((await load(id)).state, from) }))!;
      const done = close(opened.state, to);
      expect(await save(id, opened, done)).not.toBeNull();
      return done.account.history[0].realized;
    };

    it('gives an F&O loss back and keeps the stock purchase', async () => {
      const id = await user();
      await buy(id, 1_000, 1_000);
      const loss = await trade(id, 200, 50);
      expect(loss).toBeLessThan(0);
      expect((await pool(id)).balance).toBeCloseTo(9_000_000 + loss, 1);
      const from = await load(id);
      const after = (await save(id, from, { account: resetFnoAccount(from) }))!;
      expect(after.state).toMatchObject({ positions: [], history: [], blocked: 0 });
      expect((await pool(id)).balance).toBeCloseTo(9_000_000, 1);
      const again = await load(id);
      expect(again.netCash).toBe(0);
      await save(id, again, { account: resetFnoAccount(again) });            // a second reset changes nothing
      expect((await pool(id)).balance).toBeCloseTo(9_000_000, 1);
    });

    it('takes an F&O profit back, but not when it is already spent', async () => {
      const id = await user();
      const profit = await trade(id, 100, 900);
      await buy(id, CRORE + 10_000, 1);
      const spent = await load(id);
      expect(() => resetFnoAccount(spent)).toThrow('already in use');
      await sell(id, CRORE + 10_000, 1);
      const from = await load(id);
      expect(from.netCash).toBeCloseTo(profit, 1);
      await save(id, from, { account: resetFnoAccount(from) });
      expect((await pool(id)).balance).toBeCloseTo(CRORE, 1);
    });

    it('the admin reset clears stocks only: F&O margin and result stay', async () => {
      const id = await user();
      const loss = await trade(id, 200, 50);
      const from = (await save(id, await load(id), { account: open((await load(id)).state, 24_000, { kind: 'future', side: 'buy', lots: 1 }) }))!;
      await buy(id, 1_000, 1_000);
      await limitBuy(id, 1_000, 100);
      await db.query('select admin_reset_portfolio($1)', [id]);
      const p = await pool(id);
      expect(p.locked).toBeCloseTo(from.state.blocked, 2);
      expect(p.balance).toBeCloseTo(from.state.cash, 1);
      expect(p.balance).toBeLessThan(CRORE + loss + 0.05);
    });
  });

  describe('functions that are not deployed again yet', () => {
    it('work without _base_cash and no longer undo stock trades', async () => {
      const id = await user();
      await buy(id, 1_000, 1_000);
      const stale = createFnoAccount(CRORE);                                 // they read the stored copy
      const opened = open(stale, 100);
      const v = await rpcOn(db)('fno_commit_order_account', { _user_id: id, _expected_version: 0, _state: opened, _orders: [], _trades: [], _events: [] });
      expect(v).toEqual({ data: 1, error: null });
      expect((await pool(id)).balance).toBeCloseTo(9_000_000 - (CRORE - opened.cash), 2);
      const stored = (await db.query('select state from fno_paper_accounts where user_id = $1', [id])).rows[0].state;
      expect(stored.cash).toBeCloseTo((await pool(id)).balance, 2);          // and the copy is right again
      expect((await rpcOn(db)('fno_commit_account', { _user_id: id, _expected_version: 0, _state: opened, _orders: [], _trades: [] })).data).toBeNull();
    });

    it('cannot spend money that is only in their old copy', async () => {
      const id = await user();
      await buy(id, 9_999_000, 1);
      const v = await rpcOn(db)('fno_commit_account', { _user_id: id, _expected_version: 0, _state: open(createFnoAccount(CRORE), 100) });
      expect(v).toEqual({ data: null, error: null });
      expect((await pool(id)).balance).toBe(1_000);
    });
  });

  it('an old crypto order cannot turn F&O margin into cash', async () => {
    const id = await user();
    const from = await load(id);
    await save(id, from, { account: open(from.state, 24_000, { kind: 'future', side: 'buy', lots: 1 }) });
    const before = await pool(id);
    expect(before.locked).toBeGreaterThan(0);
    const r = await rpcOn(db)('pt_release_legacy_crypto_lock', { _user_id: id, _claimed: 50_000 });
    expect(r.data.released).toBe(0);
    expect(await pool(id)).toEqual(before);
  });

  it('a first F&O trade creates the cash row when it is missing', async () => {
    const id = await user();
    await db.query('delete from portfolio_balance where user_id = $1', [id]);
    const from = await load(id);
    expect(from.state.cash).toBe(CRORE);
    const opened = open(from.state, 100);
    await save(id, from, { account: opened });
    expect((await pool(id)).balance).toBeCloseTo(opened.cash, 2);
  });

  describe('the migration', () => {
    const fresh = async (name: string) => {
      const admin = await server.connect();
      await admin.query(`create database ${name} template template_live`);
      return connect(name);
    };

    it('changes no balance and no account, and counts what F&O already put into the cash', async () => {
      const c = await fresh('seeded');
      const since = Date.parse('2026-12-04T23:22:06Z');
      const add = async (state: FnoAccount) => {
        const id = await user(c, false);
        await c.query('insert into fno_paper_accounts (user_id, initial_cash, state, version) values ($1, $2, $3, 7)', [id, CRORE, JSON.stringify(state)]);
        return id;
      };
      const at = (a: FnoAccount, openedAt: number, closedAt = openedAt) => ({ ...a,
        positions: a.positions.map(p => ({ ...p, openedAt })), history: a.history.map(h => ({ ...h, openedAt, closedAt })) });
      const start = createFnoAccount(CRORE);
      const opened = open(start, 100);
      const closed = close(opened, 150).account;
      const ids = {
        closedAfter: await add(at(closed, since + 1, since + 2)),
        closedBefore: await add(at(closed, since - 2, since - 1)),
        across: await add(at(closed, since - 1, since + 1)),
        openAfter: await add(at(opened, since + 1)),
        openBefore: await add(at(opened, since - 1)),
        empty: await add(start),
      };
      const all = `select b.user_id, b.balance, b.locked_balance, b.updated_at, a.state, a.version, a.updated_at as a_at
                     from portfolio_balance b join fno_paper_accounts a using (user_id) order by 1`;
      const before = (await c.query(all)).rows;
      await c.query(migration());
      expect((await c.query(all)).rows).toEqual(before);
      const net = async (id: string) => (await c.query('select net_cash from fno_paper_accounts where user_id = $1', [id])).rows[0].net_cash;
      const realized = closed.history[0].realized;
      expect(await net(ids.closedAfter)).toBeCloseTo(realized, 2);
      expect(await net(ids.closedBefore)).toBe(0);
      expect(await net(ids.across)).toBeCloseTo(closed.cash - opened.cash, 1); // only the sale reached the pool
      expect(await net(ids.openAfter)).toBeCloseTo(opened.cash - CRORE, 2);
      expect(await net(ids.openBefore)).toBe(0);
      expect(await net(ids.empty)).toBe(0);
      await c.query(migration());
      expect(await net(ids.closedAfter)).toBeCloseTo(realized, 2);
    });

    it('stops without a trace when a function is not the expected one', async () => {
      const c = await fresh('changed');
      await c.query(`create or replace function public.pt_resync_locked_balance() returns jsonb language sql as $$ select '{}'::jsonb $$`);
      await expect(c.query(migration())).rejects.toThrow('pt_resync_locked_balance() is missing or differs');
      const { rows } = await c.query(`select to_regprocedure('public.fno_sync_portfolio_balance(uuid)') is not null as kept,
        exists (select 1 from pg_attribute where attrelid = 'fno_paper_accounts'::regclass and attname = 'net_cash') as added`);
      expect(rows).toEqual([{ kept: true, added: false }]);
    });

    it('stops on a database that keeps F&O cash apart, such as Lovable Cloud', async () => {
      const c = await fresh('lovable');
      await c.query('drop function public.fno_sync_portfolio_balance(uuid)');
      await expect(c.query(migration())).rejects.toThrow('fno_sync_portfolio_balance(uuid) is missing');
    });

    it('removes the copy function and lets only the server call the new ones', async () => {
      const { rows } = await db.query(`select p.oid::regprocedure::text as f, has_function_privilege('anon', p.oid, 'execute') as anon,
          has_function_privilege('authenticated', p.oid, 'execute') as signed_in, has_function_privilege('service_role', p.oid, 'execute') as server
        from pg_proc p where p.pronamespace = 'public'::regnamespace
          and p.proname in ('fno_sync_portfolio_balance','fno_commit_account','fno_commit_order_account','fno_load_account','pt_expected_lock') order by 1`);
      const only = { anon: false, signed_in: false, server: true };
      expect(rows).toEqual([
        { f: 'fno_commit_account(uuid,integer,jsonb,jsonb,jsonb,numeric)', ...only },
        { f: 'fno_commit_order_account(uuid,integer,jsonb,jsonb,jsonb,jsonb,numeric)', ...only },
        { f: 'fno_load_account(uuid)', ...only },
        { f: 'pt_expected_lock(uuid)', ...only },
      ]);
    });
  });
});
