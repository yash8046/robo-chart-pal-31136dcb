CREATE OR REPLACE FUNCTION public.admin_credits_summary()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  result jsonb;
BEGIN
  PERFORM public.assert_permission('panel.read.credits');

  SELECT jsonb_build_object(
    'total_users', (SELECT count(*) FROM public.user_credit_balances),
    'total_daily', COALESCE((SELECT sum(daily_credits) FROM public.user_credit_balances), 0),
    'total_monthly', COALESCE((SELECT sum(monthly_credits) FROM public.user_credit_balances), 0),
    'total_bonus', COALESCE((SELECT sum(CASE WHEN bonus_expires_at IS NULL OR bonus_expires_at > now() THEN bonus_credits ELSE 0 END) FROM public.user_credit_balances), 0),
    'total_purchased', COALESCE((SELECT sum(topup_credits) FROM public.user_credit_balances), 0),
    'used_today', COALESCE((SELECT sum(CASE WHEN kind = 'consume' AND created_at >= date_trunc('day', now()) THEN abs(delta) ELSE 0 END) FROM public.credit_ledger), 0),
    'used_month', COALESCE((SELECT sum(CASE WHEN kind = 'consume' AND created_at >= date_trunc('month', now()) THEN abs(delta) ELSE 0 END) FROM public.credit_ledger), 0),
    'plans', (SELECT COALESCE(jsonb_agg(to_jsonb(p)), '[]'::jsonb) FROM (
      SELECT COALESCE(s.plan, 'starter') AS plan, count(*) AS users
      FROM public.user_credit_balances b
      LEFT JOIN public.user_subscriptions s ON s.user_id = b.user_id
      GROUP BY COALESCE(s.plan, 'starter')
      ORDER BY count(*) DESC
    ) p)
  ) INTO result;

  RETURN result;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_top_credit_users(_limit int DEFAULT 25)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  result jsonb;
BEGIN
  PERFORM public.assert_permission('panel.read.credits');

  SELECT COALESCE(jsonb_agg(to_jsonb(t)), '[]'::jsonb) INTO result
  FROM (
    SELECT
      u.id,
      u.email,
      p.full_name,
      COALESCE(s.plan, 'starter') AS plan,
      (
        b.daily_credits + b.monthly_credits + b.topup_credits +
        CASE WHEN b.bonus_expires_at IS NULL OR b.bonus_expires_at > now() THEN b.bonus_credits ELSE 0 END
      ) AS total_credits,
      0 AS used
    FROM public.user_credit_balances b
    JOIN auth.users u ON u.id = b.user_id
    LEFT JOIN public.user_subscriptions s ON s.user_id = b.user_id
    LEFT JOIN public.profiles p ON p.id = b.user_id
    ORDER BY (
      b.daily_credits + b.monthly_credits + b.topup_credits +
      CASE WHEN b.bonus_expires_at IS NULL OR b.bonus_expires_at > now() THEN b.bonus_credits ELSE 0 END
    ) DESC
    LIMIT GREATEST(_limit, 1)
  ) t;

  RETURN result;
END;
$$;

