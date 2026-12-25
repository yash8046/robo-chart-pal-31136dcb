// Price alerts, the inbox text of a filled order and the two jobs: migrations 20261224180000 and
// 20261224190000 on a throwaway Postgres. Skipped unless THROWAWAY_PG_DIR is set.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startPostgres, THROWAWAY_PG_DIR, type Client, type ThrowawayPostgres } from './throwawayPostgres';

const migration = (name: string) => readFileSync(`supabase/migrations/${name}.sql`, 'utf8').replace(/\r\n/g, '\n');

const STAND_INS = `
  DO $$ BEGIN CREATE ROLE anon; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
  DO $$ BEGIN CREATE ROLE authenticated; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
  DO $$ BEGIN CREATE ROLE service_role; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
  CREATE SCHEMA IF NOT EXISTS auth; CREATE SCHEMA IF NOT EXISTS cron; CREATE SCHEMA IF NOT EXISTS net;
  CREATE TABLE IF NOT EXISTS auth.users (id uuid PRIMARY KEY);
  CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('test.uid', true), '')::uuid $$;
  GRANT USAGE ON SCHEMA auth, public TO anon, authenticated;
  CREATE TABLE cron.job (jobid bigserial PRIMARY KEY, jobname text UNIQUE, schedule text, command text);
  CREATE FUNCTION cron.schedule(_name text, _schedule text, _command text) RETURNS bigint LANGUAGE sql AS $$
    INSERT INTO cron.job (jobname, schedule, command) VALUES (_name, _schedule, _command)
    ON CONFLICT (jobname) DO UPDATE SET schedule = excluded.schedule, command = excluded.command RETURNING jobid $$;
  CREATE TABLE net.calls (url text);
  CREATE FUNCTION net.http_post(url text, headers jsonb, body jsonb, timeout_milliseconds int) RETURNS bigint LANGUAGE sql AS $$ INSERT INTO net.calls VALUES (url) RETURNING 1::bigint $$;
  CREATE FUNCTION public.get_cron_secret() RETURNS text LANGUAGE sql AS $$ SELECT 'throwaway-secret-123' $$;
  CREATE FUNCTION public.not_banned(uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT $1 IS DISTINCT FROM NULLIF(current_setting('test.banned', true), '')::uuid $$;
  CREATE TABLE public.fno_order_worker_config (id boolean PRIMARY KEY DEFAULT true, callback_url text);
  INSERT INTO public.fno_order_worker_config VALUES (true, 'https://example.invalid/functions/v1/fno-check-orders');
  CREATE TABLE public.notification_preferences (user_id uuid PRIMARY KEY, notifications_enabled boolean DEFAULT true, education boolean DEFAULT true, selected_notification_markets text[]);
  CREATE TABLE public.device_tokens (id uuid DEFAULT gen_random_uuid(), user_id uuid, token text, platform text);
  CREATE TABLE public.profiles (id uuid PRIMARY KEY, full_name text);
  CREATE TABLE public.user_entitlements (user_id uuid, plan text, status text, current_period_end timestamptz);
  CREATE TABLE public.feature_flags (key text PRIMARY KEY, name text NOT NULL, description text, category text NOT NULL DEFAULT 'general', enabled boolean NOT NULL DEFAULT false);
  CREATE TABLE public.crypto_limit_orders (id uuid DEFAULT gen_random_uuid(), status text);
  CREATE TABLE public.notifications (id uuid DEFAULT gen_random_uuid(), user_id uuid, category text, title text, body text, data jsonb);
  CREATE UNIQUE INDEX ON public.notifications (user_id, category, (data->>'dedupe_key')) WHERE data ? 'dedupe_key';
  CREATE TABLE public.limit_orders (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, symbol text, stock_name text, side text, status text,
    order_category text DEFAULT 'limit', quantity numeric, limit_price numeric, avg_fill_price numeric, executed_price numeric, price_currency text, fx_rate_at_placement numeric);
`;

