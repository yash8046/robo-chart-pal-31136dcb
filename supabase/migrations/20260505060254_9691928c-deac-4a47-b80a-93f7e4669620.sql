DROP FUNCTION IF EXISTS public.execute_bracket_leg;

CREATE OR REPLACE FUNCTION public.execute_bracket_leg(
  _user_id uuid,
  _order_id uuid,
  _current_price numeric,
  _reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _order record;
  _parent record;
  _position record;
  _pnl numeric;
  _sell_total numeric;
  _entry_price numeric;
BEGIN
  SELECT * INTO _order FROM limit_orders
  WHERE id = _order_id AND user_id = _user_id AND status = 'open'
  FOR UPDATE;

  IF _order IS NULL THEN
    RETURN jsonb_build_object('error', 'order_not_found_or_already_executed');
  END IF;

  IF _order.bracket_group_id IS NULL THEN
    RETURN jsonb_build_object('error', 'not_a_bracket_order');
  END IF;

  -- Get parent order to get the correct entry price
  SELECT * INTO _parent FROM limit_orders
  WHERE id = _order.parent_order_id AND user_id = _user_id;

  _entry_price := COALESCE(_parent.executed_price, _parent.limit_price);

  -- Cancel sibling order
  UPDATE limit_orders
  SET status = 'cancelled',
      cancelled_at = now(),
      last_status_reason = 'sibling_' || _order.order_category || '_triggered',
      updated_at = now()
  WHERE bracket_group_id = _order.bracket_group_id
    AND id != _order_id
    AND user_id = _user_id
    AND status = 'open';

  -- Mark this order as filled
  UPDATE limit_orders
  SET status = 'filled',
      executed_price = _current_price,
      executed_at = now(),
      avg_fill_price = _current_price,
      filled_quantity = _order.quantity,
      remaining_quantity = 0,
      last_status_reason = _reason,
      updated_at = now()
  WHERE id = _order_id;

  -- Find position matching bracket entry price first
  SELECT * INTO _position FROM paper_positions
  WHERE user_id = _user_id AND symbol = _order.symbol AND market = 'stock'
    AND entry_price = _entry_price
  LIMIT 1
  FOR UPDATE;

  -- Fallback: most recent position
  IF _position IS NULL THEN
    SELECT * INTO _position FROM paper_positions
    WHERE user_id = _user_id AND symbol = _order.symbol AND market = 'stock'
    ORDER BY created_at DESC
    LIMIT 1
    FOR UPDATE;
  END IF;

  IF _position IS NULL THEN
    RETURN jsonb_build_object('error', 'position_not_found');
  END IF;

  -- P&L from bracket entry price, not position entry
  IF _position.side = 'long' THEN
    _pnl := (_current_price - _entry_price) * _order.quantity;
  ELSE
    _pnl := (_entry_price - _current_price) * _order.quantity;
  END IF;

  _sell_total := _current_price * _order.quantity;

  INSERT INTO paper_trades (user_id, symbol, side, price, quantity, total, pnl, market, currency)
  VALUES (_user_id, _order.symbol, _order.side, _current_price, _order.quantity, _sell_total, _pnl, 'stock', 'INR');

  IF _position.quantity <= _order.quantity THEN
    DELETE FROM paper_positions WHERE id = _position.id;
  ELSE
    UPDATE paper_positions
    SET quantity = quantity - _order.quantity,
        current_price = _current_price
    WHERE id = _position.id;
  END IF;

  UPDATE portfolio_balance
  SET locked_balance = GREATEST(locked_balance - COALESCE(_parent.locked_amount, 0), 0),
      balance = balance + _sell_total,
      updated_at = now()
  WHERE user_id = _user_id AND market = 'stock';

  RETURN jsonb_build_object(
    'result', 'success',
    'filled_price', _current_price,
    'pnl', _pnl,
    'entry_price', _entry_price,
    'category', _order.order_category
  );
END;
$$;

REVOKE ALL ON FUNCTION public.execute_bracket_leg(uuid, uuid, numeric, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.execute_bracket_leg(uuid, uuid, numeric, text) TO service_role;