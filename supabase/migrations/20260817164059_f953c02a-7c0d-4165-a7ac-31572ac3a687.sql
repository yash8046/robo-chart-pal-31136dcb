DO $$
DECLARE
  u uuid := 'ccd91d59-0315-4716-932c-bd161927106e';
  cs timestamptz := '2026-08-17T15:24:11.769Z';
  ce timestamptz := '2026-09-17T15:23:30.343Z';
BEGIN
  PERFORM set_config('app.system_downgrade', 'on', true);

  UPDATE public.user_entitlements
  SET plan = 'trader', status = 'active', source = 'google_play',
      product_id = 'algo_299',
      purchase_token = 'oecggdhcdgpfemhgadockagb.AO-J1OzF9hESlp6z-j7r9zeU5SBgghqc8QkRX2RJcSlTVHT2Vctvahlp0QY3IKR--0VDvx16Rw7m8q1-JJAVCyH2BzlaUyW7pQ',
      current_period_start = cs, current_period_end = ce,
      updated_at = now()
  WHERE user_id = u;

  UPDATE public.user_subscriptions
  SET plan = 'trader', monthly_credits = 100, monthly_credits_used = 0,
      daily_credits = 5, daily_credits_used = 0,
      billing_cycle_start = cs, billing_cycle_end = ce, updated_at = now()
  WHERE user_id = u;

  UPDATE public.user_credit_balances
  SET monthly_credits = 100, daily_credits = 5,
      daily_credit_date = (now() AT TIME ZONE 'Asia/Kolkata')::date,
      updated_at = now()
  WHERE user_id = u;

  PERFORM public.sync_legacy_credit_balance(u);
  PERFORM set_config('app.system_downgrade', 'off', true);
END $$;