describe.skipIf(!THROWAWAY_PG_DIR)('notices on a throwaway Postgres', () => {
  let server: ThrowawayPostgres;
  let db: Client;
  const user = async () => { const id = randomUUID(); await db.query('insert into auth.users values ($1)', [id]); return id; };
  /** Runs as a signed-in user, with row level security. */
  const as = async <T>(id: string, run: () => Promise<T>) => {
    await db.query(`select set_config('test.uid', $1, false)`, [id]);
    await db.query('set role authenticated');
    try { return await run(); } finally { await db.query('reset role'); }
  };
  const add = (extra = '', values = '') => db.query(`insert into price_alerts (kind, symbol, condition, price, label${extra}) values ('stock', 'TCS.NS', 'above', 3500, '₹3,500.00'${values}) returning id, user_id`);

  beforeAll(async () => {
    server = await startPostgres();
    db = await server.connect();
    await db.query(STAND_INS);
    await db.query(`CREATE FUNCTION public.log_limit_order_fill_notification() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$;
      CREATE TRIGGER trg_log_limit_order_fill_notification AFTER UPDATE ON public.limit_orders FOR EACH ROW EXECUTE FUNCTION public.log_limit_order_fill_notification();`);
    for (const name of ['20261224180000_price_alerts_and_notices', '20261224190000_watchlist_and_portfolio_notices']) {
      await db.query(migration(name));
      await db.query(migration(name)); // safe to run twice
    }
  }, 60_000);
  afterAll(async () => { await server?.stop(); }, 30_000);

  it('lets a user add, see and delete only the own alerts, and never change one', async () => {
    const [a, b] = [await user(), await user()];
    const mine = await as(a, () => add());
    expect(mine.rows[0].user_id).toBe(a);
    await as(b, async () => {
      expect((await db.query('select * from price_alerts')).rowCount).toBe(0);
      expect((await db.query('delete from price_alerts')).rowCount).toBe(0);
      await expect(add(', user_id', `, '${a}'`)).rejects.toThrow(/row-level security/);
      await expect(add(', status', `, 'triggered'`)).rejects.toThrow(/row-level security/);
      await expect(db.query(`update price_alerts set price = 1`)).rejects.toThrow(/permission denied/);
    });
    expect((await as(a, () => db.query('delete from price_alerts'))).rowCount).toBe(1);
  });

  it('refuses banned users, strangers and the 51st active alert', async () => {
    const id = await user();
    await db.query(`select set_config('test.banned', $1, false)`, [id]);
    await expect(as(id, () => add())).rejects.toThrow(/row-level security/);
    await db.query(`select set_config('test.banned', '', false)`);
    await as(id, async () => { for (let i = 0; i < 50; i++) await add(); });
    await expect(as(id, () => add())).rejects.toThrow(/price_alert_limit/);
    await db.query('set role anon');
    await expect(db.query('select 1 from price_alerts')).rejects.toThrow(/permission denied/);
    await db.query('reset role');
    await db.query('delete from auth.users where id = $1', [id]);
    expect((await db.query('select 1 from price_alerts where user_id = $1', [id])).rowCount).toBe(0);
  });

  it('writes amounts like the app', async () => {
    const money = async (...v: unknown[]) => (await db.query('select notice_money($1, $2, $3) r', v)).rows[0].r;
    expect(await money(1234567.5, 'INR', null)).toBe('₹12,34,567.50');
    expect(await money(100000, 'INR', null)).toBe('₹1,00,000.00');
    expect(await money(999.999, null, null)).toBe('₹1,000.00');
    expect(await money(0.5, 'INR', null)).toBe('₹0.50');
    expect(await money(-850000, 'USD', 85)).toBe('-$10,000.00');
    expect(await money(8500, 'USD', null)).toBe('₹8,500.00');
  });

  it('writes one inbox message for a filled order', async () => {
    const id = await user();
    const order = async (category: string, side: string) => {
      const o = (await db.query(`insert into limit_orders (user_id, symbol, stock_name, side, status, order_category, quantity, limit_price, avg_fill_price, price_currency)
        values ($1, 'TCS.NS', 'TCS', $3, 'pending', $2, 10.0, 3400, 3398.5, 'INR') returning id`, [id, category, side])).rows[0].id;
      await db.query(`update limit_orders set status = 'filled' where id = $1`, [o]);
      await db.query(`update limit_orders set quantity = 11 where id = $1`, [o]);
      return (await db.query('select category, title, body, data from notifications where data->>\'orderId\' = $1', [o])).rows;
    };
    expect(await order('limit', 'buy')).toMatchObject([{ category: 'limit_filled', title: 'Order filled: TCS', body: 'Bought 10 at ₹3,398.50. Practice trade.', data: { url: '/stock/TCS.NS' } }]);
    expect(await order('stop_loss', 'sell')).toMatchObject([{ category: 'stop_loss_hit', title: 'Stop-loss reached: TCS' }]);
  });

  it('leaves out users who switched everything off', async () => {
    const [on, off] = [await user(), await user()];
    await db.query(`insert into notification_preferences (user_id, notifications_enabled) values ($1, true), ($2, false)`, [on, off]);
    expect((await db.query(`select user_id from notif_eligible_devices('education', null, null, 100)`)).rows.map((r) => r.user_id)).toEqual([on]);
  });

  it('calls the jobs only when there is something to do', async () => {
    const jobs = Object.fromEntries((await db.query('select jobname, schedule, command from cron.job')).rows.map((r) => [r.jobname, r]));
    expect(Object.keys(jobs).sort()).toEqual(['notify-plan-expiry', 'notify-portfolio-movers', 'notify-watchlist-movers', 'watch-prices']);
    const calls = async (name: string) => { await db.query('truncate net.calls'); await db.query(jobs[name].command); return (await db.query('select url from net.calls')).rows.map((r) => r.url); };
    await db.query('delete from price_alerts');
    expect(await calls('watch-prices')).toEqual([]);
    await db.query(`insert into crypto_limit_orders (status) values ('pending')`);
    expect(await calls('watch-prices')).toEqual(['https://example.invalid/functions/v1/watch-prices']);
    expect(await calls('notify-plan-expiry')).toEqual([]);
    await db.query(`insert into user_entitlements values ($1, 'trader', 'active', now() + interval '2 days')`, [await user()]);
    expect(await calls('notify-plan-expiry')).toHaveLength(1);
  });
});
