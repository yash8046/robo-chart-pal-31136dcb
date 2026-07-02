
-- 1) Fix daily credit drift on free plans.
--    Root cause: ensure_credit_balance previously granted 5 daily credits on every
--    call regardless of plan. Free (starter) & Starter Plus users therefore
--    accumulated an extra 5/day on top of their 10-credit welcome bonus, causing
--    balances like 15 credits on a fresh Free account.
--    Fix: derive the correct daily quota from the current plan. Zero on Free/Starter
--    Plus. Idempotent for the same IST calendar date.

CREATE OR REPLACE FUNCTION public.ensure_credit_balance(_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  _today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  _sub record;
  _plan_monthly integer;
  _plan_daily integer;
  _cycle_key text;
BEGIN
  -- Ensure row exists with the 10-credit welcome bonus. Daily starts at 0;
  -- the plan-aware branch below tops it up ONLY for paid daily-eligible plans.
  INSERT INTO public.user_credit_balances (user_id, bonus_credits, bonus_expires_at, daily_credits, daily_credit_date)
  VALUES (_user_id, 10, now() + interval '30 days', 0, _today)
  ON CONFLICT (user_id) DO NOTHING;

  SELECT plan, billing_cycle_start, billing_cycle_end, monthly_credits, monthly_credits_used
    INTO _sub
    FROM public.user_subscriptions
   WHERE user_id = _user_id
   LIMIT 1;

  -- Plan-derived daily quota. Free/Starter Plus get NO daily credits — their
  -- only free credits are the one-time welcome bonus + ad rewards + top-ups.
  _plan_daily := CASE COALESCE(_sub.plan, 'starter')
    WHEN 'trader' THEN 5
    WHEN 'pro'    THEN 5
    ELSE 0
  END;

  -- Roll the daily bucket over per IST day. This is idempotent within the same
  -- day, so repeated calls cannot inflate the balance.
  UPDATE public.user_credit_balances
     SET daily_credits = _plan_daily,
         daily_credit_date = _today,
         updated_at = now()
   WHERE user_id = _user_id
     AND (daily_credit_date IS DISTINCT FROM _today
          OR daily_credits > _plan_daily);

  -- Monthly grant on billing cycle (unchanged behaviour).
  IF _sub.plan IS NOT NULL THEN
    _plan_monthly := CASE _sub.plan
      WHEN 'starter_plus' THEN 20
      WHEN 'trader'       THEN 100
      WHEN 'pro'          THEN 250
      ELSE 0
    END;

    IF _plan_monthly > 0
       AND _sub.billing_cycle_start IS NOT NULL
       AND _sub.billing_cycle_start <= now()
       AND (_sub.billing_cycle_end IS NULL OR _sub.billing_cycle_end > now()) THEN
      _cycle_key := to_char(_sub.billing_cycle_start, 'YYYY-MM-DD"T"HH24:MI:SSOF');

      IF NOT EXISTS (
        SELECT 1 FROM public.user_credit_balances
        WHERE user_id = _user_id AND monthly_period_key = _cycle_key
      ) THEN
        UPDATE public.user_credit_balances
           SET monthly_credits = _plan_monthly,
               monthly_period_key = _cycle_key,
               updated_at = now()
         WHERE user_id = _user_id;

        PERFORM set_config('app.system_downgrade', 'on', true);
        UPDATE public.user_subscriptions
           SET monthly_credits = _plan_monthly,
               monthly_credits_used = 0,
               updated_at = now()
         WHERE user_id = _user_id;
        PERFORM set_config('app.system_downgrade', 'off', true);
      END IF;
    END IF;
  END IF;
END;
$function$;

-- 2) Generalized fake-phone detector (algorithmic, not a blacklist).
--    Rejects: all-same-digit, <3 unique digits, purely ascending or descending
--    sequential digits, and lengths outside 10-15 (E.164 practical range).

CREATE OR REPLACE FUNCTION public.is_plausible_phone(_phone text)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
SET search_path TO 'public'
AS $$
DECLARE
  d text := regexp_replace(COALESCE(_phone, ''), '\D', '', 'g');
  n integer;
  unique_digits integer;
  ascending boolean := true;
  descending boolean := true;
  i integer;
  a integer;
  b integer;
BEGIN
  n := length(d);
  IF n < 10 OR n > 15 THEN
    RETURN false;
  END IF;

  -- Unique digit count
  SELECT count(DISTINCT ch) INTO unique_digits
    FROM (SELECT substring(d, g, 1) AS ch FROM generate_series(1, n) g) x;
  IF unique_digits < 3 THEN
    RETURN false;
  END IF;

  -- Sequential ascending/descending detection across the whole number
  FOR i IN 1..(n - 1) LOOP
    a := substring(d, i, 1)::int;
    b := substring(d, i + 1, 1)::int;
    IF b <> ((a + 1) % 10) THEN ascending := false; END IF;
    IF b <> ((a + 9) % 10) THEN descending := false; END IF;
  END LOOP;
  IF ascending OR descending THEN
    RETURN false;
  END IF;

  RETURN true;
END;
$$;

-- 3) Upgrade the onboarding trigger to use the plausibility check so bogus
--    numbers can never be persisted, even if the client is bypassed.

CREATE OR REPLACE FUNCTION public.enforce_onboarding_profile_completeness()
RETURNS trigger
LANGUAGE plpgsql
AS $function$
BEGIN
  IF NEW.onboarding_completed = true
     AND (OLD.onboarding_completed IS DISTINCT FROM true)
  THEN
    IF COALESCE(NULLIF(btrim(NEW.full_name), ''), NULL) IS NULL
       OR COALESCE(NULLIF(btrim(NEW.gender), ''), NULL) IS NULL
       OR COALESCE(NULLIF(btrim(NEW.contact_number), ''), NULL) IS NULL
       OR COALESCE(NULLIF(btrim(NEW.country), ''), NULL) IS NULL
       OR NEW.age IS NULL
       OR NEW.age < 1
       OR NEW.age > 120
    THEN
      RAISE EXCEPTION 'onboarding_incomplete: full_name, gender, contact_number, country and age are all required'
        USING ERRCODE = 'check_violation';
    END IF;

    IF NOT public.is_plausible_phone(NEW.contact_number) THEN
      RAISE EXCEPTION 'onboarding_invalid_phone: contact_number appears to be a fake or placeholder number'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

-- 4) Heal existing drift: any starter/starter_plus user whose daily_credits
--    exceed the plan's true quota gets normalized immediately. Safe (only
--    lowers daily bucket; never touches bonus/monthly/topup).
UPDATE public.user_credit_balances b
   SET daily_credits = 0,
       updated_at = now()
  FROM public.user_subscriptions s
 WHERE s.user_id = b.user_id
   AND COALESCE(s.plan, 'starter') IN ('starter', 'starter_plus')
   AND b.daily_credits > 0;
