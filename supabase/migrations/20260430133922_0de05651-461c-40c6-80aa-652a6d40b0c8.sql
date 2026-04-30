-- ============================================================================
-- 1. Schema: add TIF, expiry, fallback, fill tracking, reason columns
-- ============================================================================

ALTER TABLE public.limit_orders
  ADD COLUMN IF NOT EXISTS time_in_force text NOT NULL DEFAULT 'DAY',
  ADD COLUMN IF NOT EXISTS allow_market_fallback boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS expires_at timestamptz,
  ADD COLUMN IF NOT EXISTS timeout_at timestamptz,
  ADD COLUMN IF NOT EXISTS filled_quantity numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS remaining_quantity numeric,
  ADD COLUMN IF NOT EXISTS avg_fill_price numeric,
  ADD COLUMN IF NOT EXISTS last_status_reason text;

-- Backfill remaining_quantity for legacy rows.
UPDATE public.limit_orders
SET remaining_quantity = quantity
WHERE remaining_quantity IS NULL;

-- Migrate legacy 'executed' status → 'filled' so the new state machine is canonical.
UPDATE public.limit_orders
SET status = 'filled',
    filled_quantity = quantity,
    remaining_quantity = 0,
    avg_fill_price = COALESCE(avg_fill_price, executed_price)
WHERE status = 'executed';

