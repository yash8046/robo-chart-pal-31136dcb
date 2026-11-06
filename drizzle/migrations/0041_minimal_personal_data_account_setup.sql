ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS minimal_personal_data_setup boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN public.profiles.minimal_personal_data_setup IS 'Account setup without demographic collection; does not change trading, billing or entitlement authorization.';
CREATE OR REPLACE FUNCTION public.enforce_onboarding_profile_completeness()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $function$
BEGIN
  IF NEW.contact_number IS NOT NULL AND btrim(NEW.contact_number) <> '' THEN
    IF NOT public.is_plausible_phone(NEW.contact_number, NEW.country) THEN
      RAISE EXCEPTION 'onboarding_invalid_phone: contact_number appears to be a fake or placeholder number' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  IF NEW.onboarding_completed = true AND NOT NEW.minimal_personal_data_setup THEN
    IF NULLIF(btrim(NEW.full_name), '') IS NULL OR NULLIF(btrim(NEW.gender), '') IS NULL OR NULLIF(btrim(NEW.country), '') IS NULL OR NEW.age IS NULL OR NEW.age < 1 OR NEW.age > 120 THEN
      RAISE EXCEPTION 'onboarding_incomplete: full_name, gender, country and age are required' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;
CREATE OR REPLACE FUNCTION public.complete_minimal_account_setup()
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $function$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  UPDATE public.profiles SET minimal_personal_data_setup = true, onboarding_completed = true, onboarding_completed_at = COALESCE(onboarding_completed_at, now()) WHERE id = auth.uid();
  IF NOT FOUND THEN RAISE EXCEPTION 'Account setup unavailable'; END IF;
END;
$function$;
REVOKE ALL ON FUNCTION public.complete_minimal_account_setup() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.complete_minimal_account_setup() TO authenticated, service_role;