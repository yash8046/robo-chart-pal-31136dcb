CREATE OR REPLACE FUNCTION public.is_plausible_phone(_phone text, _country text)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
SET search_path TO 'public'
AS $function$
DECLARE
  d text;
  n int;
  i int;
  a int;
  b int;
  ascending boolean := true;
  descending boolean := true;
  min_len int;
BEGIN
  d := regexp_replace(COALESCE(_phone, ''), '\D', '', 'g');
  n := length(d);
  min_len := CASE WHEN lower(btrim(COALESCE(_country, ''))) IN ('india', 'in', 'ind') THEN 10 ELSE 7 END;
  IF n < min_len OR n > 15 THEN RETURN false; END IF;
  IF (SELECT count(DISTINCT ch) FROM regexp_split_to_table(d, '') AS ch) < 3 THEN RETURN false; END IF;
  FOR i IN 1..(n - 1) LOOP
    a := substr(d, i, 1)::int;
    b := substr(d, i + 1, 1)::int;
    IF b <> (a + 1) % 10 THEN ascending := false; END IF;
    IF b <> (a + 9) % 10 THEN descending := false; END IF;
  END LOOP;
  IF ascending OR descending THEN RETURN false; END IF;
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.is_plausible_phone(_phone text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public'
AS $function$
  SELECT public.is_plausible_phone($1, NULL);
$function$;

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