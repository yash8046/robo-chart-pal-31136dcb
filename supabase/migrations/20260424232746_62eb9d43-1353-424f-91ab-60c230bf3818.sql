CREATE TABLE IF NOT EXISTS public.google_play_purchases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  product_id text NOT NULL,
  product_type text NOT NULL CHECK (product_type IN ('subs', 'inapp')),
  purchase_token text NOT NULL UNIQUE,
  order_id text,
  purchase_state text NOT NULL DEFAULT 'pending',
  acknowledged boolean NOT NULL DEFAULT false,
  consumed boolean NOT NULL DEFAULT false,
  verified_at timestamptz,
  expires_at timestamptz,
  raw_response jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.google_play_purchases ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users read own google play purchases"
ON public.google_play_purchases
FOR SELECT
TO authenticated
USING (auth.uid() = user_id);

CREATE POLICY "Service role manages google play purchases"
ON public.google_play_purchases
FOR ALL
TO public
USING (auth.role() = 'service_role')
WITH CHECK (auth.role() = 'service_role');

CREATE TABLE IF NOT EXISTS public.user_entitlements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE,
  plan text NOT NULL DEFAULT 'starter' CHECK (plan IN ('starter', 'starter_plus', 'trader', 'pro')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'expired', 'cancelled', 'grace')),
  source text NOT NULL DEFAULT 'free',
  product_id text,
  purchase_token text,
  current_period_start timestamptz,
  current_period_end timestamptz,
  last_credit_allocation_period text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.user_entitlements ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users read own entitlements"
ON public.user_entitlements
FOR SELECT
TO authenticated
USING (auth.uid() = user_id);

CREATE POLICY "Service role manages entitlements"
ON public.user_entitlements
FOR ALL
TO public
USING (auth.role() = 'service_role')
WITH CHECK (auth.role() = 'service_role');

CREATE TABLE IF NOT EXISTS public.user_credit_balances (
  user_id uuid PRIMARY KEY,
  daily_credits integer NOT NULL DEFAULT 0 CHECK (daily_credits >= 0),
  monthly_credits integer NOT NULL DEFAULT 0 CHECK (monthly_credits >= 0),
  topup_credits integer NOT NULL DEFAULT 0 CHECK (topup_credits >= 0),
  bonus_credits integer NOT NULL DEFAULT 0 CHECK (bonus_credits >= 0),
  daily_credit_date date,
  monthly_period_key text,
  bonus_expires_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.user_credit_balances ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users read own credit balances"
ON public.user_credit_balances
FOR SELECT
TO authenticated
USING (auth.uid() = user_id);

CREATE POLICY "Service role manages credit balances"
ON public.user_credit_balances
FOR ALL
TO public
USING (auth.role() = 'service_role')
WITH CHECK (auth.role() = 'service_role');

CREATE TABLE IF NOT EXISTS public.credit_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  type text NOT NULL CHECK (type IN ('subscription', 'daily', 'topup', 'usage', 'bonus', 'refund', 'adjustment')),
  bucket text NOT NULL CHECK (bucket IN ('daily', 'monthly', 'topup', 'bonus', 'mixed')),
  amount integer NOT NULL,
  source text NOT NULL,
  reference_id text NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, type, reference_id)
);

ALTER TABLE public.credit_ledger ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users read own credit ledger"
ON public.credit_ledger
FOR SELECT
TO authenticated
USING (auth.uid() = user_id);

CREATE POLICY "Service role manages credit ledger"
ON public.credit_ledger
FOR ALL
TO public
USING (auth.role() = 'service_role')
WITH CHECK (auth.role() = 'service_role');

