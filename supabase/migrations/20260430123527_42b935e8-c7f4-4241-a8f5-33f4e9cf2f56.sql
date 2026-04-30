
-- Place a pending limit sell order at a chosen price.
-- Reserves quantity so a user can't oversell the same position with multiple pending sells.
CREATE OR REPLACE FUNCTION public.place_limit_sell_order(
  _user_id uuid,
  _symbol text,
  _yahoo_symbol text,
  _stock_name text,
  _limit_price numeric,
  _quantity numeric
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  _position_qty numeric;
  _pending_qty numeric;
  _available_qty numeric;
  _order public.limit_orders%ROWTYPE;
BEGIN
  IF auth.uid() IS DISTINCT FROM _user_id THEN
    RETURN jsonb_build_object('error', 'forbidden');
  END IF;

  IF _limit_price <= 0 OR _quantity <= 0 THEN
    RETURN jsonb_build_object('error', 'invalid_order');
  END IF;

  SELECT COALESCE(SUM(quantity), 0) INTO _position_qty
  FROM public.paper_positions
  WHERE user_id = _user_id AND market = 'stock' AND upper(symbol) = upper(_symbol);

  SELECT COALESCE(SUM(quantity), 0) INTO _pending_qty
  FROM public.limit_orders
  WHERE user_id = _user_id AND status = 'pending' AND side = 'sell' AND upper(symbol) = upper(_symbol);

  _available_qty := _position_qty - _pending_qty;

  IF _available_qty < _quantity THEN
    RETURN jsonb_build_object(
      'error', 'insufficient_quantity',
      'requested', _quantity,
      'available', _available_qty
    );
  END IF;

  INSERT INTO public.limit_orders (
    user_id, symbol, yahoo_symbol, stock_name, side, order_type,
    limit_price, quantity, locked_amount, status
  ) VALUES (
    _user_id, upper(_symbol), nullif(_yahoo_symbol, ''), _stock_name,
    'sell', 'limit', _limit_price, _quantity, 0, 'pending'
  ) RETURNING * INTO _order;

  RETURN jsonb_build_object('result', 'success', 'order_id', _order.id);
END;
$$;

-- Execute a pending sell order using the supplied current price.
-- Sells from the oldest matching paper_positions row first (FIFO).
CREATE OR REPLACE FUNCTION public.execute_limit_sell_order(
  _user_id uuid,
  _order_id uuid,
  _current_price numeric
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  _order public.limit_orders%ROWTYPE;
  _remaining numeric;
  _pos public.paper_positions%ROWTYPE;
  _take numeric;
  _proceeds numeric := 0;
  _total_pnl numeric := 0;
  _balance public.portfolio_balance%ROWTYPE;
BEGIN
  IF auth.uid() IS DISTINCT FROM _user_id THEN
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
    -- Holdings vanished between placing and execution — cancel the order.
    UPDATE public.limit_orders
    SET status = 'cancelled', cancelled_at = now(), updated_at = now()
    WHERE id = _order.id;
    RETURN jsonb_build_object('error', 'insufficient_quantity_at_execution');
  END IF;

  -- Credit proceeds to the cash balance.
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

  -- Log the fill as a trade.
  INSERT INTO public.paper_trades (symbol, user_id, side, price, quantity, total, pnl, market, currency)
  VALUES (
    upper(_order.symbol), _user_id, 'sell', _current_price, _order.quantity,
    _proceeds, _total_pnl, 'stock', 'INR'
  );

  -- Mark order executed.
  UPDATE public.limit_orders
  SET status = 'executed', executed_price = _current_price, executed_at = now(), updated_at = now()
  WHERE id = _order.id;

  RETURN jsonb_build_object('result', 'success', 'proceeds', _proceeds, 'pnl', _total_pnl);
END;
$$;

-- Allow cancelling pending sell orders too (existing cancel function only handles buys).
CREATE OR REPLACE FUNCTION public.cancel_limit_order(
  _user_id uuid,
  _order_id uuid
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  _order public.limit_orders%ROWTYPE;
  _balance public.portfolio_balance%ROWTYPE;
BEGIN
  IF auth.uid() IS DISTINCT FROM _user_id THEN
    RETURN jsonb_build_object('error', 'forbidden');
  END IF;

  SELECT * INTO _order
  FROM public.limit_orders
  WHERE id = _order_id AND user_id = _user_id AND status = 'pending'
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'order_not_found');
  END IF;

  IF _order.side = 'buy' AND _order.locked_amount > 0 THEN
    SELECT * INTO _balance
    FROM public.portfolio_balance
    WHERE user_id = _user_id AND market = 'stock'
    FOR UPDATE;

    IF FOUND THEN
      UPDATE public.portfolio_balance
      SET balance = balance + _order.locked_amount,
          locked_balance = GREATEST(0, locked_balance - _order.locked_amount),
          updated_at = now()
      WHERE id = _balance.id;
    END IF;
  END IF;

  UPDATE public.limit_orders
  SET status = 'cancelled', cancelled_at = now(), updated_at = now()
  WHERE id = _order.id;

  RETURN jsonb_build_object('result', 'success');
END;
$$;
