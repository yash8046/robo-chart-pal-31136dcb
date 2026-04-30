REVOKE EXECUTE ON FUNCTION public.sell_sip_units(uuid, uuid, numeric, numeric) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.sell_sip_units(uuid, uuid, numeric, numeric) TO authenticated;