CREATE OR REPLACE FUNCTION public.ensure_credit_balance(_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.user_credit_balances (user_id, bonus_credits, bonus_expires_at)
  VALUES (_user_id, 10, now() + interval '30 days')
  ON CONFLICT (user_id) DO NOTHING;
END;
$$;

CREATE OR REPLACE FUNCTION public.grant_credits(
  _user_id uuid,
  _type text,
  _bucket text,
  _amount integer,
  _source text,
  _reference_id text,
  _metadata jsonb DEFAULT '{}'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _balance public.user_credit_balances%ROWTYPE;
BEGIN
  IF auth.role() <> 'service_role' THEN
    RETURN jsonb_build_object('error', 'forbidden');
  END IF;

  IF _amount <= 0 THEN
    RETURN jsonb_build_object('error', 'invalid_amount');
  END IF;

  PERFORM public.ensure_credit_balance(_user_id);
  PERFORM pg_advisory_xact_lock(hashtext(_user_id::text || ':' || _reference_id));

  INSERT INTO public.credit_ledger (user_id, type, bucket, amount, source, reference_id, metadata)
  VALUES (_user_id, _type, _bucket, _amount, _source, _reference_id, _metadata)
  ON CONFLICT (user_id, type, reference_id) DO NOTHING;

  IF NOT FOUND THEN
    SELECT * INTO _balance FROM public.user_credit_balances WHERE user_id = _user_id;
    RETURN jsonb_build_object('result', 'duplicate', 'balance', jsonb_build_object(
      'daily', _balance.daily_credits,
      'monthly', _balance.monthly_credits,
      'topup', _balance.topup_credits,
      'bonus', _balance.bonus_credits,
      'total', _balance.daily_credits + _balance.monthly_credits + _balance.topup_credits + _balance.bonus_credits
    ));
  END IF;

  IF _bucket = 'daily' THEN
    UPDATE public.user_credit_balances
    SET daily_credits = daily_credits + _amount, updated_at = now()
    WHERE user_id = _user_id;
  ELSIF _bucket = 'monthly' THEN
    UPDATE public.user_credit_balances
    SET monthly_credits = monthly_credits + _amount, updated_at = now()
    WHERE user_id = _user_id;
  ELSIF _bucket = 'topup' THEN
    UPDATE public.user_credit_balances
    SET topup_credits = topup_credits + _amount, updated_at = now()
    WHERE user_id = _user_id;
  ELSIF _bucket = 'bonus' THEN
    UPDATE public.user_credit_balances
    SET bonus_credits = bonus_credits + _amount, updated_at = now()
    WHERE user_id = _user_id;
  ELSE
    RETURN jsonb_build_object('error', 'invalid_bucket');
  END IF;

  SELECT * INTO _balance FROM public.user_credit_balances WHERE user_id = _user_id;
  RETURN jsonb_build_object('result', 'success', 'balance', jsonb_build_object(
    'daily', _balance.daily_credits,
    'monthly', _balance.monthly_credits,
    'topup', _balance.topup_credits,
    'bonus', _balance.bonus_credits,
    'total', _balance.daily_credits + _balance.monthly_credits + _balance.topup_credits + _balance.bonus_credits
  ));
END;
$$;

CREATE OR REPLACE FUNCTION public.consume_credits(
  _user_id uuid,
  _amount integer,
  _source text,
  _reference_id text,
  _metadata jsonb DEFAULT '{}'::jsonb
)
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
BEGIN
  IF auth.role() <> 'service_role' THEN
    RETURN jsonb_build_object('error', 'forbidden');
  END IF;

  IF _amount <= 0 THEN
    RETURN jsonb_build_object('error', 'invalid_amount');
  END IF;

  PERFORM public.ensure_credit_balance(_user_id);
  PERFORM pg_advisory_xact_lock(hashtext(_user_id::text || ':' || _reference_id));

  IF EXISTS (SELECT 1 FROM public.credit_ledger WHERE user_id = _user_id AND type = 'usage' AND reference_id = _reference_id) THEN
    SELECT * INTO _balance FROM public.user_credit_balances WHERE user_id = _user_id;
    RETURN jsonb_build_object('result', 'duplicate', 'balance', jsonb_build_object(
      'daily', _balance.daily_credits,
      'monthly', _balance.monthly_credits,
      'topup', _balance.topup_credits,
      'bonus', _balance.bonus_credits,
      'total', _balance.daily_credits + _balance.monthly_credits + _balance.topup_credits + _balance.bonus_credits
    ));
  END IF;

  SELECT * INTO _balance FROM public.user_credit_balances WHERE user_id = _user_id FOR UPDATE;

  IF (_balance.daily_credits + _balance.monthly_credits + _balance.bonus_credits + _balance.topup_credits) < _amount THEN
    RETURN jsonb_build_object('error', 'insufficient_credits', 'total', _balance.daily_credits + _balance.monthly_credits + _balance.bonus_credits + _balance.topup_credits);
  END IF;

  _remaining := _amount;
  _from_daily := LEAST(_balance.daily_credits, _remaining);
  _remaining := _remaining - _from_daily;
  _from_monthly := LEAST(_balance.monthly_credits, _remaining);
  _remaining := _remaining - _from_monthly;
  _from_bonus := LEAST(_balance.bonus_credits, _remaining);
  _remaining := _remaining - _from_bonus;
  _from_topup := LEAST(_balance.topup_credits, _remaining);

  UPDATE public.user_credit_balances
  SET daily_credits = daily_credits - _from_daily,
      monthly_credits = monthly_credits - _from_monthly,
      bonus_credits = bonus_credits - _from_bonus,
      topup_credits = topup_credits - _from_topup,
      updated_at = now()
  WHERE user_id = _user_id;

  INSERT INTO public.credit_ledger (user_id, type, bucket, amount, source, reference_id, metadata)
  VALUES (_user_id, 'usage', 'mixed', -_amount, _source, _reference_id,
          _metadata || jsonb_build_object('daily', _from_daily, 'monthly', _from_monthly, 'bonus', _from_bonus, 'topup', _from_topup));

  SELECT * INTO _balance FROM public.user_credit_balances WHERE user_id = _user_id;
  RETURN jsonb_build_object('result', 'success', 'balance', jsonb_build_object(
    'daily', _balance.daily_credits,
    'monthly', _balance.monthly_credits,
    'topup', _balance.topup_credits,
    'bonus', _balance.bonus_credits,
    'total', _balance.daily_credits + _balance.monthly_credits + _balance.topup_credits + _balance.bonus_credits
  ));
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
BEGIN
  SELECT * INTO _balance FROM public.user_credit_balances WHERE user_id = _user_id;
  IF FOUND THEN
    INSERT INTO public.user_credits (user_id, credits)
    VALUES (_user_id, _balance.daily_credits + _balance.monthly_credits + _balance.topup_credits + _balance.bonus_credits)
    ON CONFLICT (user_id)
    DO UPDATE SET credits = EXCLUDED.credits, updated_at = now();

    UPDATE public.user_subscriptions
    SET purchased_credits = _balance.topup_credits,
        monthly_credits = _balance.monthly_credits,
        daily_credits = _balance.daily_credits,
        updated_at = now()
    WHERE user_id = _user_id;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.enforce_sip_plan_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _plan text;
  _active_count integer;
  _limit integer;
BEGIN
  SELECT COALESCE(e.plan, s.plan, 'starter') INTO _plan
  FROM public.user_subscriptions s
  LEFT JOIN public.user_entitlements e ON e.user_id = s.user_id AND e.status IN ('active', 'grace')
  WHERE s.user_id = NEW.user_id
  LIMIT 1;

  _limit := CASE COALESCE(_plan, 'starter')
    WHEN 'starter' THEN 5
    WHEN 'starter_plus' THEN 10
    ELSE NULL
  END;

  IF _limit IS NOT NULL AND NEW.status = 'active' THEN
    SELECT count(*) INTO _active_count
    FROM public.sip_plans
    WHERE user_id = NEW.user_id
      AND status = 'active'
      AND id IS DISTINCT FROM NEW.id;

    IF _active_count >= _limit THEN
      RAISE EXCEPTION 'SIP plan limit reached for current plan.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS enforce_sip_plan_limit_trigger ON public.sip_plans;
CREATE TRIGGER enforce_sip_plan_limit_trigger
BEFORE INSERT OR UPDATE ON public.sip_plans
FOR EACH ROW
EXECUTE FUNCTION public.enforce_sip_plan_limit();

INSERT INTO public.user_credit_balances (user_id, bonus_credits, topup_credits, updated_at)
SELECT uc.user_id, 0, GREATEST(uc.credits, 0), now()
FROM public.user_credits uc
ON CONFLICT (user_id) DO NOTHING;

INSERT INTO public.user_entitlements (user_id, plan, status, source, created_at, updated_at)
SELECT user_id, plan, 'active', 'legacy', now(), now()
FROM public.user_subscriptions
ON CONFLICT (user_id) DO NOTHING;