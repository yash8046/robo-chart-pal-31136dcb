-- 1) Extend sip_plans with scheduling/observability fields
ALTER TABLE public.sip_plans
  ADD COLUMN IF NOT EXISTS original_sip_day integer,
  ADD COLUMN IF NOT EXISTS next_target_date date,
  ADD COLUMN IF NOT EXISTS last_execution_at timestamptz,
  ADD COLUMN IF NOT EXISTS last_execution_status text;

-- Sanity range for the day-of-month anchor
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'sip_plans_original_sip_day_range'
  ) THEN
    ALTER TABLE public.sip_plans
      ADD CONSTRAINT sip_plans_original_sip_day_range
      CHECK (original_sip_day IS NULL OR (original_sip_day BETWEEN 1 AND 31));
  END IF;
END$$;

-- 2) Backfill from existing data (IST calendar)
UPDATE public.sip_plans
SET original_sip_day = EXTRACT(DAY FROM (start_date::timestamp AT TIME ZONE 'Asia/Kolkata'))::int
WHERE original_sip_day IS NULL;

UPDATE public.sip_plans
SET next_target_date = (next_run_at AT TIME ZONE 'Asia/Kolkata')::date
WHERE next_target_date IS NULL AND next_run_at IS NOT NULL;

-- 3) Replace execute_sip_allocation: accept next_target_date + status, persist both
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
  _next_target_date date DEFAULT NULL,
  _reason text DEFAULT 'Monthly fixed SIP execution'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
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
  WHERE user_id = _user_id AND market = 'stock'
  FOR UPDATE;

  IF NOT FOUND THEN
    INSERT INTO public.sip_transactions (
      sip_id, user_id, symbol, price, quantity, total, action, reason, status, execution_key, metadata
    ) VALUES (
      _plan_id, _user_id, _symbol, _price, 0, _amount, 'buy', 'Portfolio balance not initialized', 'failed', _execution_key,
      jsonb_build_object('market', _market, 'asset_type', _asset_type)
    );
    UPDATE public.sip_plans
    SET last_execution_at = now(),
        last_execution_status = 'failed_no_balance_row',
        updated_at = now()
    WHERE id = _plan_id AND user_id = _user_id;
    RETURN jsonb_build_object('result', 'failed', 'reason', 'Portfolio balance not initialized');
  END IF;

  IF _balance.balance < _amount THEN
    INSERT INTO public.sip_transactions (
      sip_id, user_id, symbol, price, quantity, total, action, reason, status, execution_key, metadata
    ) VALUES (
      _plan_id, _user_id, _symbol, _price, 0, _amount, 'buy', 'Insufficient balance', 'failed', _execution_key,
      jsonb_build_object('market', _market, 'asset_type', _asset_type, 'available_balance', _balance.balance)
    );

    -- Advance schedule even on insufficient-balance so user isn't permanently stuck on one date
    UPDATE public.sip_plans
    SET next_run_at = _next_run_at,
        next_target_date = COALESCE(_next_target_date, next_target_date),
        last_execution_at = now(),
        last_execution_status = 'insufficient_balance',
        updated_at = now()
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
  SET next_run_at = _next_run_at,
      next_target_date = COALESCE(_next_target_date, next_target_date),
      last_execution_at = now(),
      last_execution_status = 'success',
      updated_at = now()
  WHERE id = _plan_id AND user_id = _user_id;

  RETURN jsonb_build_object(
    'result', 'success',
    'price', _price,
    'quantity', _quantity,
    'amount', _amount,
    'balance_after', _new_balance,
    'next_run_at', _next_run_at,
    'next_target_date', _next_target_date
  );
END;
$function$;