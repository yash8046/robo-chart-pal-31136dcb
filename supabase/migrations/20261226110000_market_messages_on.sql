-- Messages when the markets open and close: Indian shares, F&O, commodities, US shares, special sessions.
-- APPLYING THIS FILE SWITCHES THE MESSAGES ON. Before it:
--   1. Set the secret FIREBASE_SERVICE_ACCOUNT_JSON on this project; without it messages only reach the inbox.
--   2. Switch off the job notify-market-sessions on Lovable Cloud: both hold the same devices.
--   3. Apply 20261226100000 and deploy send-push, then notify-market-sessions.
-- Who gets what: accounts that never changed their times get the new defaults (opening and closing of their
-- markets instead of midday and evening summary). Changed times stay; F&O is added switched on for accounts
-- with the Indian market, because nobody could choose it before.
-- Safe to run twice.
--
-- Undo: SELECT cron.unschedule('notify-market-sessions');
--       UPDATE public.feature_flags SET enabled = false WHERE key = 'market_notices_enabled';

DO $do$
DECLARE
  base text;
  old_default jsonb := '{"IN":{"pre_open_15":false,"open":true,"post_open_30":false,"hourly":false,"midday":true,"pre_close_60":false,"close":false,"eod_summary":true},"US":{"pre_open_15":false,"open":true,"post_open_30":false,"hourly":false,"midday":false,"pre_close_60":false,"close":false,"eod_summary":true},"CRYPTO":{"morning_brief":false,"midday":false,"eod_summary":true}}';
  new_default jsonb := '{"IN":{"pre_open_15":false,"open":true,"post_open_30":false,"hourly":false,"midday":false,"pre_close_60":false,"close":true,"eod_summary":false},"FNO":{"open":true,"close":true},"MCX":{"open":false,"close":false},"US":{"pre_open_15":false,"open":true,"post_open_30":false,"hourly":false,"midday":false,"pre_close_60":false,"close":true,"eod_summary":false},"CRYPTO":{"morning_brief":false,"midday":false,"eod_summary":true}}';
BEGIN
  SELECT regexp_replace(callback_url, '/fno-check-orders/?$', '') INTO base
    FROM public.fno_order_worker_config WHERE callback_url ~ '/fno-check-orders/?$' LIMIT 1;
  IF base IS NULL THEN
    RAISE EXCEPTION 'fno_order_worker_config.callback_url is not set, so the project address is unknown';
  END IF;

  EXECUTE format('ALTER TABLE public.notification_preferences ALTER COLUMN market_schedule_preferences SET DEFAULT %L::jsonb', new_default);
  ALTER TABLE public.notification_preferences ALTER COLUMN selected_notification_markets SET DEFAULT ARRAY['IN', 'FNO', 'CRYPTO'];

  -- The welcome steps of older apps add three order switches to CRYPTO that no job reads.
  UPDATE public.notification_preferences SET market_schedule_preferences = new_default
   WHERE market_schedule_preferences #- '{CRYPTO,limit_executed}' #- '{CRYPTO,stop_loss_hit}' #- '{CRYPTO,take_profit_hit}' = old_default;
  -- "FNO" is missing only where this ran for the first time, so a choice made later is never undone.
  UPDATE public.notification_preferences
     SET market_schedule_preferences = COALESCE(market_schedule_preferences, '{}'::jsonb) || jsonb_build_object('FNO', new_default->'FNO', 'MCX', new_default->'MCX'),
         selected_notification_markets = CASE WHEN 'IN' = ANY (selected_notification_markets) AND NOT 'FNO' = ANY (selected_notification_markets)
                                              THEN selected_notification_markets || ARRAY['FNO'] ELSE selected_notification_markets END
   WHERE NOT COALESCE(market_schedule_preferences, '{}'::jsonb) ? 'FNO';
  UPDATE public.notification_preferences SET selected_notification_markets = selected_notification_markets || ARRAY['FNO']
   WHERE market_schedule_preferences = new_default AND 'IN' = ANY (selected_notification_markets) AND NOT 'FNO' = ANY (selected_notification_markets)
     AND NOT EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'notify-market-sessions');

  -- Every day, because a special session can be on a weekend. A run without anything due reads no users.
  PERFORM cron.schedule('notify-market-sessions', '*/5 2-21 * * *', format($cmd$
    SELECT net.http_post(
      url := %L,
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', public.get_cron_secret()),
      body := '{}'::jsonb,
      timeout_milliseconds := 55000
    );
  $cmd$, base || '/notify-market-sessions'));

  UPDATE public.feature_flags SET enabled = true WHERE key = 'market_notices_enabled';
END $do$;
