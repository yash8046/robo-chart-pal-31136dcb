
CREATE OR REPLACE FUNCTION public.execute_limit_buy_order(_user_id uuid, _order_id uuid, _current_price numeric, _reason text DEFAULT 'limit_triggered'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _order public.limit_orders%ROWTYPE;
  _actual_cost numeric;
  _refund numeric;
  _balance public.portfolio_balance%ROWTYPE;
  _is_fallback boolean;
BEGIN
  -- Allow service_role OR the owning user
  IF auth.role() <> 'service_role' AND auth.uid() IS DISTINCT FROM _user_id THEN
    RETURN jsonb_build_object('error', 'forbidden');
  END IF;

  IF _current_price <= 0 THEN
    RETURN jsonb_build_object('error', 'invalid_price');
  END IF;

  SELECT * INTO _order
  FROM public.limit_orders
  WHERE id = _order_id AND user_id = _user_id AND side = 'buy'
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'order_not_found');
  END IF;

  IF _order.status NOT IN ('pending', 'open') THEN
    RETURN jsonb_build_object('result', 'already_final', 'status', _order.status);
  END IF;

  _is_fallback := _reason IN ('market_fallback', 'timeout_market_fill', 'force_fill');

  -- Normal buy limit needs price <= limit; fallback/force bypasses.
  IF NOT _is_fallback AND _current_price > _order.limit_price THEN
    RETURN jsonb_build_object('error', 'price_above_limit',
      'current', _current_price, 'limit', _order.limit_price);
  END IF;

  _actual_cost := _current_price * _order.quantity;

  SELECT * INTO _balance
  FROM public.portfolio_balance
  WHERE user_id = _user_id AND market = 'stock'
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'no_balance_record');
  END IF;

  _refund := _order.locked_amount - _actual_cost;

  UPDATE public.portfolio_balance
  SET balance = balance - _actual_cost,
      locked_balance = GREATEST(locked_balance - _order.locked_amount, 0),
      updated_at = now()
  WHERE id = _balance.id;

  INSERT INTO public.paper_positions (symbol, user_id, side, entry_price, quantity, current_price, market, currency)
  VALUES (upper(_order.symbol), _user_id, 'long', _current_price, _order.quantity, _current_price, 'stock', 'INR');

  INSERT INTO public.paper_trades (symbol, user_id, side, price, quantity, total, pnl, market, currency)
  VALUES (upper(_order.symbol), _user_id, 'buy', _current_price, _order.quantity,
    _actual_cost, 0, 'stock', 'INR');

  UPDATE public.limit_orders
  SET status = 'filled',
      executed_price = _current_price,
      avg_fill_price = _current_price,
      filled_quantity = _order.quantity,
      remaining_quantity = 0,
      executed_at = now(),
      updated_at = now(),
      last_status_reason = _reason
  WHERE id = _order.id;

  RETURN jsonb_build_object(
    'result', 'success',
    'fill_price', _current_price,
    'cost', _actual_cost,
    'refund', _refund,
    'reason', _reason
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.execute_limit_sell_order(_user_id uuid, _order_id uuid, _current_price numeric, _reason text DEFAULT 'limit_triggered'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _order public.limit_orders%ROWTYPE;
  _remaining numeric;
  _pos public.paper_positions%ROWTYPE;
  _take numeric;
  _proceeds numeric := 0;
  _total_pnl numeric := 0;
  _balance public.portfolio_balance%ROWTYPE;
BEGIN
  -- Allow service_role OR the owning user
  IF auth.role() <> 'service_role' AND auth.uid() IS DISTINCT FROM _user_id THEN
    RETURN jsonb_build_object('error', 'forbidden');
  END IF;

  SELECT * INTO _order
  FROM public.limit_orders
  WHERE id = _order_id AND user_id = _user_id AND status = 'pending' AND side = 'sell'
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'order_not_found');
  END IF;

  IF _current_price <= 0 THEN
    RETURN jsonb_build_object('error', 'invalid_price');
  END IF;

  _remaining := _order.quantity;

  FOR _pos IN
    SELECT * FROM public.paper_positions
    WHERE user_id = _user_id AND market = 'stock' AND upper(symbol) = upper(_order.symbol)
    ORDER BY created_at ASC
    FOR UPDATE
  LOOP
    EXIT WHEN _remaining <= 0;
    _take := LEAST(_pos.quantity, _remaining);
    _total_pnl := _total_pnl + (_current_price - _pos.entry_price) * _take;
    _proceeds := _proceeds + _current_price * _take;

    IF _take >= _pos.quantity THEN
      DELETE FROM public.paper_positions WHERE id = _pos.id;
    ELSE
      UPDATE public.paper_positions
      SET quantity = quantity - _take
      WHERE id = _pos.id;
    END IF;

    _remaining := _remaining - _take;
  END LOOP;

  IF _remaining > 0 THEN
    UPDATE public.limit_orders
    SET status = 'cancelled', cancelled_at = now(), updated_at = now()
    WHERE id = _order.id;
    RETURN jsonb_build_object('error', 'insufficient_quantity_at_execution');
  END IF;

  SELECT * INTO _balance
  FROM public.portfolio_balance
  WHERE user_id = _user_id AND market = 'stock'
  FOR UPDATE;

  IF NOT FOUND THEN
    INSERT INTO public.portfolio_balance (user_id, market, balance, initial_balance, currency, locked_balance)
    VALUES (_user_id, 'stock', 1000000 + _proceeds, 1000000, 'INR', 0)
    RETURNING * INTO _balance;
  ELSE
    UPDATE public.portfolio_balance
    SET balance = balance + _proceeds, updated_at = now()
    WHERE id = _balance.id;
  END IF;

  INSERT INTO public.paper_trades (symbol, user_id, side, price, quantity, total, pnl, market, currency)
  VALUES (
    upper(_order.symbol), _user_id, 'sell', _current_price, _order.quantity,
    _proceeds, _total_pnl, 'stock', 'INR'
  );

  UPDATE public.limit_orders
  SET status = 'executed', executed_price = _current_price, executed_at = now(), updated_at = now(),
      last_status_reason = _reason
  WHERE id = _order.id;

  RETURN jsonb_build_object('result', 'success', 'proceeds', _proceeds, 'pnl', _total_pnl);
END;
$function$;
