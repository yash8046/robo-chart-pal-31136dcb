ALTER TABLE public.sip_transactions
ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'success',
ADD COLUMN IF NOT EXISTS execution_key text,
ADD COLUMN IF NOT EXISTS metadata jsonb NOT NULL DEFAULT '{}'::jsonb;

CREATE UNIQUE INDEX IF NOT EXISTS idx_sip_transactions_execution_key
ON public.sip_transactions (execution_key)
WHERE execution_key IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_sip_holdings_user_symbol_asset
ON public.sip_holdings (user_id, symbol, asset_type);

CREATE OR REPLACE FUNCTION public.execute_sip_allocation(
  _plan_id uuid,
  _user_id uuid,
  _market text,
  _symbol text,
  _asset_type text,
  _amount numeric,
  _price numeric,
  _quantity numeric,
  _execution_key text,
  _next_run_at timestamptz,
  _reason text DEFAULT 'Monthly fixed SIP execution'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _balance record;
  _holding record;
  _new_balance numeric;
  _new_invested numeric;
  _new_qty numeric;
BEGIN
  IF auth.role() <> 'service_role' THEN
    RETURN jsonb_build_object('result', 'failed', 'reason', 'Forbidden');
  END IF;

  IF _amount <= 0 OR _price <= 0 OR _quantity <= 0 THEN
    RETURN jsonb_build_object('result', 'failed', 'reason', 'Invalid amount, price, or quantity');
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext(_execution_key));

  IF EXISTS (SELECT 1 FROM public.sip_transactions WHERE execution_key = _execution_key) THEN
    RETURN jsonb_build_object('result', 'duplicate', 'reason', 'SIP cycle already executed');
  END IF;

  SELECT * INTO _balance
  FROM public.portfolio_balance
  WHERE user_id = _user_id AND market = _market
  FOR UPDATE;

  IF NOT FOUND THEN
    INSERT INTO public.sip_transactions (
      sip_id, user_id, symbol, price, quantity, total, action, reason, status, execution_key, metadata
    ) VALUES (
      _plan_id, _user_id, _symbol, _price, 0, _amount, 'buy', 'Portfolio balance not initialized', 'failed', _execution_key,
      jsonb_build_object('market', _market, 'asset_type', _asset_type)
    );
    RETURN jsonb_build_object('result', 'failed', 'reason', 'Portfolio balance not initialized');
  END IF;

  IF _balance.balance < _amount THEN
    INSERT INTO public.sip_transactions (
      sip_id, user_id, symbol, price, quantity, total, action, reason, status, execution_key, metadata
    ) VALUES (
      _plan_id, _user_id, _symbol, _price, 0, _amount, 'buy', 'Insufficient balance', 'failed', _execution_key,
      jsonb_build_object('market', _market, 'asset_type', _asset_type, 'available_balance', _balance.balance)
    );

    UPDATE public.sip_plans
    SET next_run_at = _next_run_at, updated_at = now()
    WHERE id = _plan_id AND user_id = _user_id;

    RETURN jsonb_build_object('result', 'failed', 'reason', 'Insufficient balance');
  END IF;

  _new_balance := _balance.balance - _amount;

  UPDATE public.portfolio_balance
  SET balance = _new_balance, updated_at = now()
  WHERE id = _balance.id;

  INSERT INTO public.sip_transactions (
    sip_id, user_id, symbol, price, quantity, total, action, reason, status, execution_key, metadata
  ) VALUES (
    _plan_id, _user_id, _symbol, _price, _quantity, _amount, 'buy', _reason, 'success', _execution_key,
    jsonb_build_object('market', _market, 'asset_type', _asset_type, 'balance_after', _new_balance)
  );

  SELECT * INTO _holding
  FROM public.sip_holdings
  WHERE user_id = _user_id AND symbol = _symbol AND asset_type = _asset_type
  FOR UPDATE;

  IF FOUND THEN
    _new_invested := _holding.total_invested + _amount;
    _new_qty := _holding.total_qty + _quantity;

    UPDATE public.sip_holdings
    SET total_invested = _new_invested,
        total_qty = _new_qty,
        avg_price = _new_invested / NULLIF(_new_qty, 0),
        updated_at = now()
    WHERE id = _holding.id;
  ELSE
    INSERT INTO public.sip_holdings (user_id, symbol, asset_type, avg_price, total_qty, total_invested)
    VALUES (_user_id, _symbol, _asset_type, _price, _quantity, _amount);
  END IF;

  UPDATE public.sip_plans
  SET next_run_at = _next_run_at, updated_at = now()
  WHERE id = _plan_id AND user_id = _user_id;

  RETURN jsonb_build_object(
    'result', 'success',
    'price', _price,
    'quantity', _quantity,
    'amount', _amount,
    'balance_after', _new_balance,
    'next_run_at', _next_run_at
  );
END;
$$;