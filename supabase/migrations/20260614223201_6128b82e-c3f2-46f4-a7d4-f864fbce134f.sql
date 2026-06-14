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

  -- H5 FIX: scope by side='long' + sufficient quantity, prefer exact entry-price match,
  -- then FIFO (oldest) so we never close a newer, unrelated position for the same symbol.
  SELECT * INTO _position
  FROM public.paper_positions
  WHERE user_id = _user_id
    AND symbol = _order.symbol
    AND market = 'stock'
    AND side = 'long'
    AND quantity >= _order.quantity
    AND entry_price = _entry_price
  ORDER BY created_at ASC
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND THEN
    SELECT * INTO _position
    FROM public.paper_positions
    WHERE user_id = _user_id
      AND symbol = _order.symbol
      AND market = 'stock'
      AND side = 'long'
      AND quantity >= _order.quantity
    ORDER BY created_at ASC
    LIMIT 1
    FOR UPDATE;
  END IF;

  IF NOT FOUND THEN
    UPDATE public.limit_orders SET status = 'failed', updated_at = now(), last_status_reason = 'position_not_found_or_insufficient_qty' WHERE id = _order.id;
    RETURN jsonb_build_object('error', 'position_not_found');
  END IF;

  UPDATE public.limit_orders
  SET status = 'cancelled', cancelled_at = now(), last_status_reason = 'sibling_' || _order.order_category || '_triggered', updated_at = now()
  WHERE bracket_group_id = _order.bracket_group_id AND id != _order_id AND user_id = _user_id AND status IN ('open', 'triggered');

  _pnl := (_current_price - _entry_price) * _order.quantity;
  _sell_total := _current_price * _order.quantity;

  INSERT INTO public.paper_trades (user_id, symbol, side, price, quantity, total, pnl, market, currency)
  VALUES (_user_id, _order.symbol, 'sell', _current_price, _order.quantity, _sell_total, _pnl, 'stock', COALESCE(_position.currency, 'INR'));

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

REVOKE ALL ON FUNCTION public.execute_bracket_leg(uuid, uuid, numeric, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.execute_bracket_leg(uuid, uuid, numeric, text) TO authenticated, service_role;