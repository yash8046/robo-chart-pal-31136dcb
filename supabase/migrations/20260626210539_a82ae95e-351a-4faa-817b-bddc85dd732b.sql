
CREATE TABLE public.sip_sell_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  holding_id uuid NOT NULL,
  symbol text NOT NULL,
  asset_type text NOT NULL,
  quantity numeric NOT NULL,
  limit_price numeric NOT NULL,
  status text NOT NULL DEFAULT 'queued',
  fill_price numeric,
  filled_at timestamptz,
  cancelled_at timestamptz,
  last_attempt_at timestamptz,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_sip_sell_orders_user_status ON public.sip_sell_orders(user_id, status);
CREATE INDEX idx_sip_sell_orders_status_created ON public.sip_sell_orders(status, created_at);
CREATE INDEX idx_sip_sell_orders_holding ON public.sip_sell_orders(holding_id);

GRANT SELECT, INSERT, UPDATE ON public.sip_sell_orders TO authenticated;
GRANT ALL ON public.sip_sell_orders TO service_role;

ALTER TABLE public.sip_sell_orders ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users view own sip sell orders"
  ON public.sip_sell_orders FOR SELECT
  TO authenticated USING (auth.uid() = user_id);

CREATE POLICY "Users insert own sip sell orders"
  ON public.sip_sell_orders FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users cancel own queued sip sell orders"
  ON public.sip_sell_orders FOR UPDATE
  TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

ALTER PUBLICATION supabase_realtime ADD TABLE public.sip_sell_orders;

-- updated_at trigger
CREATE OR REPLACE FUNCTION public.tg_sip_sell_orders_touch()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN NEW.updated_at = now(); RETURN NEW; END; $$;

CREATE TRIGGER trg_sip_sell_orders_touch
  BEFORE UPDATE ON public.sip_sell_orders
  FOR EACH ROW EXECUTE FUNCTION public.tg_sip_sell_orders_touch();

-- ============================================================
-- fill_sip_sell_order: service-role-only atomic fill
-- ============================================================
CREATE OR REPLACE FUNCTION public.fill_sip_sell_order(
  _order_id uuid,
  _fill_price numeric
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _order public.sip_sell_orders%ROWTYPE;
  _holding public.sip_holdings%ROWTYPE;
  _plan public.sip_plans%ROWTYPE;
  _sell_qty numeric;
  _proceeds numeric;
  _cost_basis numeric;
  _remaining_qty numeric;
  _remaining_invested numeric;
  _market text;
BEGIN
  SELECT * INTO _order FROM public.sip_sell_orders
    WHERE id = _order_id FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('result','failed','reason','Order not found');
  END IF;

  IF _order.status <> 'queued' THEN
    RETURN jsonb_build_object('result','failed','reason','Order not queued');
  END IF;

  IF _fill_price <= 0 OR _fill_price < _order.limit_price THEN
    UPDATE public.sip_sell_orders
      SET last_attempt_at = now(),
          last_error = 'fill_price below limit'
      WHERE id = _order_id;
    RETURN jsonb_build_object('result','failed','reason','Fill price below limit');
  END IF;

  SELECT * INTO _holding FROM public.sip_holdings
    WHERE id = _order.holding_id AND user_id = _order.user_id
    FOR UPDATE;

  IF NOT FOUND OR _holding.total_qty <= 0 THEN
    UPDATE public.sip_sell_orders
      SET status='failed', last_error='Holding gone', last_attempt_at=now()
      WHERE id = _order_id;
    RETURN jsonb_build_object('result','failed','reason','Holding missing');
  END IF;

  _sell_qty := LEAST(_order.quantity, _holding.total_qty);
  _proceeds := round((_sell_qty * _fill_price)::numeric, 2);
  _cost_basis := round((_holding.avg_price * _sell_qty)::numeric, 2);
  _remaining_qty := _holding.total_qty - _sell_qty;
  _remaining_invested := GREATEST(0, _holding.total_invested - _cost_basis);
  _market := CASE WHEN _holding.asset_type = 'crypto' THEN 'crypto' ELSE 'stock' END;

  INSERT INTO public.portfolio_balance (user_id, market, balance, initial_balance, currency, locked_balance)
  VALUES (_order.user_id, _market, 1000000 + _proceeds, 1000000, 'INR', 0)
  ON CONFLICT (user_id, market)
  DO UPDATE SET balance = public.portfolio_balance.balance + _proceeds,
                updated_at = now();

  IF _remaining_qty <= 0.00000001 THEN
    DELETE FROM public.sip_holdings WHERE id = _holding.id;
  ELSE
    UPDATE public.sip_holdings
      SET total_qty = _remaining_qty,
          total_invested = _remaining_invested,
          avg_price = CASE WHEN _remaining_qty > 0 THEN _remaining_invested / _remaining_qty ELSE 0 END,
          updated_at = now()
      WHERE id = _holding.id;
  END IF;

  SELECT * INTO _plan FROM public.sip_plans
    WHERE user_id = _order.user_id AND symbol = _holding.symbol AND asset_type = _holding.asset_type
    ORDER BY created_at DESC LIMIT 1;

  IF FOUND THEN
    INSERT INTO public.sip_transactions (sip_id, user_id, symbol, price, quantity, total, action, reason)
    VALUES (_plan.id, _order.user_id, _holding.symbol, _fill_price, _sell_qty, _proceeds, 'sell', 'Queued SIP sell order filled');
  END IF;

  UPDATE public.sip_sell_orders
    SET status='filled', fill_price=_fill_price, filled_at=now(), last_attempt_at=now(), last_error=NULL
    WHERE id = _order_id;

  RETURN jsonb_build_object(
    'result','success',
    'quantity', _sell_qty,
    'fill_price', _fill_price,
    'proceeds', _proceeds
  );
END $$;

REVOKE ALL ON FUNCTION public.fill_sip_sell_order(uuid, numeric) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fill_sip_sell_order(uuid, numeric) TO service_role;
