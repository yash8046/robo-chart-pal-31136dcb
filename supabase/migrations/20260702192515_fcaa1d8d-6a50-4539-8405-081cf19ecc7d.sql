CREATE OR REPLACE FUNCTION public.enforce_onboarding_profile_completeness()
RETURNS trigger
LANGUAGE plpgsql
AS $function$
BEGIN
  -- Always reject an implausible phone whenever one is provided, regardless
  -- of onboarding_completed. Prevents fake/placeholder numbers (like
  -- 9999999999 — 10 digits but only 1 unique) from ever landing in the row
  -- via intermediate onboarding writes, which used to leave users unable to
  -- complete onboarding later.
  IF NEW.contact_number IS NOT NULL AND btrim(NEW.contact_number) <> '' THEN
    IF NOT public.is_plausible_phone(NEW.contact_number) THEN
      RAISE EXCEPTION 'onboarding_invalid_phone: contact_number appears to be a fake or placeholder number'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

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
  END IF;
  RETURN NEW;
END;
$function$;