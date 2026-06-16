
-- ── 1) Add optional age to profiles ──
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS age integer;

ALTER TABLE public.profiles
  DROP CONSTRAINT IF EXISTS profiles_age_check;
ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_age_check
  CHECK (age IS NULL OR (age >= 1 AND age <= 120));

-- ── 2) Daily credits on plan activation / upgrade ──
-- Refills daily bucket whenever it's stale (new IST day) OR lower than the
-- plan's daily allowance (covers brand-new activation while daily_credit_date
-- is already today from the free plan).
CREATE OR REPLACE FUNCTION public.ensure_credit_balance(_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  _today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  _plan text;
  _daily_amount integer;
BEGIN
  UPDATE public.user_entitlements
  SET status = 'expired', updated_at = now()
  WHERE user_id = _user_id
    AND status = 'active'
    AND current_period_end IS NOT NULL
    AND current_period_end < now();

  SELECT COALESCE(e.plan, 'starter') INTO _plan
  FROM public.user_entitlements e
  WHERE e.user_id = _user_id AND e.status = 'active'
  ORDER BY e.updated_at DESC
  LIMIT 1;

  IF _plan IS NULL THEN _plan := 'starter'; END IF;
  _daily_amount := CASE WHEN _plan = 'starter' THEN 0 ELSE 5 END;

  INSERT INTO public.user_credit_balances (user_id, bonus_credits, bonus_expires_at, daily_credits, daily_credit_date)
  VALUES (_user_id, 10, now() + interval '30 days', _daily_amount, _today)
  ON CONFLICT (user_id) DO NOTHING;

  -- Date rollover OR plan upgrade (current daily < new plan's allowance)
  UPDATE public.user_credit_balances
  SET daily_credits = _daily_amount,
      daily_credit_date = _today,
      updated_at = now()
  WHERE user_id = _user_id
    AND (
      daily_credit_date IS DISTINCT FROM _today
      OR daily_credits < _daily_amount
    );

  IF _plan = 'starter' THEN
    UPDATE public.user_credit_balances
    SET daily_credits = 0,
        monthly_credits = 0,
        updated_at = now()
    WHERE user_id = _user_id
      AND (daily_credits > 0 OR monthly_credits > 0);
  END IF;
END;
$function$;

-- One-shot backfill: refill daily credits for any active paid user that has
-- daily_credits = 0 today.
UPDATE public.user_credit_balances ucb
SET daily_credits = 5,
    daily_credit_date = (now() AT TIME ZONE 'Asia/Kolkata')::date,
    updated_at = now()
WHERE ucb.daily_credits < 5
  AND EXISTS (
    SELECT 1 FROM public.user_entitlements e
    WHERE e.user_id = ucb.user_id
      AND e.status = 'active'
      AND COALESCE(e.plan, 'starter') <> 'starter'
      AND (e.current_period_end IS NULL OR e.current_period_end > now())
  );

-- ── 3) Cap device tokens to 2 most recent per user ──
CREATE OR REPLACE FUNCTION public.register_device_token(
  _user_id uuid,
  _token text,
  _platform text,
  _device_info jsonb DEFAULT '{}'::jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  -- Reassign this token to current user if it already exists elsewhere
  DELETE FROM public.device_tokens
  WHERE token = _token AND user_id <> _user_id;

  INSERT INTO public.device_tokens (user_id, token, platform, device_info, last_seen_at)
  VALUES (_user_id, _token, _platform, _device_info, now())
  ON CONFLICT (token)
  DO UPDATE SET
    user_id = EXCLUDED.user_id,
    platform = EXCLUDED.platform,
    device_info = EXCLUDED.device_info,
    last_seen_at = now();

  -- Keep only the 2 most-recently-seen tokens for this user.
  -- Older tokens are evicted so the user receives push on at most 2 devices,
  -- and a new login on a 3rd device replaces the oldest one.
  DELETE FROM public.device_tokens
  WHERE user_id = _user_id
    AND id NOT IN (
      SELECT id FROM public.device_tokens
      WHERE user_id = _user_id
      ORDER BY last_seen_at DESC, created_at DESC
      LIMIT 2
    );
END;
$function$;

-- One-shot cleanup: prune existing users currently over the 2-token cap.
DELETE FROM public.device_tokens d
WHERE d.id NOT IN (
  SELECT id FROM (
    SELECT id,
           ROW_NUMBER() OVER (PARTITION BY user_id ORDER BY last_seen_at DESC, created_at DESC) AS rn
    FROM public.device_tokens
  ) ranked
  WHERE rn <= 2
);
