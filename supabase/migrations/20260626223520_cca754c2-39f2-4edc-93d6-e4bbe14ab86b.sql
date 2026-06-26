CREATE OR REPLACE FUNCTION public.sell_sip_units(_user_id uuid, _holding_id uuid, _quantity numeric, _price numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _holding public.sip_holdings%ROWTYPE;
  _plan public.sip_plans%ROWTYPE;
  _sell_qty numeric;
  _proceeds numeric;
  _cost_basis numeric;
  _remaining_qty numeric;
  _remaining_invested numeric;
BEGIN
  IF auth.uid() IS DISTINCT FROM _user_id THEN
    RETURN jsonb_build_object('result', 'failed', 'reason', 'Forbidden');
  END IF;

  IF _quantity <= 0 OR _price <= 0 THEN
    RETURN jsonb_build_object('result', 'failed', 'reason', 'Invalid quantity or price');
  END IF;

  SELECT * INTO _holding
  FROM public.sip_holdings
  WHERE id = _holding_id AND user_id = _user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('result', 'failed', 'reason', 'Holding not found');
  END IF;

  IF _holding.total_qty <= 0 THEN
    RETURN jsonb_build_object('result', 'failed', 'reason', 'No units available');
  END IF;

  _sell_qty := LEAST(_quantity, _holding.total_qty);
  _proceeds := round((_sell_qty * _price)::numeric, 2);
  _cost_basis := round((_holding.avg_price * _sell_qty)::numeric, 2);
  _remaining_qty := _holding.total_qty - _sell_qty;
  _remaining_invested := GREATEST(0, _holding.total_invested - _cost_basis);

  -- portfolio_balance is one unified cash wallet. Never use market='crypto'.
  INSERT INTO public.portfolio_balance (user_id, market, balance, initial_balance, currency, locked_balance)
  VALUES (_user_id, 'stock', 1000000 + _proceeds, 1000000, 'INR', 0)
  ON CONFLICT (user_id, market)
  DO UPDATE SET balance = public.portfolio_balance.balance + _proceeds,
                updated_at = now();

  IF _remaining_qty <= 0.00000001 THEN
    DELETE FROM public.sip_holdings WHERE id = _holding.id;
  ELSE
    UPDATE public.sip_holdings
    SET total_qty = _remaining_qty,
        total_invested = _remaining_invested,
        avg_price = CASE WHEN _remaining_qty > 0 THEN _remaining_invested / _remaining_qty ELSE 0 END,
        updated_at = now()
    WHERE id = _holding.id;
  END IF;

  SELECT * INTO _plan
  FROM public.sip_plans
  WHERE user_id = _user_id AND symbol = _holding.symbol AND asset_type = _holding.asset_type
  ORDER BY created_at DESC
  LIMIT 1;

  IF FOUND THEN
    INSERT INTO public.sip_transactions (sip_id, user_id, symbol, price, quantity, total, action, reason)
    VALUES (_plan.id, _user_id, _holding.symbol, _price, _sell_qty, _proceeds, 'sell', 'Manual SIP units sold');
  END IF;

  RETURN jsonb_build_object(
    'result', 'success',
    'quantity', _sell_qty,
    'price', _price,
    'proceeds', _proceeds,
    'remaining_qty', GREATEST(0, _remaining_qty)
  );
END;
$function$;

GRANT EXECUTE ON FUNCTION public.sell_sip_units(uuid, uuid, numeric, numeric) TO authenticated;
GRANT EXECUTE ON FUNCTION public.sell_sip_units(uuid, uuid, numeric, numeric) TO service_role;