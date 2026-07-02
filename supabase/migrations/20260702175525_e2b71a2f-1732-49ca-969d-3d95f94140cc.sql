CREATE TABLE IF NOT EXISTS public.profile_onboarding_audit (
  id              bigserial PRIMARY KEY,
  user_id         uuid NOT NULL,
  op              text NOT NULL,
  transition      text NOT NULL,
  before_completed boolean,
  after_completed  boolean,
  before_values   jsonb,
  after_values    jsonb,
  user_region     text,
  account_country text,
  validation_result text NOT NULL,
  db_user         text NOT NULL DEFAULT session_user,
  db_role         text NOT NULL DEFAULT current_user,
  created_at      timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.profile_onboarding_audit TO authenticated;
GRANT ALL    ON public.profile_onboarding_audit TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.profile_onboarding_audit_id_seq TO service_role;
ALTER TABLE public.profile_onboarding_audit ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins read onboarding audit" ON public.profile_onboarding_audit;
CREATE POLICY "Admins read onboarding audit"
  ON public.profile_onboarding_audit FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'super_admin'));
CREATE INDEX IF NOT EXISTS idx_onboarding_audit_user       ON public.profile_onboarding_audit(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_onboarding_audit_transition ON public.profile_onboarding_audit(transition, created_at DESC);

CREATE OR REPLACE FUNCTION public.log_profile_onboarding_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE _transition text;
BEGIN
  IF TG_OP='INSERT' THEN
    _transition := CASE WHEN NEW.onboarding_completed THEN 'initial_true' ELSE 'initial_false' END;
  ELSE
    _transition := CASE
      WHEN OLD.onboarding_completed IS DISTINCT FROM NEW.onboarding_completed AND NEW.onboarding_completed     THEN 'false_to_true'
      WHEN OLD.onboarding_completed IS DISTINCT FROM NEW.onboarding_completed AND NOT NEW.onboarding_completed THEN 'true_to_false'
      WHEN NEW.onboarding_completed THEN 'remained_true'
      ELSE 'none' END;
  END IF;
  IF _transition='none' THEN RETURN NEW; END IF;
  INSERT INTO public.profile_onboarding_audit(
    user_id, op, transition, before_completed, after_completed,
    before_values, after_values, user_region, account_country, validation_result)
  VALUES (
    NEW.id, TG_OP, _transition,
    CASE WHEN TG_OP='UPDATE' THEN OLD.onboarding_completed END,
    NEW.onboarding_completed,
    CASE WHEN TG_OP='UPDATE' THEN jsonb_build_object(
      'full_name',OLD.full_name,'age',OLD.age,'gender',OLD.gender,
      'contact_number',OLD.contact_number,'country',OLD.country) END,
    jsonb_build_object(
      'full_name',NEW.full_name,'age',NEW.age,'gender',NEW.gender,
      'contact_number',NEW.contact_number,'country',NEW.country),
    NEW.user_region, NEW.account_country, 'accepted');
  RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS trg_log_profile_onboarding_change ON public.profiles;
CREATE TRIGGER trg_log_profile_onboarding_change
  AFTER INSERT OR UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.log_profile_onboarding_change();

CREATE TABLE IF NOT EXISTS public.credit_refill_audit (
  id                     bigserial PRIMARY KEY,
  user_id                uuid NOT NULL,
  plan                   text,
  previous_month_key     text,
  new_month_key          text NOT NULL,
  monthly_credits_before integer,
  monthly_credits_after  integer,
  reason                 text NOT NULL,
  billing_cycle_start    timestamptz,
  billing_cycle_end      timestamptz,
  created_at             timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.credit_refill_audit TO authenticated;
GRANT ALL    ON public.credit_refill_audit TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.credit_refill_audit_id_seq TO service_role;
ALTER TABLE public.credit_refill_audit ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users read own refill audit" ON public.credit_refill_audit;
CREATE POLICY "Users read own refill audit"
  ON public.credit_refill_audit FOR SELECT TO authenticated
  USING (auth.uid()=user_id OR public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'super_admin'));
CREATE INDEX IF NOT EXISTS idx_refill_audit_user ON public.credit_refill_audit(user_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.ensure_credit_balance(_user_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE
  _today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  _month_key text := to_char(now() AT TIME ZONE 'Asia/Kolkata','YYYY-MM');
  _sub record; _plan_monthly int; _plan_daily int;
  _prev_key text; _prev_credits int;
BEGIN
  INSERT INTO public.user_credit_balances (user_id, bonus_credits, bonus_expires_at, daily_credits, daily_credit_date)
  VALUES (_user_id, 10, now()+interval '30 days', 0, _today)
  ON CONFLICT (user_id) DO NOTHING;

  SELECT plan, billing_cycle_start, billing_cycle_end, monthly_credits, monthly_credits_used
    INTO _sub FROM public.user_subscriptions WHERE user_id=_user_id LIMIT 1;

  _plan_daily := CASE COALESCE(_sub.plan,'starter')
    WHEN 'starter_plus' THEN 5 WHEN 'trader' THEN 5 WHEN 'pro' THEN 5 ELSE 0 END;
  UPDATE public.user_credit_balances
     SET daily_credits=_plan_daily, daily_credit_date=_today, updated_at=now()
   WHERE user_id=_user_id
     AND (daily_credit_date IS DISTINCT FROM _today OR daily_credits > _plan_daily);

  IF _sub.plan IS NOT NULL THEN
    _plan_monthly := CASE _sub.plan
      WHEN 'starter_plus' THEN 20 WHEN 'trader' THEN 100 WHEN 'pro' THEN 250 ELSE 0 END;
    IF _plan_monthly > 0
       AND _sub.billing_cycle_start IS NOT NULL
       AND _sub.billing_cycle_start <= now()
       AND (_sub.billing_cycle_end IS NULL OR _sub.billing_cycle_end > now()) THEN

      SELECT monthly_period_key, monthly_credits
        INTO _prev_key, _prev_credits
        FROM public.user_credit_balances WHERE user_id=_user_id;

      IF _prev_key IS DISTINCT FROM _month_key THEN
        UPDATE public.user_credit_balances
           SET monthly_credits=_plan_monthly, monthly_period_key=_month_key, updated_at=now()
         WHERE user_id=_user_id;

        PERFORM set_config('app.system_downgrade','on', true);
        UPDATE public.user_subscriptions
           SET monthly_credits=_plan_monthly, monthly_credits_used=0, updated_at=now()
         WHERE user_id=_user_id;
        PERFORM set_config('app.system_downgrade','off', true);

        INSERT INTO public.credit_refill_audit(
          user_id, plan, previous_month_key, new_month_key,
          monthly_credits_before, monthly_credits_after, reason,
          billing_cycle_start, billing_cycle_end)
        VALUES (
          _user_id, _sub.plan, _prev_key, _month_key,
          _prev_credits, _plan_monthly,
          CASE WHEN _prev_key IS NULL THEN 'initial_grant'
               WHEN _prev_key < _month_key THEN 'month_rollover'
               ELSE 'key_repair' END,
          _sub.billing_cycle_start, _sub.billing_cycle_end);
      END IF;
    END IF;
  END IF;
END; $function$;

-- ---- Verification (auto-cleaned) -----------------------------------------
DO $verify$
DECLARE _uid uuid := gen_random_uuid(); _got boolean;
BEGIN
  INSERT INTO auth.users(id, instance_id, aud, role, email,
                         encrypted_password, email_confirmed_at, created_at, updated_at)
  VALUES (_uid, '00000000-0000-0000-0000-000000000000', 'authenticated','authenticated',
          'verify-'||_uid||'@example.invalid','',now(),now(),now());

  -- handle_new_user has now auto-created the profile row; upgrade it to a
  -- valid completed state for the null-out tests.
  UPDATE public.profiles
     SET full_name='Test User', age=30, gender='male', country='IN',
         contact_number='9845238176',
         onboarding_completed=true, onboarding_completed_at=now()
   WHERE id=_uid;

  BEGIN UPDATE public.profiles SET full_name=NULL WHERE id=_uid; _got:=false;
  EXCEPTION WHEN check_violation THEN _got:=true; END;
  IF NOT _got THEN RAISE EXCEPTION 'VERIFY FAILED: full_name'; END IF;
  RAISE NOTICE 'VERIFY OK: full_name=NULL rejected';

  BEGIN UPDATE public.profiles SET age=NULL WHERE id=_uid; _got:=false;
  EXCEPTION WHEN check_violation THEN _got:=true; END;
  IF NOT _got THEN RAISE EXCEPTION 'VERIFY FAILED: age'; END IF;
  RAISE NOTICE 'VERIFY OK: age=NULL rejected';

  BEGIN UPDATE public.profiles SET gender=NULL WHERE id=_uid; _got:=false;
  EXCEPTION WHEN check_violation THEN _got:=true; END;
  IF NOT _got THEN RAISE EXCEPTION 'VERIFY FAILED: gender'; END IF;
  RAISE NOTICE 'VERIFY OK: gender=NULL rejected';

  BEGIN UPDATE public.profiles SET contact_number=NULL WHERE id=_uid; _got:=false;
  EXCEPTION WHEN check_violation THEN _got:=true; END;
  IF NOT _got THEN RAISE EXCEPTION 'VERIFY FAILED: contact_number'; END IF;
  RAISE NOTICE 'VERIFY OK: contact_number=NULL rejected';

  BEGIN UPDATE public.profiles SET country=NULL WHERE id=_uid; _got:=false;
  EXCEPTION WHEN check_violation THEN _got:=true; END;
  IF NOT _got THEN RAISE EXCEPTION 'VERIFY FAILED: country'; END IF;
  RAISE NOTICE 'VERIFY OK: country=NULL rejected';

  DELETE FROM auth.users WHERE id=_uid;  -- cascades to profiles
END $verify$;