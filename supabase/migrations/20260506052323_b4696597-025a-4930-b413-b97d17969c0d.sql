CREATE OR REPLACE FUNCTION public.place_bracket_order(
  _user_id uuid,
  _symbol text,
  _yahoo_symbol text,
  _stock_name text,
  _entry_price numeric,
  _quantity numeric,
  _stop_loss_price numeric,
  _target_price numeric,
  _side text DEFAULT 'buy'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _balance numeric;
  _locked numeric;
  _total numeric;
  _parent_id uuid := gen_random_uuid();
  _group_id uuid := gen_random_uuid();
  _sl_id uuid := gen_random_uuid();
  _tp_id uuid := gen_random_uuid();
BEGIN
  IF auth.role() <> 'service_role' AND auth.uid() IS DISTINCT FROM _user_id THEN
    RETURN jsonb_build_object('error', 'forbidden');
  END IF;

  IF _entry_price IS NULL OR _entry_price <= 0 OR _quantity IS NULL OR _quantity <= 0 THEN
    RETURN jsonb_build_object('error', 'invalid_order');
  END IF;

  IF _stop_loss_price IS NULL OR _stop_loss_price >= _entry_price THEN
    RETURN jsonb_build_object('error', 'stop_loss_must_be_below_entry_price');
  END IF;

  IF _target_price IS NULL OR _target_price <= _entry_price THEN
    RETURN jsonb_build_object('error', 'target_profit_must_be_above_entry_price');
  END IF;

  SELECT balance, locked_balance INTO _balance, _locked
  FROM public.portfolio_balance
  WHERE user_id = _user_id AND market = 'stock'
  FOR UPDATE;

  _total := _entry_price * _quantity;
  IF _total > _balance THEN
    RETURN jsonb_build_object('error', 'insufficient_balance');
  END IF;

  UPDATE public.portfolio_balance
  SET balance = balance - _total,
      locked_balance = locked_balance + _total,
      updated_at = now()
  WHERE user_id = _user_id AND market = 'stock';

  INSERT INTO public.limit_orders (
    id, user_id, symbol, yahoo_symbol, stock_name, side, order_type,
    order_category, limit_price, quantity, locked_amount, status,
    bracket_group_id, stop_loss_price, target_price,
    executed_price, executed_at, last_status_reason
  ) VALUES (
    _parent_id, _user_id, _symbol, _yahoo_symbol, _stock_name, 'buy', 'market',
    'bracket', _entry_price, _quantity, _total, 'filled',
    _group_id, _stop_loss_price, _target_price,
    _entry_price, now(), 'market_entry'
  );

  INSERT INTO public.limit_orders (
    id, user_id, symbol, yahoo_symbol, stock_name, side, order_type,
    order_category, limit_price, quantity, locked_amount, status,
    parent_order_id, bracket_group_id
  ) VALUES (
    _sl_id, _user_id, _symbol, _yahoo_symbol, _stock_name,
    'sell', 'stop_loss', 'stop_loss', _stop_loss_price, _quantity, 0, 'open',
    _parent_id, _group_id
  );

  INSERT INTO public.limit_orders (
    id, user_id, symbol, yahoo_symbol, stock_name, side, order_type,
    order_category, limit_price, quantity, locked_amount, status,
    parent_order_id, bracket_group_id
  ) VALUES (
    _tp_id, _user_id, _symbol, _yahoo_symbol, _stock_name,
    'sell', 'target', 'target', _target_price, _quantity, 0, 'open',
    _parent_id, _group_id
  );

  INSERT INTO public.paper_positions (user_id, symbol, side, entry_price, quantity, current_price, market, currency)
  VALUES (_user_id, _symbol, 'long', _entry_price, _quantity, _entry_price, 'stock', 'INR');

  INSERT INTO public.paper_trades (user_id, symbol, side, price, quantity, total, market, currency)
  VALUES (_user_id, _symbol, 'buy', _entry_price, _quantity, _total, 'stock', 'INR');

  RETURN jsonb_build_object(
    'result', 'success',
    'parent_order_id', _parent_id,
    'bracket_group_id', _group_id,
    'sl_order_id', _sl_id,
    'tp_order_id', _tp_id
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.execute_bracket_leg(_user_id uuid, _order_id uuid, _current_price numeric, _reason text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  _order public.limit_orders%ROWTYPE;
  _parent public.limit_orders%ROWTYPE;
  _position public.paper_positions%ROWTYPE;
  _pnl numeric;
  _sell_total numeric;
  _entry_price numeric;
BEGIN
  IF auth.role() <> 'service_role' AND auth.uid() IS DISTINCT FROM _user_id THEN
    RETURN jsonb_build_object('error', 'forbidden');
  END IF;

  IF _current_price IS NULL OR _current_price <= 0 THEN
    RETURN jsonb_build_object('error', 'invalid_price');
  END IF;

  SELECT * INTO _order
  FROM public.limit_orders
  WHERE id = _order_id AND user_id = _user_id AND status IN ('open', 'triggered')
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('result', 'already_final_or_not_found');
  END IF;

  IF _order.bracket_group_id IS NULL THEN
    RETURN jsonb_build_object('error', 'not_a_bracket_order');
  END IF;

  UPDATE public.limit_orders SET status = 'executing', updated_at = now(), last_status_reason = _reason WHERE id = _order.id;

  SELECT * INTO _parent
  FROM public.limit_orders
  WHERE id = _order.parent_order_id AND user_id = _user_id
  FOR UPDATE;

  _entry_price := COALESCE(_parent.executed_price, _parent.limit_price, _order.limit_price);

  SELECT * INTO _position
  FROM public.paper_positions
  WHERE user_id = _user_id AND symbol = _order.symbol AND market = 'stock' AND entry_price = _entry_price
  ORDER BY created_at DESC
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND THEN
    SELECT * INTO _position
    FROM public.paper_positions
    WHERE user_id = _user_id AND symbol = _order.symbol AND market = 'stock'
    ORDER BY created_at DESC
    LIMIT 1
    FOR UPDATE;
  END IF;

  IF NOT FOUND THEN
    UPDATE public.limit_orders SET status = 'failed', updated_at = now(), last_status_reason = 'position_not_found' WHERE id = _order.id;
    RETURN jsonb_build_object('error', 'position_not_found');
  END IF;

  UPDATE public.limit_orders
  SET status = 'cancelled', cancelled_at = now(), last_status_reason = 'sibling_' || _order.order_category || '_triggered', updated_at = now()
  WHERE bracket_group_id = _order.bracket_group_id AND id != _order_id AND user_id = _user_id AND status IN ('open', 'triggered');

  _pnl := (_current_price - _entry_price) * _order.quantity;
  _sell_total := _current_price * _order.quantity;

  INSERT INTO public.paper_trades (user_id, symbol, side, price, quantity, total, pnl, market, currency)
  VALUES (_user_id, _order.symbol, 'sell', _current_price, _order.quantity, _sell_total, _pnl, 'stock', 'INR');

  IF _position.quantity <= _order.quantity THEN
    DELETE FROM public.paper_positions WHERE id = _position.id;
  ELSE
    UPDATE public.paper_positions SET quantity = quantity - _order.quantity, current_price = _current_price WHERE id = _position.id;
  END IF;

  UPDATE public.portfolio_balance
  SET locked_balance = GREATEST(locked_balance - COALESCE(_parent.locked_amount, 0), 0),
      balance = balance + _sell_total,
      updated_at = now()
  WHERE user_id = _user_id AND market = 'stock';

  UPDATE public.limit_orders
  SET status = 'filled', executed_price = _current_price, executed_at = now(), avg_fill_price = _current_price,
      filled_quantity = _order.quantity, remaining_quantity = 0, last_status_reason = _reason, updated_at = now()
  WHERE id = _order_id;

  RETURN jsonb_build_object('result', 'success', 'filled_price', _current_price, 'pnl', _pnl, 'entry_price', _entry_price, 'category', _order.order_category);
END;
$function$;

REVOKE ALL ON FUNCTION public.place_bracket_order(uuid, text, text, text, numeric, numeric, numeric, numeric, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.execute_bracket_leg(uuid, uuid, numeric, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.place_bracket_order(uuid, text, text, text, numeric, numeric, numeric, numeric, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.execute_bracket_leg(uuid, uuid, numeric, text) TO authenticated, service_role;