-- Backfill: mark pre-existing accounts as onboarded. We disable the
-- completeness enforcement trigger for the duration of this UPDATE so
-- legacy rows with missing or placeholder fields can be flipped without
-- being blocked. New signups still hit the trigger normally.
ALTER TABLE public.profiles DISABLE TRIGGER USER;

UPDATE public.profiles
   SET onboarding_completed    = TRUE,
       onboarding_completed_at = COALESCE(onboarding_completed_at, now())
 WHERE onboarding_completed IS NOT TRUE
   AND created_at < (now() - INTERVAL '5 minutes');

ALTER TABLE public.profiles ENABLE TRIGGER USER;