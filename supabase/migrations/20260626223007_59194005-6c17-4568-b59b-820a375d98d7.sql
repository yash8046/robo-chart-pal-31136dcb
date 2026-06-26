CREATE OR REPLACE FUNCTION public.fill_sip_sell_order(_order_id uuid, _fill_price numeric)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  _order public.sip_sell_orders%ROWTYPE;
  _holding public.sip_holdings%ROWTYPE;
  _plan public.sip_plans%ROWTYPE;
  _sell_qty numeric;
  _proceeds numeric;
  _cost_basis numeric;
  _remaining_qty numeric;
  _remaining_invested numeric;
BEGIN
  SELECT * INTO _order FROM public.sip_sell_orders
    WHERE id = _order_id FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('result','failed','reason','Order not found');
  END IF;

  IF _order.status <> 'queued' THEN
    RETURN jsonb_build_object('result','failed','reason','Order not queued');
  END IF;

  IF _fill_price <= 0 OR _fill_price < _order.limit_price THEN
    UPDATE public.sip_sell_orders
      SET last_attempt_at = now(),
          last_error = 'fill_price below limit'
      WHERE id = _order_id;
    RETURN jsonb_build_object('result','failed','reason','Fill price below limit');
  END IF;

  SELECT * INTO _holding FROM public.sip_holdings
    WHERE id = _order.holding_id AND user_id = _order.user_id
    FOR UPDATE;

  IF NOT FOUND OR _holding.total_qty <= 0 THEN
    UPDATE public.sip_sell_orders
      SET status='failed', last_error='Holding gone', last_attempt_at=now()
      WHERE id = _order_id;
    RETURN jsonb_build_object('result','failed','reason','Holding missing');
  END IF;

  _sell_qty := LEAST(_order.quantity, _holding.total_qty);
  _proceeds := round((_sell_qty * _fill_price)::numeric, 2);
  _cost_basis := round((_holding.avg_price * _sell_qty)::numeric, 2);
  _remaining_qty := _holding.total_qty - _sell_qty;
  _remaining_invested := GREATEST(0, _holding.total_invested - _cost_basis);

  -- portfolio_balance is a single unified cash pool. Crypto SIP proceeds must
  -- never use market='crypto'; that row is rejected by the database trigger.
  INSERT INTO public.portfolio_balance (user_id, market, balance, initial_balance, currency, locked_balance)
  VALUES (_order.user_id, 'stock', 1000000 + _proceeds, 1000000, 'INR', 0)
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

  SELECT * INTO _plan FROM public.sip_plans
    WHERE user_id = _order.user_id AND symbol = _holding.symbol AND asset_type = _holding.asset_type
    ORDER BY created_at DESC LIMIT 1;

  IF FOUND THEN
    INSERT INTO public.sip_transactions (sip_id, user_id, symbol, price, quantity, total, action, reason)
    VALUES (_plan.id, _order.user_id, _holding.symbol, _fill_price, _sell_qty, _proceeds, 'sell', 'Queued SIP sell order filled');
  END IF;

  UPDATE public.sip_sell_orders
    SET status='filled', fill_price=_fill_price, filled_at=now(), last_attempt_at=now(), last_error=NULL
    WHERE id = _order_id;

  RETURN jsonb_build_object(
    'result','success',
    'quantity', _sell_qty,
    'fill_price', _fill_price,
    'proceeds', _proceeds
  );
END;
$function$;

GRANT EXECUTE ON FUNCTION public.fill_sip_sell_order(uuid, numeric) TO service_role;