
CREATE OR REPLACE FUNCTION public.admin_active_users_stats()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_5m  integer;
  v_1h  integer;
  v_24h integer;
  v_tot integer;
BEGIN
  IF NOT (public.is_admin(auth.uid()) OR public.has_role(auth.uid(),'super_admin')) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  SELECT
    COUNT(*) FILTER (WHERE last_sign_in_at >= now() - interval '5 minutes'),
    COUNT(*) FILTER (WHERE last_sign_in_at >= now() - interval '1 hour'),
    COUNT(*) FILTER (WHERE last_sign_in_at >= now() - interval '24 hours'),
    COUNT(*)
  INTO v_5m, v_1h, v_24h, v_tot
  FROM auth.users;

  RETURN jsonb_build_object(
    'active_5m',  v_5m,
    'active_1h',  v_1h,
    'active_24h', v_24h,
    'total',      v_tot,
    'as_of',      now()
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_active_users_stats() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_active_users_stats() TO authenticated;
