-- Lets a signed-in user check if they are currently banned.
-- Returns NULL if not banned (or ban has expired).
CREATE OR REPLACE FUNCTION public.check_my_ban_status()
RETURNS jsonb
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN b.user_id IS NULL THEN NULL
    WHEN b.expires_at IS NOT NULL AND b.expires_at < now() THEN NULL
    ELSE jsonb_build_object(
      'banned', true,
      'reason', b.reason,
      'banned_at', b.banned_at,
      'expires_at', b.expires_at
    )
  END
  FROM public.user_bans b
  WHERE b.user_id = auth.uid();
$$;

GRANT EXECUTE ON FUNCTION public.check_my_ban_status() TO authenticated;