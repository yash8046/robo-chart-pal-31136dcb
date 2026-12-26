// The two Google Play checks (migration 20261226120000) on a throwaway Postgres. Skipped unless
// THROWAWAY_PG_DIR is set.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startPostgres, THROWAWAY_PG_DIR, type Client, type ThrowawayPostgres } from './throwawayPostgres';

const MIGRATION = readFileSync('supabase/migrations/20261226120000_google_play_checks.sql', 'utf8').replace(/\r\n/g, '\n');
const STAND_INS = `
  CREATE SCHEMA cron; CREATE SCHEMA net;
  CREATE TABLE cron.job (jobid bigserial PRIMARY KEY, jobname text UNIQUE, schedule text, command text);
  CREATE FUNCTION cron.schedule(_name text, _schedule text, _command text) RETURNS bigint LANGUAGE sql AS $$
    INSERT INTO cron.job (jobname, schedule, command) VALUES (_name, _schedule, _command)
    ON CONFLICT (jobname) DO UPDATE SET schedule = excluded.schedule, command = excluded.command RETURNING jobid $$;
  CREATE TABLE net.calls (url text, headers jsonb);
  CREATE FUNCTION net.http_post(url text, headers jsonb, body jsonb, timeout_milliseconds int) RETURNS bigint LANGUAGE sql AS $$ INSERT INTO net.calls VALUES (url, headers) RETURNING 1::bigint $$;
  CREATE FUNCTION public.get_cron_secret() RETURNS text LANGUAGE sql AS $$ SELECT 'throwaway-secret-123' $$;
  CREATE TABLE public.fno_order_worker_config (id boolean PRIMARY KEY DEFAULT true, callback_url text);
  CREATE TABLE public.google_play_purchases (purchase_state text, product_type text);
`;

describe.skipIf(!THROWAWAY_PG_DIR)('Google Play checks on a throwaway Postgres', () => {
  let server: ThrowawayPostgres;
  let db: Client;
  /** Runs what the job would run and returns the addresses it called. */
  const runJob = async (name: string) => {
    await db.query('truncate net.calls');
    await db.query((await db.query('select command from cron.job where jobname = $1', [name])).rows[0].command);
    return (await db.query('select url, headers from net.calls')).rows as { url: string; headers: Record<string, string> }[];
  };
  const RETRY = 'retry-pending-purchases-every-15min', RECONCILE = 'reconcile-play-subscriptions-hourly';

  beforeAll(async () => { server = await startPostgres(); db = await server.connect(); await db.query(STAND_INS); }, 60_000);
  afterAll(async () => { await db?.end(); await server?.stop(); });

  it('stops when the address of the project is not known', async () => {
    await expect(db.query(MIGRATION)).rejects.toThrow(/callback_url is not set/);
  });

  it('creates each job once, also when it runs twice', async () => {
    await db.query(`insert into fno_order_worker_config values (true, 'https://example.invalid/functions/v1/fno-check-orders')`);
    await db.query(MIGRATION);
    await db.query(MIGRATION);
    expect((await db.query('select jobname, schedule from cron.job order by jobname')).rows).toEqual([
      { jobname: RECONCILE, schedule: '7 * * * *' }, { jobname: RETRY, schedule: '*/15 * * * *' },
    ]);
  });

  it('calls a function only while there is something to check, with the job secret', async () => {
    expect(await runJob(RETRY)).toEqual([]);
    expect(await runJob(RECONCILE)).toEqual([]);
    await db.query(`insert into google_play_purchases values ('credits_granted', 'subs')`);
    expect(await runJob(RETRY)).toEqual([]);
    expect(await runJob(RECONCILE)).toMatchObject([{ url: 'https://example.invalid/functions/v1/reconcile-play-subscriptions', headers: { 'x-cron-secret': 'throwaway-secret-123' } }]);
    await db.query(`insert into google_play_purchases values ('pending_verification', 'inapp')`);
    expect(await runJob(RETRY)).toMatchObject([{ url: 'https://example.invalid/functions/v1/retry-pending-purchases' }]);
  });
});
