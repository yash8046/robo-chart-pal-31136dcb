CREATE OR REPLACE FUNCTION public.assert_not_banned(_user_id uuid DEFAULT auth.uid())
RETURNS void
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF _user_id IS NULL THEN
    RAISE EXCEPTION 'unauthorized' USING ERRCODE = '28000';
  END IF;

  IF public.is_user_banned(_user_id) THEN
    RAISE EXCEPTION 'account_banned' USING ERRCODE = '28000';
  END IF;
END;
$$;

GRANT EXECUTE ON FUNCTION public.assert_not_banned(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.not_banned(_user_id uuid DEFAULT auth.uid())
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(_user_id IS NOT NULL AND NOT public.is_user_banned(_user_id), false)
$$;

GRANT EXECUTE ON FUNCTION public.not_banned(uuid) TO authenticated;

DO $$
DECLARE
  t text;
  tables text[] := ARRAY[
    'abuse_reports',
    'ai_daily_quotas',
    'ai_usage',
    'broadcast_notification_reads',
    'credit_ledger',
    'credit_reconciliation_failures',
    'daily_missions',
    'daily_xp_caps',
    'device_tokens',
    'experiment_assignments',
    'experiment_events',
    'google_play_purchases',
    'idempotency_keys',
    'limit_orders',
    'notification_preferences',
    'notifications',
    'order_execution_events',
    'paper_positions',
    'paper_trades',
    'portfolio_balance',
    'purchases',
    'sip_holdings',
    'sip_plans',
    'sip_transactions',
    'user_achievements',
    'user_credit_balances',
    'user_credits',
    'user_entitlements',
    'user_levels',
    'user_subscriptions',
    'user_watchlist',
    'watchlist_stocks'
  ];
BEGIN
  FOREACH t IN ARRAY tables LOOP
    IF to_regclass(format('public.%I', t)) IS NOT NULL THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
      EXECUTE format('DROP POLICY IF EXISTS "Banned users blocked" ON public.%I', t);
      EXECUTE format(
        'CREATE POLICY "Banned users blocked" ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING (public.not_banned(auth.uid()) OR public.is_admin(auth.uid())) WITH CHECK (public.not_banned(auth.uid()) OR public.is_admin(auth.uid()))',
        t
      );
    END IF;
  END LOOP;
END $$;

CREATE OR REPLACE FUNCTION public.check_in_streak(_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  today_ist date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  yesterday_ist date := today_ist - 1;
  cur_streak int := 1;
  best_streak int := 1;
  last_check date;
  result jsonb;
BEGIN
  PERFORM public.assert_not_banned(_user_id);
  IF _user_id <> auth.uid() AND NOT public.is_admin(auth.uid()) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  SELECT current_streak, longest_streak, last_check_in::date
  INTO cur_streak, best_streak, last_check
  FROM public.user_streaks
  WHERE user_id = _user_id;

  IF last_check = today_ist THEN
    RETURN jsonb_build_object('already_checked', true, 'current_streak', COALESCE(cur_streak, 1), 'longest_streak', COALESCE(best_streak, 1));
  END IF;

  IF last_check = yesterday_ist THEN
    cur_streak := COALESCE(cur_streak, 0) + 1;
  ELSE
    cur_streak := 1;
  END IF;
  best_streak := GREATEST(COALESCE(best_streak, 0), cur_streak);

  INSERT INTO public.user_streaks (user_id, current_streak, longest_streak, last_check_in)
  VALUES (_user_id, cur_streak, best_streak, now())
  ON CONFLICT (user_id) DO UPDATE SET
    current_streak = EXCLUDED.current_streak,
    longest_streak = EXCLUDED.longest_streak,
    last_check_in = EXCLUDED.last_check_in,
    updated_at = now();

  RETURN jsonb_build_object('already_checked', false, 'current_streak', cur_streak, 'longest_streak', best_streak);
END;
$$;