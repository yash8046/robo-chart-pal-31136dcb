
DROP FUNCTION IF EXISTS public.register_device_token(uuid, text, text, jsonb);
DROP FUNCTION IF EXISTS public.detach_device_token(uuid, text);

CREATE FUNCTION public.register_device_token(
  _user_id uuid,
  _token text,
  _platform text,
  _device_info jsonb DEFAULT '{}'::jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.device_tokens (user_id, token, platform, device_info, last_seen_at)
  VALUES (_user_id, _token, _platform, _device_info, now())
  ON CONFLICT (user_id, token)
  DO UPDATE SET
    platform = EXCLUDED.platform,
    device_info = EXCLUDED.device_info,
    last_seen_at = now();
END;
$$;

CREATE FUNCTION public.detach_device_token(
  _user_id uuid,
  _token text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF _token IS NULL THEN
    DELETE FROM public.device_tokens WHERE user_id = _user_id;
  ELSE
    DELETE FROM public.device_tokens WHERE user_id = _user_id AND token = _token;
  END IF;
END;
$$;
