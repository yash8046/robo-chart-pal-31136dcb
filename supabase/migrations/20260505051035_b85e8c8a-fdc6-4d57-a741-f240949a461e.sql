
-- Add SL/TP and bracket order columns to limit_orders
ALTER TABLE public.limit_orders
  ADD COLUMN IF NOT EXISTS stop_loss_price numeric,
  ADD COLUMN IF NOT EXISTS target_price numeric,
  ADD COLUMN IF NOT EXISTS order_category text NOT NULL DEFAULT 'limit',
  ADD COLUMN IF NOT EXISTS parent_order_id uuid,
  ADD COLUMN IF NOT EXISTS bracket_group_id uuid;

-- Index for bracket group lookups
CREATE INDEX IF NOT EXISTS idx_limit_orders_bracket_group ON public.limit_orders (bracket_group_id) WHERE bracket_group_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_limit_orders_parent ON public.limit_orders (parent_order_id) WHERE parent_order_id IS NOT NULL;

-- ============================================================
-- place_bracket_order: creates a market entry + SL child + TP child
-- ============================================================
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
  -- Validate inputs
  IF _side = 'buy' THEN
    IF _stop_loss_price >= _entry_price THEN
      RETURN jsonb_build_object('error', 'stop_loss_must_be_below_entry_price');
    END IF;
    IF _target_price <= _entry_price THEN
      RETURN jsonb_build_object('error', 'target_must_be_above_entry_price');
    END IF;
  ELSE
    IF _stop_loss_price <= _entry_price THEN
      RETURN jsonb_build_object('error', 'stop_loss_must_be_above_entry_for_short');
    END IF;
    IF _target_price >= _entry_price THEN
      RETURN jsonb_build_object('error', 'target_must_be_below_entry_for_short');
    END IF;
  END IF;

  -- Check balance
  SELECT balance, locked_balance INTO _balance, _locked
  FROM portfolio_balance
  WHERE user_id = _user_id AND market = 'stock'
  FOR UPDATE;

  _total := _entry_price * _quantity;
  IF _total > _balance THEN
    RETURN jsonb_build_object('error', 'insufficient_balance');
  END IF;

  -- Deduct balance and lock funds
  UPDATE portfolio_balance
  SET balance = balance - _total,
      locked_balance = locked_balance + _total,
      updated_at = now()
  WHERE user_id = _user_id AND market = 'stock';

  -- Create parent order (the entry, immediately filled at market)
  INSERT INTO limit_orders (
    id, user_id, symbol, yahoo_symbol, stock_name, side, order_type,
    order_category, limit_price, quantity, locked_amount, status,
    bracket_group_id, stop_loss_price, target_price,
    executed_price, executed_at, last_status_reason
  ) VALUES (
    _parent_id, _user_id, _symbol, _yahoo_symbol, _stock_name, _side, 'market',
    'bracket', _entry_price, _quantity, _total, 'filled',
    _group_id, _stop_loss_price, _target_price,
    _entry_price, now(), 'market_entry'
  );

  -- Create SL child order
  INSERT INTO limit_orders (
    id, user_id, symbol, yahoo_symbol, stock_name, side, order_type,
    order_category, limit_price, quantity, locked_amount, status,
    parent_order_id, bracket_group_id
  ) VALUES (
    _sl_id, _user_id, _symbol, _yahoo_symbol, _stock_name,
    CASE WHEN _side = 'buy' THEN 'sell' ELSE 'buy' END,
    'stop_loss', 'stop_loss', _stop_loss_price, _quantity, 0, 'open',
    _parent_id, _group_id
  );

  -- Create TP child order
  INSERT INTO limit_orders (
    id, user_id, symbol, yahoo_symbol, stock_name, side, order_type,
    order_category, limit_price, quantity, locked_amount, status,
    parent_order_id, bracket_group_id
  ) VALUES (
    _tp_id, _user_id, _symbol, _yahoo_symbol, _stock_name,
    CASE WHEN _side = 'buy' THEN 'sell' ELSE 'buy' END,
    'target', 'target', _target_price, _quantity, 0, 'open',
    _parent_id, _group_id
  );

  -- Create position for the entry
  INSERT INTO paper_positions (user_id, symbol, side, entry_price, quantity, current_price, market, currency)
  VALUES (_user_id, _symbol, CASE WHEN _side = 'buy' THEN 'long' ELSE 'short' END, _entry_price, _quantity, _entry_price, 'stock', 'INR');

  -- Record the entry trade
  INSERT INTO paper_trades (user_id, symbol, side, price, quantity, total, market, currency)
  VALUES (_user_id, _symbol, _side, _entry_price, _quantity, _total, 'stock', 'INR');

  RETURN jsonb_build_object(
    'result', 'success',
    'parent_order_id', _parent_id,
    'bracket_group_id', _group_id,
    'sl_order_id', _sl_id,
    'tp_order_id', _tp_id
  );
