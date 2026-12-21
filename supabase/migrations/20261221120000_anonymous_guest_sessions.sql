-- Phase 2 of "no login wall on first open".
--
-- Lets users browse AND trade without creating an account, by relying on
-- Supabase's own anonymous sign-ins (auth.users.is_anonymous = true). The
-- client calls supabase.auth.signInAnonymously() on first boot when there
-- is no session; this migration makes sure the server treats those users
-- correctly:
--
--   * ensure_my_account() auto-marks anonymous users as onboarding_completed
--     with sensible defaults (full_name = 'Guest') so the paper-trade,
--     fno-paper and fno-replay functions don't reject them.
--   * is_claimable_account() helper exposes the anonymous flag so RLS or
--     app-side code can gate features that need a real account (AI
--     credits, plan upgrades).
--   * On conversion (auth.users.is_anonymous flips from true to false when
--     the user claims the account with an email), handle_user_claimed()
--     clears the temporary guest full_name so the real one from the
--     sign-up profile step takes over.
--
-- IMPORTANT: this migration only prepares the server. You must also toggle
-- "Allow anonymous sign-ins" ON in Supabase Dashboard → Authentication →
-- Providers → Anonymous. Without that toggle signInAnonymously() returns
-- an "Anonymous sign-ins are disabled" error and the client falls back to
-- the existing client-only guest-mode flag (browse only, no trades).

-- ─────────────────────────────────────────────────────────────────────
-- 1. ensure_my_account: auto-complete onboarding for anonymous users
-- ─────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.ensure_my_account()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  _user_id uuid := auth.uid();
  _email text;
  _full_name text;
  _is_anon boolean;
BEGIN
  IF _user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT u.email,
         COALESCE(u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name', ''),
         COALESCE(u.is_anonymous, false)
    INTO _email, _full_name, _is_anon
    FROM auth.users u
   WHERE u.id = _user_id;

  -- Guests show up as "Guest" in the UI until they claim the account.
  IF _is_anon AND (_full_name IS NULL OR _full_name = '') THEN
    _full_name := 'Guest';
  END IF;

  PERFORM public.ensure_user_account(_user_id, _email, _full_name);

  -- Anonymous users never see the onboarding wizard; mark it complete so
  -- paper-trade / fno-paper / fno-replay accept their requests. We only
  -- flip the flag — we don't fill contact_number, country, age, etc.;
  -- those stay null and get collected later if the user claims the
  -- account. notification_timezone defaults to UTC for downstream
  -- scheduled jobs that need SOME value.
  IF _is_anon THEN
    UPDATE public.profiles
       SET onboarding_completed = COALESCE(onboarding_completed, false) OR true,
           onboarding_completed_at = COALESCE(onboarding_completed_at, now()),
           notification_timezone = COALESCE(notification_timezone, 'UTC')
     WHERE id = _user_id
       AND onboarding_completed IS DISTINCT FROM true;
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.ensure_my_account() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ensure_my_account() TO authenticated, service_role;

-- ─────────────────────────────────────────────────────────────────────
-- 2. is_claimable_account(): true when the signed-in user is anonymous
-- ─────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.is_claimable_account()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $function$
  SELECT COALESCE(
    (SELECT is_anonymous FROM auth.users WHERE id = auth.uid()),
    false
  );
$function$;

REVOKE ALL ON FUNCTION public.is_claimable_account() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_claimable_account() TO authenticated, service_role;

-- ─────────────────────────────────────────────────────────────────────
-- 3. handle_user_claimed trigger: when is_anonymous flips to false,
--    clear the temporary 'Guest' display name so the next profile
--    update from the claim flow takes over.
-- ─────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.handle_user_claimed()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
BEGIN
  IF COALESCE(OLD.is_anonymous, false) = true
     AND COALESCE(NEW.is_anonymous, false) = false THEN
    UPDATE public.profiles
       SET full_name = CASE WHEN full_name = 'Guest' THEN NULL ELSE full_name END,
           email = COALESCE(NEW.email, email)
     WHERE id = NEW.id;
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS on_auth_user_claimed ON auth.users;
CREATE TRIGGER on_auth_user_claimed
  AFTER UPDATE OF is_anonymous, email ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_user_claimed();
