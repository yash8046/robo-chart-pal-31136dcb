CREATE OR REPLACE FUNCTION public.admin_ban_info(_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE result jsonb;
BEGIN
  PERFORM public.assert_permission('panel.read.bans');
  SELECT jsonb_build_object(
    'user_id', user_id, 'reason', reason, 'banned_at', banned_at,
    'expires_at', expires_at, 'auto_banned', auto_banned, 'ban_source', ban_source,
    'detection_signals', detection_signals, 'banned_by', banned_by)
  INTO result FROM public.user_bans WHERE user_id = _user_id LIMIT 1;
  RETURN result;
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_ban_info(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_ban_info(uuid) TO authenticated, service_role;
COMMENT ON FUNCTION public.admin_ban_info(uuid) IS 'KI-13: requires panel.read.bans; anon EXECUTE revoked.';