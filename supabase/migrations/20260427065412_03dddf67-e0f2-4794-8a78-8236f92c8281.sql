REVOKE ALL ON FUNCTION public.place_limit_buy_order(uuid, text, text, text, numeric, numeric) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.cancel_limit_order(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.execute_limit_buy_order(uuid, uuid, numeric) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.place_limit_buy_order(uuid, text, text, text, numeric, numeric) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_limit_order(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.execute_limit_buy_order(uuid, uuid, numeric) TO authenticated;