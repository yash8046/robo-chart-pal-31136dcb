SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname IN ('expire-overdue-subscriptions-hourly','expire-overdue-subscriptions');

SELECT cron.schedule(
  'expire-overdue-subscriptions-daily',
  '0 0 * * *',
  $$ SELECT public.expire_overdue_subscriptions(); $$
);