CREATE OR REPLACE FUNCTION public.enforce_onboarding_profile_completeness()
RETURNS trigger
LANGUAGE plpgsql
AS $function$
BEGIN
  IF NEW.contact_number IS NOT NULL AND btrim(NEW.contact_number) <> '' THEN
    IF NOT public.is_plausible_phone(NEW.contact_number, NEW.country) THEN
      RAISE EXCEPTION 'onboarding_invalid_phone: contact_number appears to be a fake or placeholder number'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  IF NEW.onboarding_completed = true THEN
    IF COALESCE(NULLIF(btrim(NEW.full_name), ''), NULL) IS NULL
       OR COALESCE(NULLIF(btrim(NEW.gender), ''), NULL) IS NULL
       OR COALESCE(NULLIF(btrim(NEW.country), ''), NULL) IS NULL
       OR NEW.age IS NULL OR NEW.age < 1 OR NEW.age > 120
    THEN
      RAISE EXCEPTION 'onboarding_incomplete: full_name, gender, country and age are required'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;