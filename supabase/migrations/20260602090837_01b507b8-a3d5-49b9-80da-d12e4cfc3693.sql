
-- Onboarding profile fields
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS gender text,
  ADD COLUMN IF NOT EXISTS contact_number text,
  ADD COLUMN IF NOT EXISTS country text,
  ADD COLUMN IF NOT EXISTS theme_preference text NOT NULL DEFAULT 'system',
  ADD COLUMN IF NOT EXISTS onboarding_completed boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS onboarding_completed_at timestamptz;

ALTER TABLE public.profiles
  DROP CONSTRAINT IF EXISTS profiles_gender_check;
ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_gender_check
  CHECK (gender IS NULL OR gender IN ('male','female','prefer_not_to_say','other'));

ALTER TABLE public.profiles
  DROP CONSTRAINT IF EXISTS profiles_theme_pref_check;
ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_theme_pref_check
  CHECK (theme_preference IN ('system','dark','light'));

-- Mark all pre-existing accounts as already onboarded so we don't force
-- them through the new flow. New profile rows created after this migration
-- will get onboarding_completed = false (the column default) and be funneled
-- through the flow on first sign-in.
UPDATE public.profiles
SET onboarding_completed = true,
    onboarding_completed_at = COALESCE(onboarding_completed_at, now())
WHERE onboarding_completed = false;
