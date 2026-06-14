CREATE OR REPLACE FUNCTION public.record_limit_order_currency(
  _user_id uuid,
  _order_id uuid,
  _price_currency text,
  _fx_rate numeric
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF auth.role() <> 'service_role' AND auth.uid() IS DISTINCT FROM _user_id THEN
    RETURN jsonb_build_object('error', 'forbidden');
  END IF;

  IF _price_currency NOT IN ('INR','USD') THEN
    RETURN jsonb_build_object('error', 'invalid_currency');
  END IF;

  UPDATE public.limit_orders
    SET price_currency = _price_currency,
        fx_rate_at_placement = NULLIF(_fx_rate, 0),
        updated_at = now()
  WHERE id = _order_id
    AND user_id = _user_id
    AND status IN ('pending','open','triggered');

  IF NOT FOUND THEN
    RETURN jsonb_build_object('result', 'not_found_or_final');
  END IF;

  RETURN jsonb_build_object('result', 'ok');
END;
$$;

REVOKE ALL ON FUNCTION public.record_limit_order_currency(uuid, uuid, text, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_limit_order_currency(uuid, uuid, text, numeric) TO authenticated, service_role;
