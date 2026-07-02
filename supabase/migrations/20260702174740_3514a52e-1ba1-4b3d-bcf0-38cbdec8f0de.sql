-- ============================================================================
-- Forensic fix: Onboarding completeness enforcement + monthly credit refill
-- ============================================================================

-- ---------------------------------------------------------------------------
-- Issue 1: Enforce onboarding completeness on ANY state where the flag is true
-- ---------------------------------------------------------------------------
-- Previous trigger only fired on the FALSE->TRUE transition, which meant:
--   (a) profiles marked complete before the trigger existed keep bogus state,
--   (b) any later UPDATE that nulls a required field on an already-completed
--       row passes silently.
-- New rule: whenever the row leaves the trigger with onboarding_completed=true
-- it MUST carry all required fields and a plausible phone number. This closes
-- both holes without touching client code paths.

CREATE OR REPLACE FUNCTION public.enforce_onboarding_profile_completeness()
RETURNS trigger
LANGUAGE plpgsql
AS $function$
BEGIN
  IF NEW.onboarding_completed = true THEN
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

-- Heal existing bad rows: any profile flagged complete but missing mandatory
-- fields is reverted to incomplete so the user is forced through onboarding
-- again on next login. No per-user hardcoding — the predicate is generic.
UPDATE public.profiles
   SET onboarding_completed = false,
       onboarding_completed_at = NULL
 WHERE onboarding_completed = true
   AND (
        full_name IS NULL OR btrim(full_name) = ''
     OR gender IS NULL OR btrim(gender) = ''
     OR contact_number IS NULL OR btrim(contact_number) = ''
     OR country IS NULL OR btrim(country) = ''
     OR age IS NULL OR age < 1 OR age > 120
     OR NOT public.is_plausible_phone(contact_number)
   );

-- ---------------------------------------------------------------------------
-- Issue 2: Monthly credit refill must be monthly, not per-billing-cycle
-- ---------------------------------------------------------------------------
-- Yearly-subscription users had monthly_period_key pinned to billing_cycle_start
-- (one value for 12 months), so the 20/100/250 monthly grant landed once a year.
-- Switch the key to an IST calendar-month token so every calendar month gets
-- exactly one grant regardless of monthly vs. yearly billing cadence.

CREATE OR REPLACE FUNCTION public.ensure_credit_balance(_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  _today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  _month_key text := to_char(now() AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM');
  _sub record;
  _plan_monthly integer;
  _plan_daily integer;
BEGIN
  INSERT INTO public.user_credit_balances (user_id, bonus_credits, bonus_expires_at, daily_credits, daily_credit_date)
  VALUES (_user_id, 10, now() + interval '30 days', 0, _today)
  ON CONFLICT (user_id) DO NOTHING;

  SELECT plan, billing_cycle_start, billing_cycle_end, monthly_credits, monthly_credits_used
    INTO _sub
    FROM public.user_subscriptions
   WHERE user_id = _user_id
   LIMIT 1;

  -- Daily quota per plan (unchanged: Free/Starter Plus = 0, Trader/Pro = 5).
  _plan_daily := CASE COALESCE(_sub.plan, 'starter')
    WHEN 'trader' THEN 5
    WHEN 'pro'    THEN 5
    ELSE 0
  END;

  UPDATE public.user_credit_balances
     SET daily_credits = _plan_daily,
         daily_credit_date = _today,
         updated_at = now()
   WHERE user_id = _user_id
     AND (daily_credit_date IS DISTINCT FROM _today
          OR daily_credits > _plan_daily);

  -- Monthly grant — keyed on the IST calendar month so yearly subscribers
  -- receive their allocation every month, not once per billing cycle.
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

      IF NOT EXISTS (
        SELECT 1 FROM public.user_credit_balances
        WHERE user_id = _user_id AND monthly_period_key = _month_key
      ) THEN
        UPDATE public.user_credit_balances
           SET monthly_credits = _plan_monthly,
               monthly_period_key = _month_key,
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

-- Heal balances that were stamped with the old cycle-based key so July's grant
-- lands on the next ensure_credit_balance call for every affected user.
UPDATE public.user_credit_balances
   SET monthly_period_key = NULL
 WHERE monthly_period_key IS NOT NULL
   AND monthly_period_key <> to_char(now() AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM')
   AND monthly_period_key ~ '^\d{4}-\d{2}-\d{2}T';  -- old ISO-timestamp keys only