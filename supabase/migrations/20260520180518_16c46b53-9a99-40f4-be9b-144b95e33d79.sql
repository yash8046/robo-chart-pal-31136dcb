CREATE OR REPLACE FUNCTION public.block_banned_account_mutation()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  acting_user uuid := auth.uid();
BEGIN
  -- Allow the Supabase auth admin role (runs auth.users triggers like handle_new_user)
  -- and the postgres superuser to insert seed rows during signup.
  IF current_user IN ('supabase_auth_admin', 'postgres', 'service_role') THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  IF auth.role() = 'service_role' THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  IF acting_user IS NULL THEN
    RAISE EXCEPTION 'unauthorized' USING ERRCODE = '28000';
  END IF;

  IF public.is_admin(acting_user) THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  IF public.is_user_banned(acting_user) THEN
    RAISE EXCEPTION 'account_banned' USING ERRCODE = '28000';
  END IF;

  RETURN COALESCE(NEW, OLD);
END;
$function$;