-- Constrain TIF and status going forward.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'limit_orders_tif_check'
  ) THEN
    ALTER TABLE public.limit_orders
      ADD CONSTRAINT limit_orders_tif_check
      CHECK (time_in_force IN ('DAY', 'IOC'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'limit_orders_status_check'
  ) THEN
    ALTER TABLE public.limit_orders
      ADD CONSTRAINT limit_orders_status_check
      CHECK (status IN ('pending','open','filled','partially_filled','cancelled','rejected'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_limit_orders_open_expiry
ON public.limit_orders (status, timeout_at, expires_at)
WHERE status IN ('pending','open');

-- ============================================================================
-- 2. place_limit_buy_order — accepts TIF, fallback toggle, timeout/expiry
-- ============================================================================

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
SET search_path = public
AS $$
DECLARE
  _balance public.portfolio_balance%ROWTYPE;
  _required_amount numeric;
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
  IF _tif NOT IN ('DAY','IOC') THEN
    RETURN jsonb_build_object('error', 'invalid_time_in_force');
  END IF;

  _required_amount := round((_limit_price * _quantity)::numeric, 2);

  SELECT * INTO _balance
  FROM public.portfolio_balance
  WHERE user_id = _user_id AND market = 'stock'
  FOR UPDATE;

  IF NOT FOUND THEN
    INSERT INTO public.portfolio_balance (user_id, market, balance, initial_balance, currency, locked_balance)
    VALUES (_user_id, 'stock', 1000000, 1000000, 'INR', 0)
    RETURNING * INTO _balance;
  END IF;

  IF _balance.balance < _required_amount THEN
    RETURN jsonb_build_object(
      'error', 'insufficient_available_balance',
      'required', _required_amount,
      'available', _balance.balance,
      'locked', _balance.locked_balance
    );
  END IF;

  UPDATE public.portfolio_balance
  SET balance = balance - _required_amount,
      locked_balance = locked_balance + _required_amount,
      updated_at = now()
  WHERE id = _balance.id;

  INSERT INTO public.limit_orders (
    user_id, symbol, yahoo_symbol, stock_name, side, order_type,
    limit_price, quantity, locked_amount, status,
    time_in_force, allow_market_fallback, timeout_at, expires_at,
    remaining_quantity, filled_quantity
  ) VALUES (
    _user_id, upper(_symbol), nullif(_yahoo_symbol, ''), _stock_name,
    'buy', 'limit', _limit_price, _quantity, _required_amount, 'pending',
    _tif, COALESCE(_allow_market_fallback, false), _timeout_at, _expires_at,
    _quantity, 0
  ) RETURNING * INTO _order;

  RETURN jsonb_build_object(
    'result', 'success',
    'order_id', _order.id,
    'locked_amount', _required_amount,
    'time_in_force', _tif
  );
END;
$$;

-- ============================================================================
-- 3. place_limit_sell_order — same new fields, no cash lock
-- ============================================================================

CREATE OR REPLACE FUNCTION public.place_limit_sell_order(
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
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _position_qty numeric;
  _pending_qty numeric;
  _available_qty numeric;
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
  IF _tif NOT IN ('DAY','IOC') THEN
    RETURN jsonb_build_object('error', 'invalid_time_in_force');
  END IF;

  SELECT COALESCE(SUM(quantity), 0) INTO _position_qty
  FROM public.paper_positions
  WHERE user_id = _user_id AND market = 'stock' AND upper(symbol) = upper(_symbol);

  SELECT COALESCE(SUM(remaining_quantity), 0) INTO _pending_qty
  FROM public.limit_orders
  WHERE user_id = _user_id
    AND status IN ('pending','open','partially_filled')
    AND side = 'sell'
    AND upper(symbol) = upper(_symbol);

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
    limit_price, quantity, locked_amount, status,
    time_in_force, allow_market_fallback, timeout_at, expires_at,
    remaining_quantity, filled_quantity
  ) VALUES (
    _user_id, upper(_symbol), nullif(_yahoo_symbol, ''), _stock_name,
    'sell', 'limit', _limit_price, _quantity, 0, 'pending',
    _tif, COALESCE(_allow_market_fallback, false), _timeout_at, _expires_at,
    _quantity, 0
  ) RETURNING * INTO _order;

  RETURN jsonb_build_object(
    'result', 'success',
    'order_id', _order.id,
    'time_in_force', _tif
  );
END;
$$;

-- ============================================================================
-- 4. execute_limit_buy_order — now sets status=filled and tracks fill stats
-- ============================================================================

CREATE OR REPLACE FUNCTION public.execute_limit_buy_order(
  _user_id uuid,
  _order_id uuid,
  _current_price numeric,
  _reason text DEFAULT 'limit_triggered'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _order public.limit_orders%ROWTYPE;
  _execution_price numeric;
  _actual_total numeric;
  _release_amount numeric;
  _position public.paper_positions%ROWTYPE;
  _new_qty numeric;
  _new_entry numeric;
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
  WHERE id = _order_id AND user_id = _user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'not_found');
  END IF;

  IF _order.status NOT IN ('pending','open') THEN
    RETURN jsonb_build_object('result', 'already_final', 'status', _order.status);
  END IF;

  _is_fallback := _reason IN ('market_fallback','timeout_market_fill');

  -- For normal limit triggers, enforce the limit; market fallback bypasses it.
  IF NOT _is_fallback AND _current_price > _order.limit_price THEN
    RETURN jsonb_build_object('result', 'not_triggered', 'current_price', _current_price, 'limit_price', _order.limit_price);
  END IF;

  -- Limit fills cap at limit price; market fallback fills at market.
  _execution_price := CASE WHEN _is_fallback THEN _current_price ELSE LEAST(_current_price, _order.limit_price) END;
  _actual_total := round((_execution_price * _order.quantity)::numeric, 2);
  _release_amount := GREATEST(0, _order.locked_amount - _actual_total);

  UPDATE public.portfolio_balance
  SET locked_balance = GREATEST(0, locked_balance - _order.locked_amount),
      balance = balance + _release_amount,
      updated_at = now()
  WHERE user_id = _user_id AND market = 'stock';

  INSERT INTO public.paper_trades (user_id, symbol, side, price, quantity, total, market, currency)
  VALUES (_user_id, _order.symbol, 'buy', _execution_price, _order.quantity, _actual_total, 'stock', 'INR');

  SELECT * INTO _position
  FROM public.paper_positions
  WHERE user_id = _user_id AND symbol = _order.symbol AND market = 'stock' AND side = 'long'
  FOR UPDATE;

  IF FOUND THEN
    _new_qty := _position.quantity + _order.quantity;
    _new_entry := ((_position.entry_price * _position.quantity) + _actual_total) / NULLIF(_new_qty, 0);

    UPDATE public.paper_positions
    SET quantity = _new_qty,
        entry_price = _new_entry,
        current_price = _execution_price
    WHERE id = _position.id;
  ELSE
    INSERT INTO public.paper_positions (user_id, symbol, side, entry_price, quantity, current_price, market, currency)
    VALUES (_user_id, _order.symbol, 'long', _execution_price, _order.quantity, _execution_price, 'stock', 'INR');
  END IF;

  UPDATE public.limit_orders
  SET status = 'filled',
      executed_price = _execution_price,
      avg_fill_price = _execution_price,
      filled_quantity = _order.quantity,
      remaining_quantity = 0,
      executed_at = now(),
      last_status_reason = _reason
  WHERE id = _order.id;

  RETURN jsonb_build_object(
    'result', 'success',
    'executed_price', _execution_price,
    'quantity', _order.quantity,
    'total', _actual_total,
    'released_amount', _release_amount,
    'reason', _reason,
    'fallback', _is_fallback
  );
END;
$$;

-- ============================================================================
-- 5. execute_limit_sell_order — same upgrades, FIFO from positions
-- ============================================================================

CREATE OR REPLACE FUNCTION public.execute_limit_sell_order(
  _user_id uuid,
  _order_id uuid,
  _current_price numeric,
  _reason text DEFAULT 'limit_triggered'
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _order public.limit_orders%ROWTYPE;
  _remaining numeric;
  _pos public.paper_positions%ROWTYPE;
  _take numeric;
  _proceeds numeric := 0;
  _total_pnl numeric := 0;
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
  WHERE id = _order_id AND user_id = _user_id AND side = 'sell'
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'order_not_found');
  END IF;

  IF _order.status NOT IN ('pending','open') THEN
    RETURN jsonb_build_object('result', 'already_final', 'status', _order.status);
  END IF;

  _is_fallback := _reason IN ('market_fallback','timeout_market_fill');

  -- Normal sell limit needs price >= limit; fallback bypasses.
  IF NOT _is_fallback AND _current_price < _order.limit_price THEN
    RETURN jsonb_build_object('result', 'not_triggered', 'current_price', _current_price, 'limit_price', _order.limit_price);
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
    SET status = 'cancelled', cancelled_at = now(),
        last_status_reason = 'insufficient_holdings_at_execution'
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
  SET status = 'filled',
      executed_price = _current_price,
      avg_fill_price = _current_price,
      filled_quantity = _order.quantity,
      remaining_quantity = 0,
      executed_at = now(),
      last_status_reason = _reason
  WHERE id = _order.id;

  RETURN jsonb_build_object(
    'result', 'success',
    'proceeds', _proceeds,
    'pnl', _total_pnl,
    'reason', _reason,
    'fallback', _is_fallback
  );
END;
$$;

-- ============================================================================
-- 6. expire_limit_order — used by client engine when timeout/expiry is reached
--    Releases locked funds, marks status=cancelled, stamps a reason.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.expire_limit_order(
  _user_id uuid,
  _order_id uuid,
  _reason text DEFAULT 'timeout'
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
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
    RETURN jsonb_build_object('error', 'not_found');
  END IF;

  IF _order.status NOT IN ('pending','open') THEN
    RETURN jsonb_build_object('result', 'already_final', 'status', _order.status);
  END IF;

  IF _order.side = 'buy' AND _order.locked_amount > 0 THEN
    UPDATE public.portfolio_balance
    SET balance = balance + _order.locked_amount,
        locked_balance = GREATEST(0, locked_balance - _order.locked_amount),
        updated_at = now()
    WHERE user_id = _user_id AND market = 'stock';
  END IF;

  UPDATE public.limit_orders
  SET status = 'cancelled',
      cancelled_at = now(),
      last_status_reason = COALESCE(NULLIF(_reason, ''), 'timeout'),
      remaining_quantity = 0
  WHERE id = _order.id;

  RETURN jsonb_build_object(
    'result', 'success',
    'released_amount', CASE WHEN _order.side = 'buy' THEN _order.locked_amount ELSE 0 END,
    'reason', COALESCE(NULLIF(_reason, ''), 'timeout')
  );
END;
$$;

-- ============================================================================
-- 7. cancel_limit_order — keep behavior, stamp reason 'user_cancelled'
-- ============================================================================

CREATE OR REPLACE FUNCTION public.cancel_limit_order(
  _user_id uuid,
  _order_id uuid
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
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

  IF _order.status NOT IN ('pending','open') THEN
    RETURN jsonb_build_object('error', 'not_pending', 'status', _order.status);
  END IF;

  IF _order.side = 'buy' AND _order.locked_amount > 0 THEN
    UPDATE public.portfolio_balance
    SET balance = balance + _order.locked_amount,
        locked_balance = GREATEST(0, locked_balance - _order.locked_amount),
        updated_at = now()
    WHERE user_id = _user_id AND market = 'stock';
  END IF;

  UPDATE public.limit_orders
  SET status = 'cancelled',
      cancelled_at = now(),
      remaining_quantity = 0,
      last_status_reason = 'user_cancelled'
  WHERE id = _order.id;

  RETURN jsonb_build_object('result', 'success');
END;
$$;

-- ============================================================================
-- 8. Permissions
-- ============================================================================

REVOKE ALL ON FUNCTION public.place_limit_buy_order(uuid, text, text, text, numeric, numeric, text, boolean, timestamptz, timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.place_limit_sell_order(uuid, text, text, text, numeric, numeric, text, boolean, timestamptz, timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.execute_limit_buy_order(uuid, uuid, numeric, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.execute_limit_sell_order(uuid, uuid, numeric, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.expire_limit_order(uuid, uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.cancel_limit_order(uuid, uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.place_limit_buy_order(uuid, text, text, text, numeric, numeric, text, boolean, timestamptz, timestamptz) TO authenticated;
GRANT EXECUTE ON FUNCTION public.place_limit_sell_order(uuid, text, text, text, numeric, numeric, text, boolean, timestamptz, timestamptz) TO authenticated;
GRANT EXECUTE ON FUNCTION public.execute_limit_buy_order(uuid, uuid, numeric, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.execute_limit_sell_order(uuid, uuid, numeric, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.expire_limit_order(uuid, uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_limit_order(uuid, uuid) TO authenticated;