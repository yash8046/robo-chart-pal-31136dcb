
-- Clean up: keep only the most recent owner per token (safety, in case dups exist)
DELETE FROM public.device_tokens d
USING (
  SELECT token, MAX(last_seen_at) AS keep_ts
  FROM public.device_tokens
  GROUP BY token
) latest
WHERE d.token = latest.token
  AND d.last_seen_at < latest.keep_ts;

-- Enforce one row per token
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE schemaname='public' AND indexname='device_tokens_token_unique'
  ) THEN
    CREATE UNIQUE INDEX device_tokens_token_unique ON public.device_tokens(token);
  END IF;
END$$;

-- Rewrite RPC: token uniquely identifies a device. Reassign to current user.
CREATE OR REPLACE FUNCTION public.register_device_token(
  _user_id uuid,
  _token text,
  _platform text,
  _device_info jsonb DEFAULT '{}'::jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  -- Remove this token from any other user (account switch on same device)
  DELETE FROM public.device_tokens
  WHERE token = _token AND user_id <> _user_id;

  INSERT INTO public.device_tokens (user_id, token, platform, device_info, last_seen_at)
  VALUES (_user_id, _token, _platform, _device_info, now())
  ON CONFLICT (token)
  DO UPDATE SET
    user_id = EXCLUDED.user_id,
    platform = EXCLUDED.platform,
    device_info = EXCLUDED.device_info,
    last_seen_at = now();
END;
$function$;
