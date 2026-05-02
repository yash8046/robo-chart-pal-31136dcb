
-- ============================================================
-- 1. place_limit_buy_order
-- ============================================================
CREATE OR REPLACE FUNCTION public.place_limit_buy_order(
  _user_id uuid,
  _symbol text,
  _yahoo_symbol text,
  _stock_name text,
  _limit_price numeric,
  _quantity numeric,
  _time_in_force text DEFAULT 'DAY',
  _allow_market_fallback boolean DEFAULT false,
  _timeout_at timestamptz DEFAULT NULL,
  _expires_at timestamptz DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  _cost numeric;
  _balance public.portfolio_balance%ROWTYPE;
  _order public.limit_orders%ROWTYPE;
  _tif text;
BEGIN
  IF auth.uid() IS DISTINCT FROM _user_id THEN
    RETURN jsonb_build_object('error', 'forbidden');
  END IF;

  IF _limit_price <= 0 OR _quantity <= 0 THEN
    RETURN jsonb_build_object('error', 'invalid_order');
  END IF;

  _tif := COALESCE(NULLIF(upper(_time_in_force), ''), 'DAY');
  IF _tif NOT IN ('DAY', 'IOC') THEN
    RETURN jsonb_build_object('error', 'invalid_time_in_force');
  END IF;

  _cost := _limit_price * _quantity;

  SELECT * INTO _balance
  FROM public.portfolio_balance
  WHERE user_id = _user_id AND market = 'stock'
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'no_balance_record');
  END IF;

  IF (_balance.balance - _balance.locked_balance) < _cost THEN
    RETURN jsonb_build_object(
      'error', 'insufficient_balance',
      'required', _cost,
      'available', _balance.balance - _balance.locked_balance
    );
  END IF;

  -- Lock the funds
  UPDATE public.portfolio_balance
  SET locked_balance = locked_balance + _cost, updated_at = now()
  WHERE id = _balance.id;

  INSERT INTO public.limit_orders (
    user_id, symbol, yahoo_symbol, stock_name, side, order_type,
    limit_price, quantity, locked_amount, status,
    time_in_force, allow_market_fallback, timeout_at, expires_at,
    remaining_quantity, filled_quantity
  ) VALUES (
    _user_id, upper(_symbol), nullif(_yahoo_symbol, ''), _stock_name,
    'buy', 'limit', _limit_price, _quantity, _cost, 'pending',
    _tif, COALESCE(_allow_market_fallback, false), _timeout_at, _expires_at,
    _quantity, 0
  ) RETURNING * INTO _order;

  RETURN jsonb_build_object(
    'result', 'success',
    'order_id', _order.id,
    'locked_amount', _cost,
    'time_in_force', _tif
  );
END;
$$;

-- ============================================================
-- 2. execute_limit_buy_order
-- ============================================================
CREATE OR REPLACE FUNCTION public.execute_limit_buy_order(
  _user_id uuid,
  _order_id uuid,
  _current_price numeric,
  _reason text DEFAULT 'limit_triggered'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  _order public.limit_orders%ROWTYPE;
  _actual_cost numeric;
  _refund numeric;
  _balance public.portfolio_balance%ROWTYPE;
  _is_fallback boolean;
BEGIN
  IF auth.uid() IS DISTINCT FROM _user_id THEN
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

  _is_fallback := _reason IN ('market_fallback', 'timeout_market_fill');

  -- Normal buy limit needs price <= limit; fallback bypasses.
  IF NOT _is_fallback AND _current_price > _order.limit_price THEN
    RETURN jsonb_build_object('error', 'price_above_limit',
      'current', _current_price, 'limit', _order.limit_price);
  END IF;

  _actual_cost := _current_price * _order.quantity;

  -- Get balance record
  SELECT * INTO _balance
  FROM public.portfolio_balance
  WHERE user_id = _user_id AND market = 'stock'
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'no_balance_record');
  END IF;

  -- Unlock the locked amount and deduct actual cost
  _refund := _order.locked_amount - _actual_cost;

  UPDATE public.portfolio_balance
  SET balance = balance - _actual_cost,
      locked_balance = GREATEST(locked_balance - _order.locked_amount, 0),
      updated_at = now()
  WHERE id = _balance.id;

  -- Create position
  INSERT INTO public.paper_positions (symbol, user_id, side, entry_price, quantity, current_price, market, currency)
  VALUES (upper(_order.symbol), _user_id, 'long', _current_price, _order.quantity, _current_price, 'stock', 'INR');

  -- Log the trade
  INSERT INTO public.paper_trades (symbol, user_id, side, price, quantity, total, pnl, market, currency)
  VALUES (upper(_order.symbol), _user_id, 'buy', _current_price, _order.quantity,
    _actual_cost, 0, 'stock', 'INR');

  -- Mark order filled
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
$$;

