-- P0-7: email queue wrappers are SECURITY DEFINER and were executable by anon/authenticated.
-- Only backend functions (service role) call them.
ALTER FUNCTION public.enqueue_email(text, jsonb) SET search_path = public, pg_temp;
ALTER FUNCTION public.read_email_batch(text, integer, integer) SET search_path = public, pg_temp;
ALTER FUNCTION public.delete_email(text, bigint) SET search_path = public, pg_temp;
ALTER FUNCTION public.move_to_dlq(text, text, bigint, jsonb) SET search_path = public, pg_temp;
REVOKE EXECUTE ON FUNCTION public.enqueue_email(text, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.read_email_batch(text, integer, integer) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.delete_email(text, bigint) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.move_to_dlq(text, text, bigint, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.enqueue_email(text, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.read_email_batch(text, integer, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.delete_email(text, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.move_to_dlq(text, text, bigint, jsonb) TO service_role;

-- P1-4: legacy 6-argument place_limit_buy_order debits balance AND locks funds, while the
-- fill path debits again (double charge). The app uses the 10-argument version; last legacy
-- use was May 2026. Retire it for clients (kept in place, service role only).
REVOKE EXECUTE ON FUNCTION public.place_limit_buy_order(uuid, text, text, text, numeric, numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.place_limit_buy_order(uuid, text, text, text, numeric, numeric) TO service_role;
COMMENT ON FUNCTION public.place_limit_buy_order(uuid, text, text, text, numeric, numeric) IS 'DEPRECATED: double-charges on fill; replaced by the 10-argument overload.';

-- Trading RPCs all require auth.uid() = _user_id, so anon execution is never legitimate.
REVOKE EXECUTE ON FUNCTION public.execute_limit_buy_order(uuid, uuid, numeric, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.execute_limit_sell_order(uuid, uuid, numeric, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.execute_bracket_leg(uuid, uuid, numeric, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.expire_limit_order(uuid, uuid, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.modify_sl_tp(uuid, uuid, numeric) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.sell_sip_units(uuid, uuid, numeric, numeric) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.place_limit_buy_order(uuid, text, text, text, numeric, numeric, text, boolean, timestamptz, timestamptz) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.place_limit_sell_order(uuid, text, text, text, numeric, numeric) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.place_limit_sell_order(uuid, text, text, text, numeric, numeric, text, boolean, timestamptz, timestamptz) FROM PUBLIC, anon;
