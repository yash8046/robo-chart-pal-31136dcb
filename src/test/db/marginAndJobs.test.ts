// Separate margin settings for Indian and US shares, and the F&O jobs that also cover the evening
// session of commodities: the migrations 20261224160000 and 20261224170000 on a throwaway Postgres.
// Skipped unless THROWAWAY_PG_DIR is set, see throwawayPostgres.ts.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startPostgres, THROWAWAY_PG_DIR, type Client, type ThrowawayPostgres } from './throwawayPostgres';

const file = (path: string) => readFileSync(path, 'utf8').replace(/\r\n/g, '\n');
const migration = (name: string) => file(`supabase/migrations/${name}.sql`);

/** What the two migrations need besides the live definitions. place_bracket_order is shortened to its cash check. */
const STAND_INS = `
  DROP FUNCTION public.tools_margin_enabled(); CREATE FUNCTION public.tools_margin_enabled() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT current_setting('test.margin', true) = 'on' $$;
  CREATE OR REPLACE FUNCTION public.current_plan_id(uuid) RETURNS text LANGUAGE sql STABLE AS $$ SELECT COALESCE(NULLIF(current_setting('test.plan', true), ''), 'pro') $$;
  ALTER TABLE public.custom_margin_settings ADD PRIMARY KEY (user_id);
  CREATE TABLE public.custom_margin_audit (id uuid DEFAULT gen_random_uuid(), user_id uuid NOT NULL, actor_id uuid, old_settings jsonb, new_settings jsonb, created_at timestamptz DEFAULT now());
  CREATE TABLE IF NOT EXISTS public.watchlist_stocks (symbol text UNIQUE, yahoo_symbol text);
  INSERT INTO public.watchlist_stocks (symbol, yahoo_symbol) VALUES ('TCS', 'TCS.NS'), ('AAPL', 'AAPL') ON CONFLICT DO NOTHING;
  CREATE FUNCTION public.tools_snapshot_order_margin() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN NEW.margin_settings := public.tools_effective_margin(NEW.user_id); RETURN NEW; END $$;
  CREATE TRIGGER tools_stock_order_margin BEFORE INSERT ON public.limit_orders FOR EACH ROW EXECUTE FUNCTION public.tools_snapshot_order_margin();
  CREATE FUNCTION public.place_bracket_order(_user_id uuid, _symbol text, _yahoo_symbol text, _stock_name text, _entry_price numeric, _quantity numeric, _stop_loss_price numeric, _target_price numeric, _side text DEFAULT 'buy') RETURNS jsonb LANGUAGE plpgsql AS $$
  BEGIN RETURN to_jsonb(_entry_price * _quantity / COALESCE((public.tools_effective_margin(_user_id)->>'stock_leverage')::numeric,1) + COALESCE((public.tools_effective_margin(_user_id)->>'pledge_charge')::numeric,0)); END $$;
  CREATE FUNCTION public.save_custom_margin(_settings jsonb DEFAULT NULL) RETURNS jsonb LANGUAGE sql AS $$ SELECT NULL::jsonb $$;
  CREATE TABLE IF NOT EXISTS public.fno_order_worker_config (id boolean PRIMARY KEY DEFAULT true, callback_url text);
  CREATE TABLE IF NOT EXISTS public.fno_order_events (id uuid DEFAULT gen_random_uuid(), status text, attempts integer);
  CREATE TABLE IF NOT EXISTS public.fno_instrument_specs (symbol text PRIMARY KEY, exchange text);
  CREATE TABLE IF NOT EXISTS public.trading_holidays (holiday_date date, exchange text, is_full_day boolean);
  INSERT INTO public.fno_instrument_specs VALUES ('NIFTY', 'NSE') ON CONFLICT DO NOTHING;
  ALTER TABLE public.gtt_orders ADD COLUMN IF NOT EXISTS status text, ADD COLUMN IF NOT EXISTS instrument text;
  CREATE OR REPLACE FUNCTION public.get_cron_secret() RETURNS text LANGUAGE sql AS $$ SELECT 'throwaway-secret-123' $$;
  CREATE OR REPLACE FUNCTION public.fno_settlement_candidates(_after uuid DEFAULT NULL, _limit integer DEFAULT 200) RETURNS TABLE (user_id uuid) LANGUAGE sql AS $$ SELECT NULL::uuid WHERE false $$;
  CREATE OR REPLACE FUNCTION cron.schedule(_name text, _schedule text, _command text) RETURNS bigint LANGUAGE plpgsql AS $$
    DECLARE j bigint; BEGIN DELETE FROM cron.job WHERE jobname = _name; INSERT INTO cron.job (jobname, schedule, command) VALUES (_name, _schedule, _command) RETURNING jobid INTO j; RETURN j; END $$;
  CREATE OR REPLACE FUNCTION cron.unschedule(_id bigint) RETURNS boolean LANGUAGE sql AS $$ DELETE FROM cron.job WHERE jobid = _id RETURNING true $$;
`;