-- ============================================================
-- 3. cancel_limit_order
-- ============================================================
CREATE OR REPLACE FUNCTION public.cancel_limit_order(
  _user_id uuid,
  _order_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  _order public.limit_orders%ROWTYPE;
BEGIN
  IF auth.uid() IS DISTINCT FROM _user_id THEN
    RETURN jsonb_build_object('error', 'forbidden');
  END IF;

  SELECT * INTO _order
  FROM public.limit_orders
  WHERE id = _order_id AND user_id = _user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'order_not_found');
  END IF;

  IF _order.status NOT IN ('pending', 'open', 'partially_filled') THEN
    RETURN jsonb_build_object('result', 'already_final', 'status', _order.status);
  END IF;

  -- Unlock funds for buy orders
  IF _order.side = 'buy' AND _order.locked_amount > 0 THEN
    UPDATE public.portfolio_balance
    SET locked_balance = GREATEST(locked_balance - _order.locked_amount, 0),
        updated_at = now()
    WHERE user_id = _user_id AND market = 'stock';
  END IF;

  UPDATE public.limit_orders
  SET status = 'cancelled',
      cancelled_at = now(),
      updated_at = now(),
      remaining_quantity = 0,
      last_status_reason = 'user_cancelled'
  WHERE id = _order.id;

  RETURN jsonb_build_object('result', 'success', 'unlocked', _order.locked_amount);
END;
$$;

-- ============================================================
-- 4. expire_limit_order
-- ============================================================
CREATE OR REPLACE FUNCTION public.expire_limit_order(
  _user_id uuid,
  _order_id uuid,
  _reason text DEFAULT 'expired_eod'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  _order public.limit_orders%ROWTYPE;
BEGIN
  IF auth.uid() IS DISTINCT FROM _user_id THEN
    RETURN jsonb_build_object('error', 'forbidden');
  END IF;

  SELECT * INTO _order
  FROM public.limit_orders
  WHERE id = _order_id AND user_id = _user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'order_not_found');
  END IF;

  IF _order.status NOT IN ('pending', 'open', 'partially_filled') THEN
    RETURN jsonb_build_object('result', 'already_final', 'status', _order.status);
  END IF;

  -- Unlock funds for buy orders
  IF _order.side = 'buy' AND _order.locked_amount > 0 THEN
    UPDATE public.portfolio_balance
    SET locked_balance = GREATEST(locked_balance - _order.locked_amount, 0),
        updated_at = now()
    WHERE user_id = _user_id AND market = 'stock';
  END IF;

  UPDATE public.limit_orders
  SET status = 'cancelled',
      cancelled_at = now(),
      updated_at = now(),
      remaining_quantity = 0,
      last_status_reason = _reason
  WHERE id = _order.id;

  RETURN jsonb_build_object('result', 'success', 'reason', _reason, 'unlocked', _order.locked_amount);
END;
$$;

-- ============================================================
-- 5. reschedule_limit_order
-- ============================================================
CREATE OR REPLACE FUNCTION public.reschedule_limit_order(
  _user_id uuid,
  _order_id uuid,
  _expires_at timestamptz DEFAULT NULL,
  _timeout_at timestamptz DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  _order public.limit_orders%ROWTYPE;
BEGIN
  IF auth.uid() IS DISTINCT FROM _user_id THEN
    RETURN jsonb_build_object('error', 'forbidden');
  END IF;

  SELECT * INTO _order
  FROM public.limit_orders
  WHERE id = _order_id AND user_id = _user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'order_not_found');
  END IF;

  IF _order.status NOT IN ('pending', 'open', 'partially_filled') THEN
    RETURN jsonb_build_object('result', 'already_final', 'status', _order.status);
  END IF;

  UPDATE public.limit_orders
  SET expires_at = _expires_at,
      timeout_at = _timeout_at,
      updated_at = now()
  WHERE id = _order.id;

  RETURN jsonb_build_object('result', 'success', 'new_expires_at', _expires_at, 'new_timeout_at', _timeout_at);
END;
$$;