END;
$$;

-- ============================================================
-- execute_bracket_leg: fills one SL or TP leg, cancels the other
-- ============================================================
CREATE OR REPLACE FUNCTION public.execute_bracket_leg(
  _user_id uuid,
  _order_id uuid,
  _current_price numeric,
  _reason text DEFAULT 'triggered'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _order record;
  _parent record;
  _sibling_id uuid;
  _position record;
  _pnl numeric;
  _sell_total numeric;
BEGIN
  -- Get the order being executed
  SELECT * INTO _order FROM limit_orders
  WHERE id = _order_id AND user_id = _user_id AND status = 'open'
  FOR UPDATE;

  IF _order IS NULL THEN
    RETURN jsonb_build_object('error', 'order_not_found_or_already_executed');
  END IF;

  IF _order.bracket_group_id IS NULL THEN
    RETURN jsonb_build_object('error', 'not_a_bracket_order');
  END IF;

  -- Get parent order
  SELECT * INTO _parent FROM limit_orders
  WHERE id = _order.parent_order_id AND user_id = _user_id;

  -- Find and cancel the sibling order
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

  -- Find the position
  SELECT * INTO _position FROM paper_positions
  WHERE user_id = _user_id AND symbol = _order.symbol AND market = 'stock'
  LIMIT 1
  FOR UPDATE;

  IF _position IS NULL THEN
    RETURN jsonb_build_object('error', 'position_not_found');
  END IF;

  -- Calculate P&L
  IF _position.side = 'long' THEN
    _pnl := (_current_price - _position.entry_price) * _order.quantity;
  ELSE
    _pnl := (_position.entry_price - _current_price) * _order.quantity;
  END IF;

  _sell_total := _current_price * _order.quantity;

  -- Record the exit trade
  INSERT INTO paper_trades (user_id, symbol, side, price, quantity, total, pnl, market, currency)
  VALUES (_user_id, _order.symbol, _order.side, _current_price, _order.quantity, _sell_total, _pnl, 'stock', 'INR');

  -- Remove/reduce position
  IF _position.quantity <= _order.quantity THEN
    DELETE FROM paper_positions WHERE id = _position.id;
  ELSE
    UPDATE paper_positions
    SET quantity = quantity - _order.quantity,
        current_price = _current_price
    WHERE id = _position.id;
  END IF;

  -- Unlock funds and credit balance
  UPDATE portfolio_balance
  SET locked_balance = GREATEST(locked_balance - (_parent.locked_amount), 0),
      balance = balance + _sell_total,
      updated_at = now()
  WHERE user_id = _user_id AND market = 'stock';

  RETURN jsonb_build_object(
    'result', 'success',
    'filled_price', _current_price,
    'pnl', _pnl,
    'category', _order.order_category
  );
END;
$$;

-- ============================================================
-- modify_sl_tp: update SL or TP price on an active bracket order
-- ============================================================
CREATE OR REPLACE FUNCTION public.modify_sl_tp(
  _user_id uuid,
  _order_id uuid,
  _new_price numeric
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _order record;
  _parent record;
BEGIN
  SELECT * INTO _order FROM limit_orders
  WHERE id = _order_id AND user_id = _user_id AND status = 'open'
  FOR UPDATE;

  IF _order IS NULL THEN
    RETURN jsonb_build_object('error', 'order_not_found');
  END IF;

  IF _order.order_category NOT IN ('stop_loss', 'target') THEN
    RETURN jsonb_build_object('error', 'not_sl_or_tp_order');
  END IF;

  -- Validate against parent entry price
  IF _order.parent_order_id IS NOT NULL THEN
    SELECT * INTO _parent FROM limit_orders WHERE id = _order.parent_order_id;
    IF _parent IS NOT NULL THEN
      IF _order.order_category = 'stop_loss' AND _parent.side = 'buy' AND _new_price >= _parent.executed_price THEN
        RETURN jsonb_build_object('error', 'sl_must_be_below_entry');
      END IF;
      IF _order.order_category = 'target' AND _parent.side = 'buy' AND _new_price <= _parent.executed_price THEN
        RETURN jsonb_build_object('error', 'tp_must_be_above_entry');
      END IF;
    END IF;
  END IF;

  UPDATE limit_orders
  SET limit_price = _new_price, updated_at = now()
  WHERE id = _order_id;

  -- Also update parent's cached SL/TP prices
  IF _order.parent_order_id IS NOT NULL THEN
    IF _order.order_category = 'stop_loss' THEN
      UPDATE limit_orders SET stop_loss_price = _new_price, updated_at = now()
      WHERE id = _order.parent_order_id;
    ELSIF _order.order_category = 'target' THEN
      UPDATE limit_orders SET target_price = _new_price, updated_at = now()
      WHERE id = _order.parent_order_id;
    END IF;
  END IF;

  RETURN jsonb_build_object('result', 'success', 'new_price', _new_price);
END;
$$;
