// Special sessions, holidays 2027 and the switch-on of the market messages: migrations 20261226100000
// and 20261226110000 on a throwaway Postgres. Skipped unless THROWAWAY_PG_DIR is set.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_MARKET_SCHEDULE } from '../../../supabase/functions/_shared/notifications/timing';
import { startPostgres, THROWAWAY_PG_DIR, type Client, type ThrowawayPostgres } from './throwawayPostgres';

const migration = (name: string) => readFileSync(`supabase/migrations/${name}.sql`, 'utf8').replace(/\r\n/g, '\n');
const targeting = () => readFileSync('drizzle/migrations/0003_targeting_query_plan_improvements.sql', 'utf8').replace(/\r\n/g, '\n').split('-- 2) Watchlist mover subscribers')[0];

const OLD = { IN: { pre_open_15: false, open: true, post_open_30: false, hourly: false, midday: true, pre_close_60: false, close: false, eod_summary: true }, US: { pre_open_15: false, open: true, post_open_30: false, hourly: false, midday: false, pre_close_60: false, close: false, eod_summary: true }, CRYPTO: { morning_brief: false, midday: false, eod_summary: true } };
const WELCOMED = { ...OLD, CRYPTO: { ...OLD.CRYPTO, limit_executed: true, stop_loss_hit: true, take_profit_hit: true } };
const CHOSEN = { ...OLD, IN: { ...OLD.IN, open: false, midday: false, eod_summary: false } };

const STAND_INS = `
  DO $$ BEGIN CREATE ROLE anon; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
  DO $$ BEGIN CREATE ROLE authenticated; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
  DO $$ BEGIN CREATE ROLE service_role; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
  CREATE SCHEMA auth; CREATE SCHEMA cron; CREATE SCHEMA net;
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('test.uid', true), '')::uuid $$;
  GRANT USAGE ON SCHEMA auth, public TO anon, authenticated;
  CREATE FUNCTION public.is_admin(uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT $1 = NULLIF(current_setting('test.admin', true), '')::uuid $$;
  CREATE TABLE cron.job (jobid bigserial PRIMARY KEY, jobname text UNIQUE, schedule text, command text);
  CREATE FUNCTION cron.schedule(_name text, _schedule text, _command text) RETURNS bigint LANGUAGE sql AS $$
    INSERT INTO cron.job (jobname, schedule, command) VALUES (_name, _schedule, _command)
    ON CONFLICT (jobname) DO UPDATE SET schedule = excluded.schedule, command = excluded.command RETURNING jobid $$;
  CREATE FUNCTION cron.unschedule(_id bigint) RETURNS boolean LANGUAGE sql AS $$ DELETE FROM cron.job WHERE jobid = _id RETURNING true $$;
  CREATE TABLE net.calls (url text);
  CREATE FUNCTION net.http_post(url text, headers jsonb, body jsonb, timeout_milliseconds int) RETURNS bigint LANGUAGE sql AS $$ INSERT INTO net.calls VALUES (url) RETURNING 1::bigint $$;
  CREATE FUNCTION public.get_cron_secret() RETURNS text LANGUAGE sql AS $$ SELECT 'throwaway-secret-123' $$;
  CREATE TABLE public.fno_order_worker_config (id boolean PRIMARY KEY DEFAULT true, callback_url text);
  INSERT INTO public.fno_order_worker_config VALUES (true, 'https://example.invalid/functions/v1/fno-check-orders');
  CREATE TABLE public.fno_orders (status text, instrument text);
  CREATE TABLE public.fno_order_events (status text, attempts int);
  CREATE TABLE public.gtt_orders (status text, instrument text);
  INSERT INTO public.fno_orders VALUES ('open', 'NIFTY'); INSERT INTO public.gtt_orders VALUES ('active', 'NIFTY');
  CREATE FUNCTION public.fno_evening_instrument(text) RETURNS boolean LANGUAGE sql AS $$ SELECT $1 = 'GOLD' $$;
  CREATE TABLE public.trading_holidays (holiday_date date, exchange text, name text, is_full_day boolean DEFAULT true, PRIMARY KEY (holiday_date, exchange));
  INSERT INTO public.trading_holidays (holiday_date, exchange, name) SELECT d::date, e, n FROM (VALUES ('2027-06-15', 'Muharram — provisional'), ('2027-10-29', 'Diwali — provisional'), ('2027-03-22', 'Holi — provisional')) v(d, n), (VALUES ('NSE'), ('BSE')) x(e);
  CREATE TABLE public.feature_flags (key text PRIMARY KEY, enabled boolean);
  INSERT INTO public.feature_flags VALUES ('market_notices_enabled', false);
  CREATE TABLE public.notification_preferences (user_id uuid PRIMARY KEY, notifications_enabled boolean DEFAULT true, user_timezone text DEFAULT 'Asia/Kolkata',
    selected_notification_markets text[] DEFAULT ARRAY['IN','CRYPTO'], market_schedule_preferences jsonb);
`;

