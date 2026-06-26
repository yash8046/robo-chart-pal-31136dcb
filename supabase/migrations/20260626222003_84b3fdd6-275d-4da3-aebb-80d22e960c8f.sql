
-- 1) Allow GTC time-in-force so SIP sell queue orders can survive past EOD.
ALTER TABLE public.limit_orders DROP CONSTRAINT IF EXISTS limit_orders_tif_check;
ALTER TABLE public.limit_orders
  ADD CONSTRAINT limit_orders_tif_check
  CHECK (time_in_force = ANY (ARRAY['DAY'::text, 'IOC'::text, 'GTC'::text]));

-- 2) Always credit the unified 'stock' cash pool (portfolio_balance has no
-- separate crypto pool — see execute_limit_sell_order convention).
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

  -- portfolio_balance has no separate crypto pool — proceeds always credit
  -- the unified 'stock' cash pool regardless of asset_type.
  INSERT INTO public.portfolio_balance
    (user_id, market, balance, initial_balance, currency, locked_balance)
  VALUES (_user_id, 'stock', 1000000 + _proceeds, 1000000, 'INR', 0)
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

  INSERT INTO public.sip_transactions
    (sip_plan_id, user_id, symbol, action, amount, units, price_per_unit, status, executed_at, metadata)
  VALUES (
    _plan.id, _user_id, _holding.symbol, 'sell',
    _proceeds, _sell_qty, _current_price, 'success', now(),
    jsonb_build_object(
      'source','sip_sell_limit',
      'order_id', _order.id,
      'cost_basis', _cost_basis,
      'realized_pnl', _pnl,
      'asset_type', _holding.asset_type
    )
  );

  UPDATE public.limit_orders
     SET status='filled',
         executed_price=_current_price,
         avg_fill_price=_current_price,
         filled_quantity=_sell_qty,
         remaining_quantity=0,
         executed_at=now(),
         updated_at=now(),
         last_status_reason=_reason
   WHERE id=_order.id;

  RETURN jsonb_build_object(
    'result','success',
    'proceeds', _proceeds,
    'pnl', _pnl,
    'sell_qty', _sell_qty
  );
END;
$$;
