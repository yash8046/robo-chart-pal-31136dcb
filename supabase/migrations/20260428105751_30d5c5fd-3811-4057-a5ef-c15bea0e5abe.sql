REVOKE EXECUTE ON FUNCTION public.grant_credits(uuid, text, text, integer, text, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.grant_credits(uuid, text, text, integer, text, text, jsonb) TO service_role;

REVOKE EXECUTE ON FUNCTION public.process_google_play_payment(uuid, text, text, text, text, text, text, boolean, boolean, timestamp with time zone, integer, text, integer, integer, text, text, text, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.process_google_play_payment(uuid, text, text, text, text, text, text, boolean, boolean, timestamp with time zone, integer, text, integer, integer, text, text, text, text, jsonb) TO service_role;

REVOKE EXECUTE ON FUNCTION public.process_google_play_payment(uuid, text, text, text, text, text, text, boolean, boolean, timestamp with time zone, integer, text, integer, integer, text, text, text, text, jsonb, timestamp with time zone) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.process_google_play_payment(uuid, text, text, text, text, text, text, boolean, boolean, timestamp with time zone, integer, text, integer, integer, text, text, text, text, jsonb, timestamp with time zone) TO service_role;