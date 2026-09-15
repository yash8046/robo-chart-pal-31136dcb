CREATE OR REPLACE FUNCTION public.sync_legacy_credit_balance(_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  _b public.user_credit_balances%ROWTYPE;
  _active_bonus integer;
  _total integer;
  _sub_daily integer;
  _sub_monthly integer;
  _legacy_day date;
  _canonical_day date;
BEGIN
  PERFORM set_config('app.skip_legacy_sync', 'on', true);
  PERFORM set_config('app.system_downgrade', 'on', true);

  SELECT * INTO _b
  FROM public.user_credit_balances
  WHERE user_id = _user_id;
  IF NOT FOUND THEN RETURN; END IF;

  _active_bonus := CASE
    WHEN _b.bonus_expires_at IS NULL OR _b.bonus_expires_at > now() THEN _b.bonus_credits
    ELSE 0
  END;
  _total := _b.daily_credits + _b.monthly_credits + _active_bonus + _b.topup_credits;
  _canonical_day := _b.daily_credit_date;

  INSERT INTO public.user_credits (user_id, credits, updated_at)
  VALUES (_user_id, _total, now())
  ON CONFLICT (user_id) DO UPDATE
  SET credits = EXCLUDED.credits, updated_at = now();

  SELECT daily_credits,
         monthly_credits,
         (daily_credits_reset_at AT TIME ZONE 'Asia/Kolkata')::date
    INTO _sub_daily, _sub_monthly, _legacy_day
  FROM public.user_subscriptions
  WHERE user_id = _user_id;

  UPDATE public.user_subscriptions
  SET bonus_credits = _active_bonus,
      bonus_credits_expiry = _b.bonus_expires_at,
      purchased_credits = _b.topup_credits,
      daily_credits_used = GREATEST(0, COALESCE(_sub_daily, 0) - _b.daily_credits),
      monthly_credits_used = GREATEST(0, COALESCE(_sub_monthly, 0) - _b.monthly_credits),
      daily_credits_reset_at = CASE
        WHEN _canonical_day IS NOT NULL AND _legacy_day IS DISTINCT FROM _canonical_day
          THEN (_canonical_day::timestamp AT TIME ZONE 'Asia/Kolkata')
        ELSE daily_credits_reset_at
      END,
      daily_insight_count = CASE
        WHEN _canonical_day IS NOT NULL AND _legacy_day IS DISTINCT FROM _canonical_day THEN 0
        ELSE daily_insight_count
      END,
      daily_backtest_count = CASE
        WHEN _canonical_day IS NOT NULL AND _legacy_day IS DISTINCT FROM _canonical_day THEN 0
        ELSE daily_backtest_count
      END,
      daily_us_insight_count = CASE
        WHEN _canonical_day IS NOT NULL AND _legacy_day IS DISTINCT FROM _canonical_day THEN 0
        ELSE daily_us_insight_count
      END,
      updated_at = now()
  WHERE user_id = _user_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.sync_legacy_credit_balance(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sync_legacy_credit_balance(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.allocate_daily_credits_for_all()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  _seeded integer := 0;
  _updated integer := 0;
  _synced integer := 0;
  r record;
BEGIN
  WITH paid AS (
    SELECT DISTINCT u.user_id FROM (
      SELECT e.user_id FROM public.user_entitlements e
       WHERE e.status = 'active' AND e.plan IS DISTINCT FROM 'starter'
      UNION
      SELECT s.user_id FROM public.user_subscriptions s
       WHERE s.plan IS DISTINCT FROM 'starter'
         AND (s.billing_cycle_end IS NULL OR s.billing_cycle_end > now())
    ) u
  ), ins AS (
    INSERT INTO public.user_credit_balances (user_id, daily_credits, daily_credit_date)
    SELECT p.user_id, 0, NULL FROM paid p
    ON CONFLICT (user_id) DO NOTHING
    RETURNING 1
  )
  SELECT count(*) INTO _seeded FROM ins;

  WITH due AS (
    SELECT b.user_id,
           CASE public.effective_paid_plan(b.user_id)
             WHEN 'starter_plus' THEN 5
             WHEN 'trader' THEN 5
             WHEN 'pro' THEN 5
             ELSE 0
           END AS amount
      FROM public.user_credit_balances b
     WHERE b.daily_credit_date IS DISTINCT FROM _today
  ), upd AS (
    UPDATE public.user_credit_balances b
       SET daily_credits = d.amount,
           daily_credit_date = _today,
           updated_at = now()
      FROM due d
     WHERE b.user_id = d.user_id
       AND d.amount > 0
    RETURNING b.user_id
  )
  SELECT count(*) INTO _updated FROM upd;

  FOR r IN
    SELECT DISTINCT u.user_id FROM (
      SELECT e.user_id FROM public.user_entitlements e
       WHERE e.status = 'active' AND e.plan IS DISTINCT FROM 'starter'
      UNION
      SELECT s.user_id FROM public.user_subscriptions s
       WHERE s.plan IS DISTINCT FROM 'starter'
         AND (s.billing_cycle_end IS NULL OR s.billing_cycle_end > now())
    ) u
  LOOP
    PERFORM public.sync_legacy_credit_balance(r.user_id);
    _synced := _synced + 1;
  END LOOP;

  RETURN jsonb_build_object(
    'date', _today,
    'balances_created', _seeded,
    'users_refilled', _updated,
    'legacy_balances_synced', _synced
  );
END;
$$;

REVOKE ALL ON FUNCTION public.allocate_daily_credits_for_all() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.allocate_daily_credits_for_all() TO service_role;

SELECT public.allocate_daily_credits_for_all();