-- Add locked balance support to simulated stock portfolio cash
ALTER TABLE public.portfolio_balance
ADD COLUMN IF NOT EXISTS locked_balance numeric NOT NULL DEFAULT 0;

-- Create pending limit orders table
CREATE TABLE IF NOT EXISTS public.limit_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  symbol text NOT NULL,
  yahoo_symbol text,
  stock_name text NOT NULL,
  side text NOT NULL DEFAULT 'buy',
  order_type text NOT NULL DEFAULT 'limit',
  limit_price numeric NOT NULL,
  quantity numeric NOT NULL,
  locked_amount numeric NOT NULL,
  executed_price numeric,
  status text NOT NULL DEFAULT 'pending',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  executed_at timestamptz,
  cancelled_at timestamptz,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb
);

ALTER TABLE public.limit_orders ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users read own limit orders" ON public.limit_orders;
CREATE POLICY "Users read own limit orders"
ON public.limit_orders
FOR SELECT
TO authenticated
USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Deny direct limit order insert" ON public.limit_orders;
CREATE POLICY "Deny direct limit order insert"
ON public.limit_orders
FOR INSERT
TO authenticated
WITH CHECK (false);

DROP POLICY IF EXISTS "Deny direct limit order update" ON public.limit_orders;
CREATE POLICY "Deny direct limit order update"
ON public.limit_orders
FOR UPDATE
TO authenticated
USING (false)
WITH CHECK (false);

DROP POLICY IF EXISTS "Deny direct limit order delete" ON public.limit_orders;
CREATE POLICY "Deny direct limit order delete"
ON public.limit_orders
FOR DELETE
TO authenticated
USING (false);

CREATE INDEX IF NOT EXISTS idx_limit_orders_user_status
ON public.limit_orders (user_id, status, created_at DESC);

CREATE OR REPLACE FUNCTION public.update_limit_orders_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS update_limit_orders_updated_at ON public.limit_orders;
CREATE TRIGGER update_limit_orders_updated_at
BEFORE UPDATE ON public.limit_orders
FOR EACH ROW
EXECUTE FUNCTION public.update_limit_orders_updated_at();

CREATE OR REPLACE FUNCTION public.place_limit_buy_order(
  _user_id uuid,
  _symbol text,
  _yahoo_symbol text,
  _stock_name text,
  _limit_price numeric,
  _quantity numeric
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
BEGIN
  IF auth.uid() IS DISTINCT FROM _user_id THEN
    RETURN jsonb_build_object('error', 'forbidden');
  END IF;

  IF _limit_price <= 0 OR _quantity <= 0 THEN
    RETURN jsonb_build_object('error', 'invalid_order');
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
    limit_price, quantity, locked_amount, status
  ) VALUES (
    _user_id, upper(_symbol), nullif(_yahoo_symbol, ''), _stock_name,
    'buy', 'limit', _limit_price, _quantity, _required_amount, 'pending'
  ) RETURNING * INTO _order;

  RETURN jsonb_build_object(
    'result', 'success',
    'order_id', _order.id,
    'locked_amount', _required_amount
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.cancel_limit_order(
  _user_id uuid,
  _order_id uuid
)
RETURNS jsonb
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

  IF _order.status <> 'pending' THEN
    RETURN jsonb_build_object('error', 'not_pending', 'status', _order.status);
  END IF;

  UPDATE public.portfolio_balance
  SET balance = balance + _order.locked_amount,
      locked_balance = GREATEST(0, locked_balance - _order.locked_amount),
      updated_at = now()
  WHERE user_id = _user_id AND market = 'stock';

  UPDATE public.limit_orders
  SET status = 'cancelled', cancelled_at = now()
  WHERE id = _order_id;

  RETURN jsonb_build_object('result', 'success', 'released_amount', _order.locked_amount);
END;
$$;

CREATE OR REPLACE FUNCTION public.execute_limit_buy_order(
  _user_id uuid,
  _order_id uuid,
  _current_price numeric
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

  IF _order.status <> 'pending' THEN
    RETURN jsonb_build_object('result', 'already_final', 'status', _order.status);
  END IF;

  IF _current_price > _order.limit_price THEN
    RETURN jsonb_build_object('result', 'not_triggered', 'current_price', _current_price, 'limit_price', _order.limit_price);
  END IF;

  _execution_price := LEAST(_current_price, _order.limit_price);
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
  SET status = 'executed', executed_price = _execution_price, executed_at = now()
  WHERE id = _order.id;

  RETURN jsonb_build_object(
    'result', 'success',
    'executed_price', _execution_price,
    'quantity', _order.quantity,
    'total', _actual_total,
    'released_amount', _release_amount
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.place_limit_buy_order(uuid, text, text, text, numeric, numeric) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_limit_order(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.execute_limit_buy_order(uuid, uuid, numeric) TO authenticated;