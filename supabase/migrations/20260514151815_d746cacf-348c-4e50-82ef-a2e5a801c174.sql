CREATE OR REPLACE FUNCTION public.not_banned(_user_id uuid DEFAULT auth.uid())
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(_user_id IS NOT NULL AND NOT public.is_user_banned(_user_id), false)
$$;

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

GRANT EXECUTE ON FUNCTION public.not_banned(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.assert_not_banned(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.block_banned_account_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  acting_user uuid := auth.uid();
BEGIN
  IF auth.role() = 'service_role' THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  IF acting_user IS NULL THEN
    RAISE EXCEPTION 'unauthorized' USING ERRCODE = '28000';
  END IF;

  IF public.is_admin(acting_user) THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  IF public.is_user_banned(acting_user) THEN
    RAISE EXCEPTION 'account_banned' USING ERRCODE = '28000';
  END IF;

  RETURN COALESCE(NEW, OLD);
END;
$$;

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
    'profiles',
    'purchases',
    'sip_holdings',
    'sip_plans',
    'sip_transactions',
    'user_achievements',
    'user_credit_balances',
    'user_credits',
    'user_entitlements',
    'user_levels',
    'user_roles',
    'user_streaks',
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

      EXECUTE format('DROP TRIGGER IF EXISTS trg_block_banned_account_mutation ON public.%I', t);
      EXECUTE format(
        'CREATE TRIGGER trg_block_banned_account_mutation BEFORE INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.block_banned_account_mutation()',
        t
      );
    END IF;
  END LOOP;
END $$;

CREATE OR REPLACE FUNCTION public.check_my_ban_status()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  result jsonb;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN jsonb_build_object('is_banned', false);
  END IF;

  SELECT jsonb_build_object(
    'is_banned', true,
    'reason', reason,
    'expires_at', expires_at,
    'banned_at', banned_at
  )
  INTO result
  FROM public.user_bans
  WHERE user_id = auth.uid()
    AND (expires_at IS NULL OR expires_at > now())
  LIMIT 1;

  RETURN COALESCE(result, jsonb_build_object('is_banned', false));
END;
$$;

GRANT EXECUTE ON FUNCTION public.check_my_ban_status() TO authenticated;

CREATE OR REPLACE FUNCTION public.award_xp(_user_id uuid, _amount integer)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _current_xp integer;
  _current_level integer;
  _new_xp integer;
  _new_level integer;
  _new_tag text;
  _xp_for_level numeric;
BEGIN
  IF auth.uid() IS DISTINCT FROM _user_id THEN
    RETURN jsonb_build_object('error', 'forbidden');
  END IF;
  PERFORM public.assert_not_banned(_user_id);

  IF _amount <= 0 THEN
    RETURN jsonb_build_object('error', 'invalid amount');
  END IF;

  SELECT xp, level INTO _current_xp, _current_level
  FROM user_levels WHERE user_id = _user_id;

  IF NOT FOUND THEN
    INSERT INTO user_levels (user_id, xp, level, tag)
    VALUES (_user_id, _amount, 1, 'Beginner');
    _current_xp := 0;
    _current_level := 1;
  END IF;

  _new_xp := COALESCE(_current_xp, 0) + _amount;
  _new_level := 1;
  LOOP
    _xp_for_level := 50.0 * power(_new_level::numeric, 1.5);
    EXIT WHEN _new_xp < _xp_for_level;
    _new_level := _new_level + 1;
  END LOOP;

  _new_tag := CASE
    WHEN _new_level >= 200 THEN 'Immortal'
    WHEN _new_level >= 150 THEN 'Mythic'
    WHEN _new_level >= 100 THEN 'Grandmaster'
    WHEN _new_level >= 75 THEN 'Master'
    WHEN _new_level >= 50 THEN 'Expert'
    WHEN _new_level >= 30 THEN 'Pro'
    WHEN _new_level >= 15 THEN 'Intermediate'
    WHEN _new_level >= 8  THEN 'Amateur'
    WHEN _new_level >= 3  THEN 'Rookie'
    ELSE 'Beginner'
  END;

  UPDATE user_levels
  SET xp = _new_xp, level = _new_level, tag = _new_tag, updated_at = now()
  WHERE user_id = _user_id;

  RETURN jsonb_build_object(
    'xp', _new_xp, 'level', _new_level, 'tag', _new_tag,
    'prev_level', COALESCE(_current_level, 1)
  );
END;
$$;