CREATE OR REPLACE FUNCTION public.sync_legacy_credit_balance(_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _balance public.user_credit_balances%ROWTYPE;
  _active_bonus integer;
BEGIN
  SELECT * INTO _balance FROM public.user_credit_balances WHERE user_id = _user_id;
  IF FOUND THEN
    _active_bonus := CASE
      WHEN _balance.bonus_expires_at IS NULL OR _balance.bonus_expires_at > now() THEN _balance.bonus_credits
      ELSE 0
    END;

    INSERT INTO public.user_credits (user_id, credits)
    VALUES (_user_id, _balance.daily_credits + _balance.monthly_credits + _balance.topup_credits + _active_bonus)
    ON CONFLICT (user_id)
    DO UPDATE SET credits = EXCLUDED.credits, updated_at = now();

    INSERT INTO public.user_subscriptions (
      user_id,
      daily_credits,
      monthly_credits,
      bonus_credits,
      bonus_credits_expiry,
      purchased_credits
    ) VALUES (
      _user_id,
      _balance.daily_credits,
      _balance.monthly_credits,
      _active_bonus,
      _balance.bonus_expires_at,
      _balance.topup_credits
    )
    ON CONFLICT (user_id) DO UPDATE SET
      daily_credits = EXCLUDED.daily_credits,
      monthly_credits = EXCLUDED.monthly_credits,
      bonus_credits = EXCLUDED.bonus_credits,
      bonus_credits_expiry = EXCLUDED.bonus_credits_expiry,
      purchased_credits = EXCLUDED.purchased_credits,
      updated_at = now();
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_grant_credits(_user_id uuid, _amount integer, _reason text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _balance public.user_credit_balances%ROWTYPE;
  _remaining integer;
  _from_daily integer := 0;
  _from_monthly integer := 0;
  _from_bonus integer := 0;
  _from_topup integer := 0;
  _active_bonus integer;
  _total integer;
BEGIN
  PERFORM public.assert_permission('credits.grant');
  IF _amount = 0 THEN RAISE EXCEPTION 'amount must be non-zero'; END IF;

  PERFORM public.ensure_credit_balance(_user_id);
  PERFORM pg_advisory_xact_lock(public._uuid_advisory_key(_user_id));

  IF _amount > 0 THEN
    UPDATE public.user_credit_balances
    SET bonus_credits = bonus_credits + _amount,
        bonus_expires_at = COALESCE(bonus_expires_at, now() + interval '365 days'),
        updated_at = now()
    WHERE user_id = _user_id;
  ELSE
    SELECT * INTO _balance FROM public.user_credit_balances WHERE user_id = _user_id FOR UPDATE;
    _active_bonus := CASE
      WHEN _balance.bonus_expires_at IS NULL OR _balance.bonus_expires_at > now() THEN _balance.bonus_credits
      ELSE 0
    END;

    IF (_balance.daily_credits + _balance.monthly_credits + _active_bonus + _balance.topup_credits) < abs(_amount) THEN
      RAISE EXCEPTION 'insufficient credits';
    END IF;

    _remaining := abs(_amount);
    _from_bonus := LEAST(_active_bonus, _remaining);
    _remaining := _remaining - _from_bonus;
    _from_daily := LEAST(_balance.daily_credits, _remaining);
    _remaining := _remaining - _from_daily;
    _from_monthly := LEAST(_balance.monthly_credits, _remaining);
    _remaining := _remaining - _from_monthly;
    _from_topup := LEAST(_balance.topup_credits, _remaining);

    UPDATE public.user_credit_balances
    SET bonus_credits = CASE
          WHEN bonus_expires_at IS NULL OR bonus_expires_at > now() THEN bonus_credits - _from_bonus
          ELSE bonus_credits
        END,
        daily_credits = daily_credits - _from_daily,
        monthly_credits = monthly_credits - _from_monthly,
        topup_credits = topup_credits - _from_topup,
        updated_at = now()
    WHERE user_id = _user_id;
  END IF;

  SELECT * INTO _balance FROM public.user_credit_balances WHERE user_id = _user_id;
  _active_bonus := CASE
    WHEN _balance.bonus_expires_at IS NULL OR _balance.bonus_expires_at > now() THEN _balance.bonus_credits
    ELSE 0
  END;
  _total := _balance.daily_credits + _balance.monthly_credits + _active_bonus + _balance.topup_credits;

  INSERT INTO public.admin_audit_logs (actor_id, action, target_type, target_id, metadata)
  VALUES (
    auth.uid(),
    'grant_credits',
    'user',
    _user_id::text,
    jsonb_build_object(
      'amount', _amount,
      'reason', _reason,
      'balance_after', _total,
      'source', 'user_credit_balances'
    )
  );

  PERFORM public.sync_legacy_credit_balance(_user_id);

  RETURN jsonb_build_object(
    'ok', true,
    'balance', jsonb_build_object(
      'daily', _balance.daily_credits,
      'monthly', _balance.monthly_credits,
      'bonus', _active_bonus,
      'topup', _balance.topup_credits,
      'total', _total
    )
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.admin_credits_summary() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_top_credit_users(int) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_grant_credits(uuid, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_credits_summary() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_top_credit_users(int) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_grant_credits(uuid, integer, text) TO authenticated;