describe.skipIf(!THROWAWAY_PG_DIR)('margin per market and F&O jobs on a throwaway Postgres', () => {
  let server: ThrowawayPostgres;
  let db: Client;

  const one = async (sql: string, values: unknown[] = []) => (await db.query(sql, values)).rows[0]?.r;
  const user = async (cash = 1_000_000) => {
    const id = randomUUID();
    await db.query('insert into auth.users (id) values ($1)', [id]);
    await db.query(`insert into portfolio_balance (user_id, market, balance, initial_balance) values ($1, 'stock', $2, $2)`, [id, cash]);
    return id;
  };
  const save = async (id: string, settings: object | null) => {
    await db.query(`select set_config('test.uid', $1, false)`, [id]);
    return one('select save_custom_margin($1::jsonb) as r', [settings && JSON.stringify(settings)]);
  };
  const buy = (id: string, symbol: string, yahoo: string | null, market = 'stock') =>
    one(`select pt_market_buy($1, $2, $3, 1000, 100, 0, $4::jsonb, 'INR', $5, $6, 0) as r`, [id, market, symbol, JSON.stringify(yahoo ? { yahoo_symbol: yahoo } : {}), randomUUID(), randomUUID()]);
  const limit = async (id: string, symbol: string, yahoo: string) => {
    await db.query(`select set_config('test.uid', $1, false)`, [id]);
    return one(`select place_limit_buy_order($1, $2, $3, $2, 1000, 100, 'DAY', false, null, null) as r`, [id, symbol, yahoo]);
  };

  beforeAll(async () => {
    server = await startPostgres();
    db = await server.connect();
    await db.query(file('src/test/db/fnoLiveDefinitions.sql'));
    await db.query(file('src/test/db/practiceMoneyLiveDefinitions.sql'));
    await db.query(`set test.role = 'service_role'`);
    await db.query(migration('20261224121000_fno_shared_cash'));
    await db.query(migration('20261224130000_short_cover_cash'));
    await db.query(STAND_INS);
    await db.query(`insert into fno_order_worker_config (id, callback_url) values (true, 'https://example.invalid/functions/v1/fno-check-orders') on conflict (id) do update set callback_url = excluded.callback_url`);
    const before = randomUUID();
    await db.query('insert into auth.users (id) values ($1)', [before]);
    await db.query('insert into custom_margin_settings (user_id, stock_leverage, stock_interest_pct) values ($1, 4, 12)', [before]);
    for (const name of ['20261224160000_commodity_hours_and_fno_jobs', '20261224170000_margin_per_market']) {
      await db.query(migration(name));
      await db.query(migration(name)); // safe to run twice
    }
    expect((await db.query('select us_stock_leverage, us_stock_interest_pct from custom_margin_settings where user_id = $1', [before])).rows[0]).toEqual({ us_stock_leverage: 4, us_stock_interest_pct: 12 });
    await db.query(`set test.margin = 'on'`);
  }, 60_000);
  afterAll(async () => { await server?.stop(); }, 30_000);

  it('saves one market without touching the others', async () => {
    const id = await user();
    expect(await save(id, { stock_leverage: 4 })).toMatchObject({ stock_leverage: 4, us_stock_leverage: 1, crypto_leverage: 1, fno_margin_pct: null });
    expect(await save(id, { us_stock_leverage: 2, us_stock_interest_pct: 8 })).toMatchObject({ stock_leverage: 4, us_stock_leverage: 2, us_stock_interest_pct: 8, fno_margin_pct: null });
    expect(await save(id, { fno_margin_pct: 0.2 })).toMatchObject({ stock_leverage: 4, fno_margin_pct: 0.2 });
    expect(await save(id, { fno_margin_pct: null })).toMatchObject({ us_stock_leverage: 2, fno_margin_pct: null });
    expect(await save(id, null)).toMatchObject({ stock_leverage: 1, us_stock_leverage: 1, us_stock_interest_pct: 0 });
    expect(await one('select count(*)::int as r from custom_margin_audit where user_id = $1', [id])).toBe(5);
  });

  it('keeps every value inside its limits', async () => {
    expect(await save(await user(), { stock_leverage: 50, us_stock_leverage: 0, us_stock_interest_pct: 99, fno_margin_pct: 0.01 }))
      .toMatchObject({ stock_leverage: 10, us_stock_leverage: 1, us_stock_interest_pct: 36, fno_margin_pct: 0.05 });
  });

  it('refuses other plans and signed-out callers', async () => {
    const id = await user();
    await db.query(`set test.plan = 'basic'`);
    await expect(save(id, { stock_leverage: 2 })).rejects.toThrow('Pro plan required');
    await db.query(`set test.plan = 'pro'`);
    await db.query(`set test.uid = ''`);
    await expect(one('select save_custom_margin() as r')).rejects.toThrow('Sign in required');
  });

  it('uses the settings of the market the share trades in', async () => {
    const id = await user();
    await save(id, { stock_leverage: 4, pledge_charge: 20, us_stock_leverage: 2 });
    expect(await buy(id, 'TCS', 'TCS.NS')).toMatchObject({ result: 'success', charges: 20, balance: 1_000_000 - 25_020 });
    expect(await buy(id, 'AAPL', 'AAPL')).toMatchObject({ result: 'success', charges: 0, balance: 1_000_000 - 25_020 - 50_000 });
    expect(await buy(id, 'NEWCO', 'NEWCO')).toMatchObject({ balance: 1_000_000 - 25_020 - 100_000 }); // US share that is not in the list
    const rows = (await db.query('select symbol, collateral, borrowed_notional from paper_positions where user_id = $1 order by created_at', [id])).rows;
    expect(rows).toEqual([
      { symbol: 'TCS', collateral: 25_000, borrowed_notional: 75_000 }, { symbol: 'AAPL', collateral: 50_000, borrowed_notional: 50_000 }, { symbol: 'NEWCO', collateral: 50_000, borrowed_notional: 50_000 },
    ]);
  });

  it('reserves and stores the same for limit orders', async () => {
    const id = await user();
    await save(id, { stock_leverage: 4, pledge_charge: 20, us_stock_leverage: 1 });
    expect(await limit(id, 'TCS', 'TCS.NS')).toMatchObject({ result: 'success', locked_amount: 25_020 });
    expect(await limit(id, 'AAPL', 'AAPL')).toMatchObject({ result: 'success', locked_amount: 100_000 });
    const rows = (await db.query(`select symbol, margin_settings->>'stock_leverage' as leverage from limit_orders where user_id = $1 order by created_at`, [id])).rows;
    expect(rows).toEqual([{ symbol: 'TCS', leverage: '4' }, { symbol: 'AAPL', leverage: '1' }]);
    expect(await one(`select place_bracket_order($1, 'AAPL', 'AAPL', 'Apple', 1000, 100, 900, 1200) as r`, [id])).toBe(100_000);
  });

  it('reserves no pledge charge without leverage', async () => {
    const id = await user();
    await save(id, { pledge_charge: 20 });
    expect(await limit(id, 'TCS', 'TCS.NS')).toMatchObject({ locked_amount: 100_000 });
  });

  it('switched off means full price in both markets', async () => {
    const id = await user();
    await save(id, { stock_leverage: 5, us_stock_leverage: 5 });
    await db.query(`set test.margin = 'off'`);
    expect(await buy(id, 'AAPL', 'AAPL')).toMatchObject({ balance: 900_000 });
    expect(await buy(id, 'TCS', 'TCS.NS')).toMatchObject({ balance: 800_000 });
    await db.query(`set test.margin = 'on'`);
  });

  it('schedules the F&O jobs in this project, once', async () => {
    const jobs = (await db.query(`select jobname, schedule, command from cron.job order by jobname`)).rows;
    expect(jobs.map(j => [j.jobname, j.schedule])).toEqual([['amo-release', '42,50 3 * * 1-5'], ['fno-settle-expiries-catchup', '50 3 * * 1-5'], ['fno-settle-expiries-close', '20 10 * * 1-5']]);
    expect(jobs[0].command).toContain(`'https://example.invalid/functions/v1/amo-release'`);
    for (const j of jobs) await db.query(`explain ${j.command}`); // the text is valid SQL
    await db.query(`insert into gtt_orders (user_id, status, instrument) values ($1, 'active', 'GOLD')`, [await user()]);
    await db.query('select gtt_sync_eval_schedule()');
    const gtt = (await db.query(`select schedule, command from cron.job where jobname = 'gtt-eval'`)).rows;
    expect(gtt).toHaveLength(1);
    expect(gtt[0].schedule).toBe('* 3-18 * * 1-5');
    await db.query(`explain ${gtt[0].command}`);
    // Outside market hours it does nothing; inside them it reaches the call, which the stand-in refuses.
    await db.query('select fno_dispatch_order_tick()').catch((e: Error) => expect(e.message).toBe('a test must not call net.http_post'));
    expect(await one(`select fno_evening_instrument('GOLD') as r`)).toBe(true);
    expect(await one(`select fno_evening_instrument('NIFTY') as r`)).toBe(false);
  });
});
