CREATE OR REPLACE FUNCTION public.detach_device_token(_user_id uuid, _token text DEFAULT NULL::text)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  -- Only the signed-in owner may detach, and only one specific device token.
  IF auth.uid() IS NULL OR auth.uid() <> _user_id OR _token IS NULL THEN
    RETURN;
  END IF;
  DELETE FROM public.device_tokens WHERE user_id = _user_id AND token = _token;
END;
$function$;

CREATE OR REPLACE FUNCTION public.register_device_token(_user_id uuid, _token text, _platform text, _device_info jsonb DEFAULT '{}'::jsonb)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF auth.uid() IS NULL OR auth.uid() <> _user_id OR _token IS NULL OR length(_token) = 0 THEN
    RAISE EXCEPTION 'not authorized' USING ERRCODE = '42501';
  END IF;

  DELETE FROM public.device_tokens WHERE token = _token AND user_id <> _user_id;

  INSERT INTO public.device_tokens (user_id, token, platform, device_info, last_seen_at)
  VALUES (_user_id, _token, _platform, _device_info, now())
  ON CONFLICT (token) DO UPDATE SET
    user_id = EXCLUDED.user_id, platform = EXCLUDED.platform,
    device_info = EXCLUDED.device_info, last_seen_at = now();

  DELETE FROM public.device_tokens
  WHERE user_id = _user_id AND id NOT IN (
    SELECT id FROM public.device_tokens WHERE user_id = _user_id
    ORDER BY last_seen_at DESC, created_at DESC LIMIT 2);
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.detach_device_token(uuid, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.register_device_token(uuid, text, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.detach_device_token(uuid, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.register_device_token(uuid, text, text, jsonb) TO authenticated, service_role;