describe.skipIf(!THROWAWAY_PG_DIR)('special sessions and market messages on a throwaway Postgres', () => {
  let server: ThrowawayPostgres;
  let db: Client;
  const id = { untouched: randomUUID(), welcomed: randomUUID(), chosen: randomUUID(), us: randomUUID() };
  const prefs = async (user: string) => (await db.query('select selected_notification_markets m, market_schedule_preferences p from notification_preferences where user_id = $1', [user])).rows[0];
  const as = async (role: string, uid: string | null, run: () => Promise<unknown>) => {
    await db.query(`select set_config('test.uid', $1, false)`, [uid ?? '']);
    await db.query(`set role ${role}`);
    try { return await run(); } finally { await db.query('reset role'); }
  };

  beforeAll(async () => {
    server = await startPostgres();
    db = await server.connect();
    await db.query(STAND_INS);
    await db.query(targeting());
    for (const [user, schedule, markets] of [[id.untouched, OLD, ['IN', 'CRYPTO']], [id.welcomed, WELCOMED, ['IN', 'CRYPTO']], [id.chosen, CHOSEN, ['IN']], [id.us, OLD, ['US', 'CRYPTO']]] as const) {
      await db.query('insert into notification_preferences (user_id, market_schedule_preferences, selected_notification_markets) values ($1, $2, $3)', [user, JSON.stringify(schedule), markets]);
    }
    for (const name of ['20261226100000_special_sessions', '20261226110000_market_messages_on']) { await db.query(migration(name)); await db.query(migration(name)); } // safe to run twice
  }, 60_000);
  afterAll(async () => { await server?.stop(); }, 30_000);

  it('corrects the holidays of 2027 and keeps one row per exchange', async () => {
    const { rows } = await db.query('select to_char(holiday_date, \'YYYY-MM-DD\') d, exchange, name from trading_holidays order by 1, 2');
    expect(rows.map(r => `${r.d} ${r.exchange} ${r.name}`)).toEqual(['2027-03-22 BSE Holi', '2027-03-22 NSE Holi', '2027-06-16 BSE Muharram', '2027-06-16 NSE Muharram', '2027-10-29 BSE Diwali Laxmi Pujan', '2027-10-29 NSE Diwali Laxmi Pujan']);
  });

  it('lets everybody read special sessions and only an admin change them', async () => {
    const admin = randomUUID();
    await db.query(`select set_config('test.admin', $1, false)`, [admin]);
    const add = () => db.query(`insert into special_sessions (segment, session_date, opens, closes, name) values ('IN', '2027-10-29', '18:15', '19:15', 'Muhurat trading')`);
    await expect(as('authenticated', randomUUID(), add)).rejects.toThrow(/row-level security/);
    await expect(as('anon', null, add)).rejects.toThrow(/permission denied/);
    await as('authenticated', admin, add);
    expect(((await as('anon', null, () => db.query('select * from special_sessions'))) as { rows: unknown[] }).rows).toHaveLength(1);
    await expect(db.query(`insert into special_sessions values ('IN', '2027-10-30', '19:15', '18:15', 'Wrong')`)).rejects.toThrow(/check/);
  });

  it('runs the order jobs on every day, and the tick during a special session even on a closed day', async () => {
    const { rows } = await db.query('select jobname, schedule from cron.job order by 1');
    expect(rows).toEqual([{ jobname: 'fno-check-orders', schedule: '* 3-18 * * *' }, { jobname: 'gtt-eval', schedule: '* 3-18 * * *' }, { jobname: 'notify-market-sessions', schedule: '*/5 2-21 * * *' }]);
    // Today is a holiday, so the tick rests whatever the clock says.
    await db.query(`insert into trading_holidays (holiday_date, exchange, name) values ((now() at time zone 'Asia/Kolkata')::date, 'NSE', 'Test') on conflict do nothing`);
    expect((await db.query('select fno_dispatch_order_tick() t')).rows[0].t).toBeNull();
    await db.query(`insert into special_sessions values ('FNO', (now() at time zone 'Asia/Kolkata')::date, '00:00', '23:59:59', 'Test session')`);
    expect((await db.query('select fno_special_session_now() s, fno_dispatch_order_tick() t')).rows[0]).toEqual({ s: true, t: '1' });
    const denied = await db.query(`select has_function_privilege('anon', 'fno_special_session_now()', 'execute') a, has_function_privilege('authenticated', 'fno_dispatch_order_tick()', 'execute') b`);
    expect(denied.rows[0]).toEqual({ a: false, b: false });
  });

  it('gives the new times to accounts that never chose any, and keeps every choice', async () => {
    for (const user of [id.untouched, id.welcomed]) expect(await prefs(user)).toEqual({ m: ['IN', 'CRYPTO', 'FNO'], p: DEFAULT_MARKET_SCHEDULE });
    expect(await prefs(id.us)).toEqual({ m: ['US', 'CRYPTO'], p: DEFAULT_MARKET_SCHEDULE });
    expect(await prefs(id.chosen)).toEqual({ m: ['IN', 'FNO'], p: { ...CHOSEN, FNO: { open: true, close: true }, MCX: { open: false, close: false } } });
    await db.query(`update notification_preferences set selected_notification_markets = ARRAY['IN'] where user_id = $1`, [id.untouched]); // F&O switched off later
    await db.query(migration('20261226110000_market_messages_on'));
    expect((await prefs(id.untouched)).m).toEqual(['IN']);
    const fresh = randomUUID();
    await db.query('insert into notification_preferences (user_id) values ($1)', [fresh]);
    expect(await prefs(fresh)).toEqual({ m: ['IN', 'FNO', 'CRYPTO'], p: DEFAULT_MARKET_SCHEDULE });
    expect((await db.query('select enabled from feature_flags')).rows[0].enabled).toBe(true);
  });

  it('finds the users of an F&O message', async () => {
    const due = async (market: string, pref: string) => (await db.query('select user_id from market_session_due_users($1, null, 500)', [JSON.stringify([{ kind: 'stock', market, pref }])])).rows.map(r => r.user_id).sort();
    expect(await due('FNO', 'close')).toEqual(expect.arrayContaining([id.welcomed, id.chosen]));
    expect(await due('FNO', 'close')).not.toContain(id.us);
    expect(await due('IN', 'open')).not.toContain(id.chosen);
  });
});
