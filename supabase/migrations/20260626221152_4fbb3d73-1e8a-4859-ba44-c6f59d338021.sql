
-- ============================================================
-- 1. Extend limit_orders to host SIP sell orders
-- ============================================================
ALTER TABLE public.limit_orders
  ADD COLUMN IF NOT EXISTS order_kind text NOT NULL DEFAULT 'limit',
  ADD COLUMN IF NOT EXISTS sip_holding_id uuid REFERENCES public.sip_holdings(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS cost_basis_inr numeric;

CREATE INDEX IF NOT EXISTS idx_limit_orders_kind_status
  ON public.limit_orders (user_id, order_kind, status);

-- ============================================================
-- 2. FIFO preview RPC (read-only)
-- ============================================================
CREATE OR REPLACE FUNCTION public.preview_sip_fifo_sell(
  _holding_id uuid,
  _quantity numeric
) RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  _holding public.sip_holdings%ROWTYPE;
  _remaining numeric := _quantity;
  _cost_basis numeric := 0;
  _txn record;
  _take numeric;
  _consumed_already numeric;
  _sold_so_far numeric;
BEGIN
  SELECT * INTO _holding FROM public.sip_holdings
   WHERE id = _holding_id AND user_id = auth.uid();
  IF NOT FOUND THEN
    RETURN jsonb_build_object('error','holding_not_found');
  END IF;
  IF _quantity <= 0 OR _quantity > _holding.total_qty THEN
    RETURN jsonb_build_object('error','invalid_quantity');
  END IF;

  -- Sum already-sold units to skip them in FIFO
  SELECT COALESCE(SUM(quantity),0) INTO _sold_so_far
    FROM public.sip_transactions
   WHERE user_id = _holding.user_id
     AND symbol  = _holding.symbol
     AND action  = 'sell';

  -- Walk buy/contribution lots oldest-first
  FOR _txn IN
    SELECT quantity, price
      FROM public.sip_transactions
     WHERE user_id = _holding.user_id
       AND symbol  = _holding.symbol
       AND action IN ('buy','contribution')
     ORDER BY executed_at ASC, id ASC
  LOOP
    -- skip lots already consumed by prior sells
    IF _sold_so_far >= _txn.quantity THEN
      _sold_so_far := _sold_so_far - _txn.quantity;
      CONTINUE;
    END IF;
    _consumed_already := _sold_so_far;
    _sold_so_far := 0;

    _take := LEAST(_txn.quantity - _consumed_already, _remaining);
    _cost_basis := _cost_basis + _take * _txn.price;
    _remaining := _remaining - _take;
    EXIT WHEN _remaining <= 0.000000001;
  END LOOP;

  -- Fallback: if no buy txns are recorded (legacy holdings), use avg_price
  IF _remaining > 0.000000001 THEN
    _cost_basis := _cost_basis + _remaining * _holding.avg_price;
  END IF;

  RETURN jsonb_build_object(
    'quantity', _quantity,
    'cost_basis', round(_cost_basis::numeric, 4),
    'avg_cost', CASE WHEN _quantity > 0 THEN round((_cost_basis/_quantity)::numeric, 4) ELSE 0 END
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.preview_sip_fifo_sell(uuid, numeric) TO authenticated;

-- ============================================================
-- 3. Queue SIP sell order into limit_orders
-- ============================================================
CREATE OR REPLACE FUNCTION public.queue_sip_sell_order(
  _holding_id uuid,
  _quantity numeric,
  _limit_price numeric
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  _uid uuid := auth.uid();
  _holding public.sip_holdings%ROWTYPE;
  _plan public.sip_plans%ROWTYPE;
  _yahoo text;
  _is_us boolean := false;
  _cost jsonb;
  _cost_basis numeric;
  _existing_reserved numeric;
  _new_id uuid;
BEGIN
  IF _uid IS NULL THEN
    RETURN jsonb_build_object('error','unauthenticated');
  END IF;
  IF _quantity <= 0 OR _limit_price <= 0 THEN
    RETURN jsonb_build_object('error','invalid_input');
  END IF;

  SELECT * INTO _holding FROM public.sip_holdings
   WHERE id = _holding_id AND user_id = _uid
   FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','holding_not_found'); END IF;

  -- Already-reserved (queued sip_sell orders) for this holding
  SELECT COALESCE(SUM(quantity - COALESCE(filled_quantity,0)),0)
    INTO _existing_reserved
    FROM public.limit_orders
   WHERE user_id = _uid
     AND order_kind = 'sip_sell'
     AND sip_holding_id = _holding_id
     AND status IN ('pending','open','triggered','executing');

  IF (_existing_reserved + _quantity) > _holding.total_qty + 0.000000001 THEN
    RETURN jsonb_build_object('error','insufficient_units',
      'available', _holding.total_qty - _existing_reserved);
  END IF;

  -- Pick a representative plan for naming + market region
  SELECT * INTO _plan FROM public.sip_plans
   WHERE user_id = _uid AND symbol = _holding.symbol AND asset_type = _holding.asset_type
   ORDER BY created_at DESC LIMIT 1;

  -- Derive Yahoo symbol
  IF _holding.asset_type = 'crypto' THEN
    -- BTCUSDT → BTC-USD, ETHUSD → ETH-USD
    _yahoo := regexp_replace(_holding.symbol, '(USDT|USDC|BUSD|FDUSD|TUSD|USD)$', '') || '-USD';
  ELSE
    _is_us := COALESCE(_plan.strategy, '') ILIKE '%market:US%';
    IF _is_us OR _holding.symbol ~ '\.(NS|BO)$' THEN
      _yahoo := _holding.symbol; -- already suffixed or US
      IF NOT _is_us AND _holding.symbol !~ '\.(NS|BO)$' THEN
        _yahoo := _holding.symbol || '.NS';
      END IF;
    ELSE
      _yahoo := _holding.symbol || '.NS';
    END IF;
  END IF;

  -- FIFO cost basis (uses auth.uid() inside preview_sip_fifo_sell)
  _cost := public.preview_sip_fifo_sell(_holding_id, _quantity);
  IF (_cost->>'error') IS NOT NULL THEN
    RETURN _cost;
  END IF;
  _cost_basis := (_cost->>'cost_basis')::numeric;

  INSERT INTO public.limit_orders (
    user_id, symbol, yahoo_symbol, stock_name,
    side, order_type, order_category,
    limit_price, quantity, locked_amount,
    status, time_in_force, allow_market_fallback,
    price_currency, order_kind, sip_holding_id, cost_basis_inr,
    metadata
  ) VALUES (
    _uid, _holding.symbol, _yahoo, COALESCE(_plan.symbol, _holding.symbol),
    'sell', 'limit', 'limit',
    _limit_price, _quantity, 0,
    'pending', 'GTC', false,
    'INR', 'sip_sell', _holding_id, _cost_basis,
    jsonb_build_object('asset_type', _holding.asset_type, 'source','sip_sell')
  )
  RETURNING id INTO _new_id;

  RETURN jsonb_build_object(
    'result','success',
    'order_id', _new_id,
    'cost_basis', _cost_basis,
    'yahoo_symbol', _yahoo
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.queue_sip_sell_order(uuid, numeric, numeric) TO authenticated;

-- ============================================================
-- 4. Execute SIP sell order (called by execute-limit-orders cron)
--    Signature mirrors execute_limit_sell_order so the cron can
--    dispatch by changing only the rpc name.
-- ============================================================
CREATE OR REPLACE FUNCTION public.execute_sip_sell_order(
  _user_id uuid,
  _order_id uuid,
  _current_price numeric,
  _reason text DEFAULT 'limit_triggered'
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  _order public.limit_orders%ROWTYPE;
  _holding public.sip_holdings%ROWTYPE;
  _plan public.sip_plans%ROWTYPE;
  _sell_qty numeric;
  _proceeds numeric;
  _cost_basis numeric;
  _pnl numeric;
  _remaining_qty numeric;
  _remaining_invested numeric;
  _market text;
BEGIN
  IF auth.role() <> 'service_role' AND auth.uid() IS DISTINCT FROM _user_id THEN
    RETURN jsonb_build_object('error','forbidden');
  END IF;

  IF _current_price IS NULL OR _current_price <= 0 THEN
    RETURN jsonb_build_object('error','invalid_price');
  END IF;

  SELECT * INTO _order FROM public.limit_orders
   WHERE id = _order_id AND user_id = _user_id
     AND order_kind = 'sip_sell'
     AND status IN ('pending','open','triggered','executing')
   FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('result','already_final_or_not_found');
  END IF;

  UPDATE public.limit_orders
     SET status='executing', updated_at=now(), last_status_reason=_reason
   WHERE id=_order.id;

  SELECT * INTO _holding FROM public.sip_holdings
   WHERE id = _order.sip_holding_id AND user_id = _user_id
   FOR UPDATE;
  IF NOT FOUND OR _holding.total_qty <= 0 THEN
    UPDATE public.limit_orders
       SET status='failed', updated_at=now(),
           last_status_reason='holding_missing'
     WHERE id=_order.id;
    RETURN jsonb_build_object('error','holding_missing');
  END IF;

  _sell_qty := LEAST(_order.quantity, _holding.total_qty);
  _proceeds := round((_sell_qty * _current_price)::numeric, 4);
  _cost_basis := COALESCE(_order.cost_basis_inr, _holding.avg_price * _sell_qty);
  _pnl := _proceeds - _cost_basis;
  _remaining_qty := _holding.total_qty - _sell_qty;
  _remaining_invested := GREATEST(0, _holding.total_invested - _cost_basis);
  _market := CASE WHEN _holding.asset_type = 'crypto' THEN 'crypto' ELSE 'stock' END;

  INSERT INTO public.portfolio_balance
    (user_id, market, balance, initial_balance, currency, locked_balance)
  VALUES (_user_id, _market, 1000000 + _proceeds, 1000000, 'INR', 0)
  ON CONFLICT (user_id, market)
  DO UPDATE SET balance = public.portfolio_balance.balance + _proceeds,
                updated_at = now();

  IF _remaining_qty <= 0.00000001 THEN
    DELETE FROM public.sip_holdings WHERE id = _holding.id;
  ELSE
    UPDATE public.sip_holdings
       SET total_qty = _remaining_qty,
           total_invested = _remaining_invested,
           avg_price = CASE WHEN _remaining_qty > 0
                            THEN _remaining_invested / _remaining_qty
                            ELSE 0 END,
           updated_at = now()
     WHERE id = _holding.id;
  END IF;

  SELECT * INTO _plan FROM public.sip_plans
   WHERE user_id = _user_id AND symbol = _holding.symbol AND asset_type = _holding.asset_type
   ORDER BY created_at DESC LIMIT 1;

  IF FOUND THEN
    INSERT INTO public.sip_transactions (sip_id, user_id, symbol, price, quantity, total, action, reason, metadata)
    VALUES (_plan.id, _user_id, _holding.symbol, _current_price, _sell_qty, _proceeds, 'sell',
            'Queued SIP sell filled',
            jsonb_build_object('order_id', _order.id, 'cost_basis', _cost_basis, 'realized_pnl', _pnl));
  END IF;

  UPDATE public.limit_orders
     SET status='filled',
         executed_price=_current_price,
         avg_fill_price=_current_price,
         filled_quantity=_sell_qty,
         remaining_quantity=GREATEST(0, _order.quantity - _sell_qty),
         executed_at=now(),
         updated_at=now(),
         last_status_reason=_reason,
         metadata = COALESCE(metadata,'{}'::jsonb)
                  || jsonb_build_object('realized_pnl', _pnl, 'cost_basis', _cost_basis)
   WHERE id=_order.id;

  RETURN jsonb_build_object(
    'result','success',
    'quantity', _sell_qty,
    'fill_price', _current_price,
    'proceeds', _proceeds,
    'cost_basis', _cost_basis,
    'pnl', _pnl
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.execute_sip_sell_order(uuid, uuid, numeric, text) TO authenticated, service_role;
