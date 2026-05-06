CREATE OR REPLACE FUNCTION public.register_device_token(_user_id uuid, _token text, _platform text, _device_info jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF auth.role() <> 'service_role' AND auth.uid() IS DISTINCT FROM _user_id THEN
    RETURN jsonb_build_object('error', 'forbidden');
  END IF;

  IF COALESCE(trim(_token), '') = '' OR _platform NOT IN ('android', 'ios', 'web') THEN
    RETURN jsonb_build_object('error', 'invalid_token');
  END IF;

  DELETE FROM public.device_tokens WHERE token = _token AND user_id IS DISTINCT FROM _user_id;
  DELETE FROM public.device_tokens WHERE user_id = _user_id AND platform = _platform AND token <> _token;

  INSERT INTO public.device_tokens (user_id, token, platform, device_info, last_seen_at)
  VALUES (_user_id, _token, _platform, COALESCE(_device_info, '{}'::jsonb), now())
  ON CONFLICT (token) DO UPDATE
  SET user_id = EXCLUDED.user_id,
      platform = EXCLUDED.platform,
      device_info = EXCLUDED.device_info,
      last_seen_at = now();

  RETURN jsonb_build_object('result', 'success');
END;
$function$;

CREATE OR REPLACE FUNCTION public.detach_device_token(_user_id uuid, _token text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  _deleted integer;
BEGIN
  IF auth.role() <> 'service_role' AND auth.uid() IS DISTINCT FROM _user_id THEN
    RETURN jsonb_build_object('error', 'forbidden');
  END IF;

  DELETE FROM public.device_tokens
  WHERE user_id = _user_id
    AND (_token IS NULL OR token = _token);

  GET DIAGNOSTICS _deleted = ROW_COUNT;
  RETURN jsonb_build_object('result', 'success', 'deleted', _deleted);
END;
$function$;

REVOKE ALL ON FUNCTION public.register_device_token(uuid, text, text, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.detach_device_token(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.register_device_token(uuid, text, text, jsonb) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.detach_device_token(uuid, text) TO authenticated, service_role;