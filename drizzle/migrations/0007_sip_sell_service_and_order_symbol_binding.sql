-- Allow the paper-trade backend (service role) to run SIP sales with its own price.
CREATE OR REPLACE FUNCTION public.sell_sip_units(_user_id uuid, _holding_id uuid, _quantity numeric, _price numeric)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  _holding public.sip_holdings%ROWTYPE;
  _plan public.sip_plans%ROWTYPE;
  _sell_qty numeric;
  _proceeds numeric;
  _cost_basis numeric;
  _remaining_qty numeric;
  _remaining_invested numeric;
BEGIN
  IF auth.role() <> 'service_role' AND auth.uid() IS DISTINCT FROM _user_id THEN
    RETURN jsonb_build_object('result', 'failed', 'reason', 'Forbidden');
  END IF;
  IF _quantity <= 0 OR _price <= 0 THEN
    RETURN jsonb_build_object('result', 'failed', 'reason', 'Invalid quantity or price');
  END IF;

  SELECT * INTO _holding FROM public.sip_holdings WHERE id = _holding_id AND user_id = _user_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('result', 'failed', 'reason', 'Holding not found'); END IF;
  IF _holding.total_qty <= 0 THEN RETURN jsonb_build_object('result', 'failed', 'reason', 'No units available'); END IF;

  _sell_qty := LEAST(_quantity, _holding.total_qty);
  _proceeds := round((_sell_qty * _price)::numeric, 2);
  _cost_basis := round((_holding.avg_price * _sell_qty)::numeric, 2);
  _remaining_qty := _holding.total_qty - _sell_qty;
  _remaining_invested := GREATEST(0, _holding.total_invested - _cost_basis);

  INSERT INTO public.portfolio_balance (user_id, market, balance, initial_balance, currency, locked_balance)
  VALUES (_user_id, 'stock', 1000000 + _proceeds, 1000000, 'INR', 0)
  ON CONFLICT (user_id, market)
  DO UPDATE SET balance = public.portfolio_balance.balance + _proceeds, updated_at = now();

  IF _remaining_qty <= 0.00000001 THEN
    DELETE FROM public.sip_holdings WHERE id = _holding.id;
  ELSE
    UPDATE public.sip_holdings
    SET total_qty = _remaining_qty, total_invested = _remaining_invested,
        avg_price = CASE WHEN _remaining_qty > 0 THEN _remaining_invested / _remaining_qty ELSE 0 END,
        updated_at = now()
    WHERE id = _holding.id;
  END IF;

  SELECT * INTO _plan FROM public.sip_plans
  WHERE user_id = _user_id AND symbol = _holding.symbol AND asset_type = _holding.asset_type
  ORDER BY created_at DESC LIMIT 1;
  IF FOUND THEN
    INSERT INTO public.sip_transactions (sip_id, user_id, symbol, price, quantity, total, action, reason)
    VALUES (_plan.id, _user_id, _holding.symbol, _price, _sell_qty, _proceeds, 'sell', 'Manual SIP units sold');
  END IF;

  RETURN jsonb_build_object('result', 'success', 'quantity', _sell_qty, 'price', _price,
    'proceeds', _proceeds, 'remaining_qty', GREATEST(0, _remaining_qty));
END;
$function$;

-- Limit orders are priced by their exchange code, so the code must belong to the stock.
-- Master-listed stocks always use the master code; otherwise the code's base must equal the symbol.
CREATE OR REPLACE FUNCTION public.limit_orders_bind_symbol()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE _master text; _y text; _base text;
BEGIN
  IF NEW.symbol IS NULL OR NEW.symbol LIKE '^%' THEN RETURN NEW; END IF;
  SELECT replace(upper(yahoo_symbol), '%26', '&') INTO _master FROM public.watchlist_stocks
   WHERE symbol = NEW.symbol AND yahoo_symbol IS NOT NULL LIMIT 1;
  IF _master IS NOT NULL THEN
    NEW.yahoo_symbol := _master;
    RETURN NEW;
  END IF;
  IF NEW.yahoo_symbol IS NULL OR NEW.yahoo_symbol = '' THEN RETURN NEW; END IF;
  _y := replace(upper(NEW.yahoo_symbol), '%26', '&');
  _base := regexp_replace(_y, '\.(NS|BO)$', '');
  IF _base <> replace(upper(NEW.symbol), '%26', '&') THEN
    RAISE EXCEPTION 'symbol_mismatch' USING ERRCODE = '22023';
  END IF;
  NEW.yahoo_symbol := _y;
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION public.limit_orders_bind_symbol() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_limit_orders_bind_symbol
BEFORE INSERT OR UPDATE OF symbol, yahoo_symbol ON public.limit_orders
FOR EACH ROW EXECUTE FUNCTION public.limit_orders_bind_symbol();
