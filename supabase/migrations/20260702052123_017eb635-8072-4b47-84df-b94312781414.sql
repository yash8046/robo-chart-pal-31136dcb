-- Helper used by the client to detect when the signed-in Google account
-- resolves to a DIFFERENT auth id than the profile row that was previously
-- onboarded for the same email. When that happens the app must NOT restart
-- the onboarding wizard — that would create a blank duplicate profile and
-- erase the user's real progress. RLS normally hides other users' profile
-- rows, so we expose this narrow SECURITY DEFINER check that only ever
-- returns a boolean for the caller's own email.
CREATE OR REPLACE FUNCTION public.email_has_onboarded_profile(_email text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    JOIN auth.users u ON u.id = p.id
    WHERE lower(u.email) = lower(btrim(_email))
      AND p.onboarding_completed = true
      -- Only allow the caller to ask about THEIR OWN email.
      AND lower(u.email) = lower(btrim((SELECT email FROM auth.users WHERE id = auth.uid())))
  )
$$;

REVOKE ALL ON FUNCTION public.email_has_onboarded_profile(text) FROM public;
GRANT EXECUTE ON FUNCTION public.email_has_onboarded_profile(text) TO authenticated;
