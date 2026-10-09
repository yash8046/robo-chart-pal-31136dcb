-- ============================================================================
-- Server-authoritative paper-trading engine.
-- Prices are supplied only by the paper-trade backend function (service role),
-- never by the client. Available cash = balance - locked_balance, where
-- locked_balance is the sum of funds reserved by open buy orders.
-- ============================================================================

-- ---------- Crypto limit / bracket orders (previously device-only) ----------
CREATE TABLE public.crypto_limit_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  pair text NOT NULL,
  side text NOT NULL CHECK (side IN ('buy','sell')),
  order_category text NOT NULL DEFAULT 'limit' CHECK (order_category IN ('limit','bracket','stop_loss','target')),
  limit_price_usd numeric NOT NULL CHECK (limit_price_usd > 0),
  account_price_inr numeric NOT NULL CHECK (account_price_inr > 0),
  quantity numeric NOT NULL CHECK (quantity > 0),
  locked_amount numeric NOT NULL DEFAULT 0 CHECK (locked_amount >= 0),
  display_currency text NOT NULL DEFAULT 'INR' CHECK (display_currency IN ('INR','USD')),
  stop_loss_price_usd numeric,
  target_price_usd numeric,
  bracket_group_id uuid,
  parent_order_id uuid,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','filled','cancelled','expired','failed')),
  cancel_reason text,
  fill_price_usd numeric,
  filled_at timestamptz,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_crypto_limit_orders_user_status ON public.crypto_limit_orders (user_id, status);
CREATE INDEX idx_crypto_limit_orders_group ON public.crypto_limit_orders (bracket_group_id) WHERE bracket_group_id IS NOT NULL;

GRANT SELECT ON public.crypto_limit_orders TO authenticated;
GRANT ALL ON public.crypto_limit_orders TO service_role;
ALTER TABLE public.crypto_limit_orders ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users read own crypto orders" ON public.crypto_limit_orders
  FOR SELECT TO authenticated USING (auth.uid() = user_id);

-- ---------- Ad cash reward claims (rate-limited, server-side) ----------
CREATE TABLE public.cash_reward_claims (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  amount numeric NOT NULL CHECK (amount > 0),
  claimed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_cash_reward_claims_user_time ON public.cash_reward_claims (user_id, claimed_at DESC);
GRANT SELECT ON public.cash_reward_claims TO authenticated;
GRANT ALL ON public.cash_reward_claims TO service_role;
ALTER TABLE public.cash_reward_claims ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users read own cash rewards" ON public.cash_reward_claims
  FOR SELECT TO authenticated USING (auth.uid() = user_id);

-- ---------- Market buy ----------
CREATE OR REPLACE FUNCTION public.pt_market_buy(
  _user_id uuid, _market text, _symbol text, _price numeric, _quantity numeric,
  _charges numeric, _breakdown jsonb, _currency text, _trade_id uuid, _position_id uuid,
  _release_order_amount numeric DEFAULT 0
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  _bal public.portfolio_balance%ROWTYPE;
  _total numeric;
  _debit numeric;
  _available numeric;
BEGIN
  IF auth.role() <> 'service_role' THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  IF _market NOT IN ('stock','crypto') OR _symbol IS NULL OR _price IS NULL OR _price <= 0
     OR _quantity IS NULL OR _quantity <= 0 OR _charges IS NULL OR _charges < 0
     OR _trade_id IS NULL OR _position_id IS NULL THEN
    RETURN jsonb_build_object('error','invalid_order');
  END IF;

  SELECT * INTO _bal FROM public.portfolio_balance WHERE user_id = _user_id AND market = 'stock' FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','no_balance_record'); END IF;

  IF EXISTS (SELECT 1 FROM public.paper_trades WHERE id = _trade_id) THEN
    RETURN jsonb_build_object('result','duplicate','trade_id',_trade_id,'balance',_bal.balance,'locked_balance',_bal.locked_balance);
  END IF;

  _total := _price * _quantity;
  _debit := _total + _charges;
  -- _release_order_amount: funds reserved by the order being filled (crypto limit fills).
  _available := _bal.balance - COALESCE(_bal.locked_balance,0) + COALESCE(_release_order_amount,0);
  IF _debit > _available + 0.000001 THEN
    RETURN jsonb_build_object('error','insufficient_balance','required',_debit,'available',_available);
  END IF;

  INSERT INTO public.paper_trades (id, user_id, symbol, side, price, quantity, total, charges, charges_breakdown, net_amount, mode, market, currency)
  VALUES (_trade_id, _user_id, _symbol, 'buy', _price, _quantity, _total, _charges, COALESCE(_breakdown,'{}'::jsonb), _debit, 'regular', _market, COALESCE(NULLIF(_currency,''),'INR'));

  INSERT INTO public.paper_positions (id, user_id, symbol, side, entry_price, quantity, current_price, total_buy_charges, market, currency)
  VALUES (_position_id, _user_id, _symbol, 'long', _price, _quantity, _price, _charges, _market, COALESCE(NULLIF(_currency,''),'INR'));

  UPDATE public.portfolio_balance
  SET balance = balance - _debit,
      locked_balance = GREATEST(COALESCE(locked_balance,0) - COALESCE(_release_order_amount,0), 0),
      updated_at = now()
  WHERE id = _bal.id
  RETURNING * INTO _bal;

  RETURN jsonb_build_object('result','success','trade_id',_trade_id,'position_id',_position_id,
    'price',_price,'quantity',_quantity,'total',_total,'charges',_charges,'net_amount',_debit,
    'balance',_bal.balance,'locked_balance',_bal.locked_balance);
END $$;

-- ---------- Market sell (one lot by id, or FIFO across lots of a symbol) ----------
CREATE OR REPLACE FUNCTION public.pt_market_sell(
  _user_id uuid, _market text, _symbol text, _position_id uuid, _price numeric, _quantity numeric,
  _charges numeric, _breakdown jsonb, _trade_id uuid
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  _bal public.portfolio_balance%ROWTYPE;
  _pos public.paper_positions%ROWTYPE;
  _held numeric;
  _remaining numeric;
  _take numeric;
  _gross numeric := 0;
  _buy_charges numeric := 0;
  _prorata numeric;
  _currency text := NULL;
  _total numeric;
  _net numeric;
  _pnl numeric;
  _sym text;
BEGIN
  IF auth.role() <> 'service_role' THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  IF _market NOT IN ('stock','crypto') OR _price IS NULL OR _price <= 0 OR _quantity IS NULL OR _quantity <= 0
     OR _charges IS NULL OR _charges < 0 OR _trade_id IS NULL OR (_symbol IS NULL AND _position_id IS NULL) THEN
    RETURN jsonb_build_object('error','invalid_order');
  END IF;

  SELECT * INTO _bal FROM public.portfolio_balance WHERE user_id = _user_id AND market = 'stock' FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','no_balance_record'); END IF;

  IF EXISTS (SELECT 1 FROM public.paper_trades WHERE id = _trade_id) THEN
    RETURN jsonb_build_object('result','duplicate','trade_id',_trade_id,'balance',_bal.balance,'locked_balance',_bal.locked_balance);
  END IF;

  IF _position_id IS NOT NULL THEN
    SELECT COALESCE(SUM(quantity),0), MAX(symbol) INTO _held, _sym FROM public.paper_positions
      WHERE id = _position_id AND user_id = _user_id AND market = _market AND side = 'long';
  ELSE
    SELECT COALESCE(SUM(quantity),0), MAX(symbol) INTO _held, _sym FROM public.paper_positions
      WHERE user_id = _user_id AND market = _market AND side = 'long' AND upper(symbol) = upper(_symbol);
  END IF;
  IF _held + 0.000000001 < _quantity THEN
    RETURN jsonb_build_object('error','insufficient_quantity','held',_held);
  END IF;

  _remaining := _quantity;
  FOR _pos IN
    SELECT * FROM public.paper_positions
    WHERE user_id = _user_id AND market = _market AND side = 'long'
      AND ((_position_id IS NOT NULL AND id = _position_id)
        OR (_position_id IS NULL AND upper(symbol) = upper(_symbol)))
    ORDER BY created_at ASC, id ASC
    FOR UPDATE
  LOOP
    EXIT WHEN _remaining <= 0.000000001;
    _take := LEAST(_pos.quantity, _remaining);
    _prorata := CASE WHEN _pos.quantity > 0 THEN COALESCE(_pos.total_buy_charges,0) * (_take / _pos.quantity) ELSE 0 END;
    _gross := _gross + (_price - _pos.entry_price) * _take;
    _buy_charges := _buy_charges + _prorata;
    _currency := COALESCE(NULLIF(_pos.currency,''), _currency);
    IF _take >= _pos.quantity - 0.000000001 THEN
      DELETE FROM public.paper_positions WHERE id = _pos.id;
    ELSE
      UPDATE public.paper_positions
      SET quantity = quantity - _take,
          total_buy_charges = GREATEST(COALESCE(total_buy_charges,0) - _prorata, 0)
      WHERE id = _pos.id;
    END IF;
    _remaining := _remaining - _take;
  END LOOP;

  _total := _price * _quantity;
  _net := _total - _charges;
  _pnl := round(_gross - _buy_charges - _charges, 2);

  INSERT INTO public.paper_trades (id, user_id, symbol, side, price, quantity, total, pnl, charges, charges_breakdown, net_amount, mode, market, currency)
  VALUES (_trade_id, _user_id, _sym, 'sell', _price, _quantity, _total, _pnl, _charges, COALESCE(_breakdown,'{}'::jsonb), _net, 'regular', _market, COALESCE(_currency,'INR'));

  UPDATE public.portfolio_balance SET balance = balance + _net, updated_at = now()
  WHERE id = _bal.id RETURNING * INTO _bal;

  RETURN jsonb_build_object('result','success','trade_id',_trade_id,'price',_price,'quantity',_quantity,
    'total',_total,'charges',_charges,'net_amount',_net,'pnl',_pnl,'currency',COALESCE(_currency,'INR'),
    'balance',_bal.balance,'locked_balance',_bal.locked_balance);
END $$;

-- ---------- Starting balance (fixed seed, never overwrites) ----------
CREATE OR REPLACE FUNCTION public.pt_ensure_balance()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE _uid uuid := auth.uid(); _bal public.portfolio_balance%ROWTYPE;
BEGIN
  IF _uid IS NULL THEN RETURN jsonb_build_object('error','not_authenticated'); END IF;
  INSERT INTO public.portfolio_balance (user_id, market, balance, initial_balance, currency, locked_balance)
  VALUES (_uid, 'stock', 10000000, 10000000, 'INR', 0)
  ON CONFLICT (user_id, market) DO NOTHING;
  SELECT * INTO _bal FROM public.portfolio_balance WHERE user_id = _uid AND market = 'stock';
  RETURN jsonb_build_object('result','success','balance',_bal.balance,'locked_balance',_bal.locked_balance,'initial_balance',_bal.initial_balance);
END $$;

-- ---------- Rewarded-ad cash top-up (fixed amounts, max 10 per IST day) ----------
CREATE OR REPLACE FUNCTION public.pt_claim_cash_reward(_amount numeric)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE _uid uuid := auth.uid(); _today_count int; _bal public.portfolio_balance%ROWTYPE;
BEGIN
  IF _uid IS NULL THEN RETURN jsonb_build_object('error','not_authenticated'); END IF;
  IF _amount NOT IN (25000, 250000) THEN RETURN jsonb_build_object('error','invalid_amount'); END IF;
  PERFORM pg_advisory_xact_lock(hashtext('cash_reward:' || _uid::text));
  SELECT count(*) INTO _today_count FROM public.cash_reward_claims
   WHERE user_id = _uid AND claimed_at >= (date_trunc('day', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata');
  IF _today_count >= 10 THEN RETURN jsonb_build_object('error','daily_limit_reached'); END IF;
  INSERT INTO public.portfolio_balance (user_id, market, balance, initial_balance, currency, locked_balance)
  VALUES (_uid, 'stock', 10000000, 10000000, 'INR', 0) ON CONFLICT (user_id, market) DO NOTHING;
  UPDATE public.portfolio_balance
  SET balance = balance + _amount, initial_balance = initial_balance + _amount, updated_at = now()
  WHERE user_id = _uid AND market = 'stock' RETURNING * INTO _bal;
  INSERT INTO public.cash_reward_claims (user_id, amount) VALUES (_uid, _amount);
  RETURN jsonb_build_object('result','success','balance',_bal.balance,'initial_balance',_bal.initial_balance);
END $$;

-- ---------- Recompute reserved funds from open orders (replaces client repair) ----------
CREATE OR REPLACE FUNCTION public.pt_resync_locked_balance()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE _uid uuid := auth.uid(); _expected numeric; _bal public.portfolio_balance%ROWTYPE;
BEGIN
  IF _uid IS NULL THEN RETURN jsonb_build_object('error','not_authenticated'); END IF;
  SELECT * INTO _bal FROM public.portfolio_balance WHERE user_id = _uid AND market = 'stock' FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','no_balance_record'); END IF;
  SELECT COALESCE((SELECT SUM(locked_amount) FROM public.limit_orders
                    WHERE user_id = _uid AND side = 'buy' AND status IN ('pending','open','triggered')
                      AND COALESCE(order_category,'limit') <> 'bracket'),0)
       + COALESCE((SELECT SUM(locked_amount) FROM public.crypto_limit_orders
                    WHERE user_id = _uid AND status = 'pending'),0)
    INTO _expected;
  IF abs(COALESCE(_bal.locked_balance,0) - _expected) > 0.01 THEN
    UPDATE public.portfolio_balance SET locked_balance = _expected, updated_at = now() WHERE id = _bal.id RETURNING * INTO _bal;
  END IF;
  RETURN jsonb_build_object('result','success','balance',_bal.balance,'locked_balance',_bal.locked_balance);
END $$;

-- ---------- Crypto order placement (reserve funds for buys) ----------
CREATE OR REPLACE FUNCTION public.pt_crypto_place_order(
  _user_id uuid, _order_id uuid, _pair text, _side text, _category text,
  _limit_price_usd numeric, _account_price_inr numeric, _quantity numeric, _lock_amount numeric,
  _display_currency text, _stop_usd numeric, _target_usd numeric, _bracket_group_id uuid,
  _parent_order_id uuid, _expires_at timestamptz
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE _bal public.portfolio_balance%ROWTYPE; _held numeric; _committed numeric;
BEGIN
  IF auth.role() <> 'service_role' THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  IF _side NOT IN ('buy','sell') OR _limit_price_usd IS NULL OR _limit_price_usd <= 0
     OR _account_price_inr IS NULL OR _account_price_inr <= 0 OR _quantity IS NULL OR _quantity <= 0
     OR _lock_amount IS NULL OR _lock_amount < 0 OR _expires_at IS NULL THEN
    RETURN jsonb_build_object('error','invalid_order');
  END IF;
  IF _category = 'bracket' AND NOT (_stop_usd > 0 AND _target_usd > 0 AND _stop_usd < _limit_price_usd AND _limit_price_usd < _target_usd) THEN
    RETURN jsonb_build_object('error','invalid_bracket');
  END IF;

  SELECT * INTO _bal FROM public.portfolio_balance WHERE user_id = _user_id AND market = 'stock' FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','no_balance_record'); END IF;
  IF EXISTS (SELECT 1 FROM public.crypto_limit_orders WHERE id = _order_id) THEN
    RETURN jsonb_build_object('result','duplicate','order_id',_order_id);
  END IF;

  IF _side = 'buy' THEN
    IF _lock_amount > _bal.balance - COALESCE(_bal.locked_balance,0) + 0.000001 THEN
      RETURN jsonb_build_object('error','insufficient_balance','required',_lock_amount,'available',_bal.balance - COALESCE(_bal.locked_balance,0));
    END IF;
    UPDATE public.portfolio_balance SET locked_balance = COALESCE(locked_balance,0) + _lock_amount, updated_at = now()
    WHERE id = _bal.id RETURNING * INTO _bal;
  ELSE
    -- Sell orders: quantity must be covered by holdings not already committed to other pending sells
    -- (bracket SL/TP siblings share one quantity, so count each group once).
    SELECT COALESCE(SUM(quantity),0) INTO _held FROM public.paper_positions
      WHERE user_id = _user_id AND market = 'crypto' AND side = 'long' AND upper(symbol) = upper(_pair);
    SELECT COALESCE(SUM(q),0) INTO _committed FROM (
      SELECT MAX(quantity) q FROM public.crypto_limit_orders
      WHERE user_id = _user_id AND status = 'pending' AND side = 'sell' AND upper(pair) = upper(_pair)
        AND (_bracket_group_id IS NULL OR bracket_group_id IS DISTINCT FROM _bracket_group_id)
      GROUP BY COALESCE(bracket_group_id, id)) s;
    IF _parent_order_id IS NULL AND _held + 0.000000001 < _committed + _quantity THEN
      RETURN jsonb_build_object('error','insufficient_quantity','held',_held,'committed',_committed);
    END IF;
    _lock_amount := 0;
  END IF;

  INSERT INTO public.crypto_limit_orders (id, user_id, pair, side, order_category, limit_price_usd, account_price_inr,
    quantity, locked_amount, display_currency, stop_loss_price_usd, target_price_usd, bracket_group_id, parent_order_id, expires_at)
  VALUES (_order_id, _user_id, upper(_pair), _side, COALESCE(_category,'limit'), _limit_price_usd, _account_price_inr,
    _quantity, _lock_amount, COALESCE(_display_currency,'INR'), _stop_usd, _target_usd, _bracket_group_id, _parent_order_id, _expires_at);

  RETURN jsonb_build_object('result','success','order_id',_order_id,'locked_amount',_lock_amount,
    'balance',_bal.balance,'locked_balance',_bal.locked_balance);
END $$;

-- ---------- Crypto order cancel / expire (releases only what was recorded) ----------
CREATE OR REPLACE FUNCTION public.pt_crypto_cancel_order(_user_id uuid, _order_id uuid, _reason text, _status text DEFAULT 'cancelled')
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE _o public.crypto_limit_orders%ROWTYPE; _released numeric := 0;
BEGIN
  IF auth.role() <> 'service_role' AND auth.uid() IS DISTINCT FROM _user_id THEN
    RETURN jsonb_build_object('error','forbidden');
  END IF;
  IF _status NOT IN ('cancelled','expired') THEN _status := 'cancelled'; END IF;
  PERFORM 1 FROM public.portfolio_balance WHERE user_id = _user_id AND market = 'stock' FOR UPDATE;
  SELECT * INTO _o FROM public.crypto_limit_orders WHERE id = _order_id AND user_id = _user_id FOR UPDATE;
  IF NOT FOUND OR _o.status <> 'pending' THEN RETURN jsonb_build_object('result','already_final_or_not_found'); END IF;

  -- Cancel the order and any pending bracket siblings (OCO); release each one's reservation.
  WITH c AS (
    UPDATE public.crypto_limit_orders
    SET status = CASE WHEN id = _order_id THEN _status ELSE 'cancelled' END,
        cancel_reason = CASE WHEN id = _order_id THEN _reason ELSE 'bracket_sibling_cancelled' END,
        updated_at = now()
    WHERE user_id = _user_id AND status = 'pending'
      AND (id = _order_id OR (_o.bracket_group_id IS NOT NULL AND bracket_group_id = _o.bracket_group_id))
    RETURNING locked_amount)
  SELECT COALESCE(SUM(locked_amount),0) INTO _released FROM c;

  IF _released > 0 THEN
    UPDATE public.portfolio_balance SET locked_balance = GREATEST(COALESCE(locked_balance,0) - _released, 0), updated_at = now()
    WHERE user_id = _user_id AND market = 'stock';
  END IF;
  RETURN jsonb_build_object('result','success','released',_released);
END $$;

-- ---------- Crypto order fill (price supplied by the backend only) ----------
CREATE OR REPLACE FUNCTION public.pt_crypto_fill_order(
  _user_id uuid, _order_id uuid, _fill_price_usd numeric, _fill_account_price_inr numeric,
  _charges numeric, _breakdown jsonb
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE _o public.crypto_limit_orders%ROWTYPE; _res jsonb; _trade_id uuid := gen_random_uuid(); _ratio numeric;
BEGIN
  IF auth.role() <> 'service_role' THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  PERFORM 1 FROM public.portfolio_balance WHERE user_id = _user_id AND market = 'stock' FOR UPDATE;
  SELECT * INTO _o FROM public.crypto_limit_orders WHERE id = _order_id AND user_id = _user_id FOR UPDATE;
  IF NOT FOUND OR _o.status <> 'pending' THEN RETURN jsonb_build_object('result','already_final_or_not_found'); END IF;
  IF _o.expires_at <= now() THEN RETURN jsonb_build_object('error','expired'); END IF;

  -- Re-check the trigger against the server price.
  IF (_o.order_category = 'stop_loss' AND _fill_price_usd > _o.limit_price_usd)
     OR (_o.order_category <> 'stop_loss' AND _o.side = 'sell' AND _fill_price_usd < _o.limit_price_usd)
     OR (_o.side = 'buy' AND _fill_price_usd > _o.limit_price_usd) THEN
    RETURN jsonb_build_object('error','not_triggered');
  END IF;

  IF _o.side = 'buy' THEN
    _res := public.pt_market_buy(_user_id, 'crypto', _o.pair, _fill_account_price_inr, _o.quantity, _charges, _breakdown,
                                 _o.display_currency, _trade_id, gen_random_uuid(), _o.locked_amount);
  ELSE
    _res := public.pt_market_sell(_user_id, 'crypto', _o.pair, NULL, _fill_account_price_inr, _o.quantity, _charges, _breakdown, _trade_id);
  END IF;

  IF _res->>'result' IS DISTINCT FROM 'success' THEN
    -- A buy that can no longer be covered, or a sell without holdings, fails and releases its reservation.
    IF _res->>'error' IN ('insufficient_balance','insufficient_quantity') THEN
      UPDATE public.crypto_limit_orders SET status = 'failed', cancel_reason = _res->>'error', updated_at = now() WHERE id = _o.id;
      IF _o.locked_amount > 0 THEN
        UPDATE public.portfolio_balance SET locked_balance = GREATEST(COALESCE(locked_balance,0) - _o.locked_amount, 0), updated_at = now()
        WHERE user_id = _user_id AND market = 'stock';
      END IF;
    END IF;
    RETURN _res;
  END IF;

  UPDATE public.crypto_limit_orders SET status = 'filled', fill_price_usd = _fill_price_usd, filled_at = now(), updated_at = now()
  WHERE id = _o.id;

  -- OCO: a filled SL/TP leg cancels its pending sibling.
  IF _o.order_category IN ('stop_loss','target') AND _o.bracket_group_id IS NOT NULL THEN
    UPDATE public.crypto_limit_orders SET status = 'cancelled', cancel_reason = 'bracket_sibling_filled', updated_at = now()
    WHERE bracket_group_id = _o.bracket_group_id AND id <> _o.id AND status = 'pending';
  END IF;

  -- Bracket parent filled: spawn SL + TP legs at the parent's FX ratio.
  IF _o.order_category = 'bracket' AND _o.stop_loss_price_usd > 0 AND _o.target_price_usd > 0 THEN
    _ratio := _o.account_price_inr / _o.limit_price_usd;
    INSERT INTO public.crypto_limit_orders (user_id, pair, side, order_category, limit_price_usd, account_price_inr, quantity,
      display_currency, bracket_group_id, parent_order_id, expires_at)
    VALUES
      (_user_id, _o.pair, 'sell', 'stop_loss', _o.stop_loss_price_usd, _o.stop_loss_price_usd * _ratio, _o.quantity,
       _o.display_currency, _o.bracket_group_id, _o.id, now() + (_o.expires_at - _o.created_at)),
      (_user_id, _o.pair, 'sell', 'target', _o.target_price_usd, _o.target_price_usd * _ratio, _o.quantity,
       _o.display_currency, _o.bracket_group_id, _o.id, now() + (_o.expires_at - _o.created_at));
  END IF;

  RETURN _res || jsonb_build_object('order_id', _o.id, 'category', _o.order_category, 'side', _o.side, 'fill_price_usd', _fill_price_usd);
END $$;

-- ---------- Legacy device-only crypto orders: release reservations they really made ----------
-- Releases at most the reserved amount not explained by any server-known order.
CREATE OR REPLACE FUNCTION public.pt_release_legacy_crypto_lock(_user_id uuid, _claimed numeric)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE _bal public.portfolio_balance%ROWTYPE; _known numeric; _release numeric;
BEGIN
  IF auth.role() <> 'service_role' THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  SELECT * INTO _bal FROM public.portfolio_balance WHERE user_id = _user_id AND market = 'stock' FOR UPDATE;
  IF NOT FOUND OR _claimed IS NULL OR _claimed <= 0 THEN RETURN jsonb_build_object('result','success','released',0); END IF;
  SELECT COALESCE((SELECT SUM(locked_amount) FROM public.limit_orders
                    WHERE user_id = _user_id AND side = 'buy' AND status IN ('pending','open','triggered')
                      AND COALESCE(order_category,'limit') <> 'bracket'),0)
       + COALESCE((SELECT SUM(locked_amount) FROM public.crypto_limit_orders WHERE user_id = _user_id AND status = 'pending'),0)
    INTO _known;
  _release := LEAST(_claimed, GREATEST(COALESCE(_bal.locked_balance,0) - _known, 0));
  IF _release > 0 THEN
    -- Legacy crypto holds deducted the amount from balance AND added it to locked_balance.
    UPDATE public.portfolio_balance SET balance = balance + _release, locked_balance = locked_balance - _release, updated_at = now()
    WHERE id = _bal.id;
  END IF;
  RETURN jsonb_build_object('result','success','released',_release);
END $$;

-- ---------- Stock limit fills: enforce limits and cash on the server side ----------
CREATE OR REPLACE FUNCTION public.execute_limit_buy_order(_user_id uuid, _order_id uuid, _current_price numeric, _reason text DEFAULT 'limit_triggered'::text)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  _order public.limit_orders%ROWTYPE;
  _actual_cost numeric;
  _refund numeric;
  _balance public.portfolio_balance%ROWTYPE;
  _is_fallback boolean;
  _currency text;
BEGIN
  IF auth.role() <> 'service_role' AND auth.uid() IS DISTINCT FROM _user_id THEN
    RETURN jsonb_build_object('error', 'forbidden');
  END IF;
  IF _current_price IS NULL OR _current_price <= 0 THEN
    RETURN jsonb_build_object('error', 'invalid_price');
  END IF;

  SELECT * INTO _order FROM public.limit_orders
  WHERE id = _order_id AND user_id = _user_id AND side = 'buy' AND status IN ('pending', 'open', 'triggered')
  FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('result', 'already_final_or_not_found'); END IF;

  _is_fallback := _reason IN ('market_fallback', 'timeout_market_fill', 'force_fill');
  IF NOT _is_fallback AND _current_price > _order.limit_price THEN
    RETURN jsonb_build_object('error', 'price_above_limit', 'current', _current_price, 'limit', _order.limit_price);
  END IF;

  _actual_cost := _current_price * _order.quantity;
  _currency := COALESCE(_order.price_currency, 'INR');

  SELECT * INTO _balance FROM public.portfolio_balance WHERE user_id = _user_id AND market = 'stock' FOR UPDATE;
  IF NOT FOUND THEN
    UPDATE public.limit_orders SET status = 'failed', updated_at = now(), last_status_reason = 'no_balance_record' WHERE id = _order.id;
    RETURN jsonb_build_object('error', 'no_balance_record');
  END IF;

  -- Cash available to this order = free cash + the funds this order reserved.
  IF _actual_cost > (_balance.balance - COALESCE(_balance.locked_balance,0) + _order.locked_amount) + 0.000001 THEN
    UPDATE public.limit_orders SET status = 'failed', updated_at = now(), last_status_reason = 'insufficient_balance_at_execution' WHERE id = _order.id;
    UPDATE public.portfolio_balance SET locked_balance = GREATEST(locked_balance - _order.locked_amount, 0), updated_at = now() WHERE id = _balance.id;
    RETURN jsonb_build_object('error', 'insufficient_balance_at_execution');
  END IF;

  _refund := _order.locked_amount - _actual_cost;

  UPDATE public.portfolio_balance
  SET balance = balance - _actual_cost,
      locked_balance = GREATEST(locked_balance - _order.locked_amount, 0),
      updated_at = now()
  WHERE id = _balance.id;

  INSERT INTO public.paper_positions (symbol, user_id, side, entry_price, quantity, current_price, market, currency)
  VALUES (upper(_order.symbol), _user_id, 'long', _current_price, _order.quantity, _current_price, 'stock', _currency);

  INSERT INTO public.paper_trades (symbol, user_id, side, price, quantity, total, pnl, market, currency)
  VALUES (upper(_order.symbol), _user_id, 'buy', _current_price, _order.quantity, _actual_cost, 0, 'stock', _currency);

  UPDATE public.limit_orders
  SET status = 'filled', executed_price = _current_price, avg_fill_price = _current_price,
      filled_quantity = _order.quantity, remaining_quantity = 0, executed_at = now(), updated_at = now(),
      last_status_reason = _reason
  WHERE id = _order.id;

  RETURN jsonb_build_object('result', 'success', 'fill_price', _current_price, 'cost', _actual_cost, 'refund', _refund, 'reason', _reason);
END;
$function$;

CREATE OR REPLACE FUNCTION public.execute_limit_sell_order(_user_id uuid, _order_id uuid, _current_price numeric, _reason text DEFAULT 'limit_triggered'::text)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  _order public.limit_orders%ROWTYPE;
  _remaining numeric;
  _pos public.paper_positions%ROWTYPE;
  _take numeric;
  _proceeds numeric := 0;
  _total_pnl numeric := 0;
  _balance public.portfolio_balance%ROWTYPE;
  _currency text;
  _is_fallback boolean;
BEGIN
  IF auth.role() <> 'service_role' AND auth.uid() IS DISTINCT FROM _user_id THEN
    RETURN jsonb_build_object('error', 'forbidden');
  END IF;
  IF _current_price IS NULL OR _current_price <= 0 THEN
    RETURN jsonb_build_object('error', 'invalid_price');
  END IF;

  SELECT * INTO _order FROM public.limit_orders
  WHERE id = _order_id AND user_id = _user_id AND side = 'sell' AND status IN ('pending', 'open', 'triggered')
  FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('result', 'already_final_or_not_found'); END IF;

  -- A sell limit only fills at or above its limit unless the order opted into a market fallback.
  _is_fallback := _reason IN ('market_fallback', 'timeout_market_fill', 'force_fill');
  IF NOT _is_fallback AND _current_price < _order.limit_price THEN
    RETURN jsonb_build_object('error', 'price_below_limit', 'current', _current_price, 'limit', _order.limit_price);
  END IF;

  UPDATE public.limit_orders SET status = 'executing', updated_at = now(), last_status_reason = _reason WHERE id = _order.id;

  _remaining := _order.quantity;
  _currency := COALESCE(_order.price_currency, 'INR');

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
    IF _pos.currency IS NOT NULL AND _pos.currency <> '' THEN _currency := _pos.currency; END IF;
    IF _take >= _pos.quantity THEN
      DELETE FROM public.paper_positions WHERE id = _pos.id;
    ELSE
      UPDATE public.paper_positions SET quantity = quantity - _take WHERE id = _pos.id;
    END IF;
    _remaining := _remaining - _take;
  END LOOP;

  IF _remaining > 0 THEN
    UPDATE public.limit_orders SET status = 'failed', updated_at = now(), last_status_reason = 'insufficient_quantity_at_execution' WHERE id = _order.id;
    RETURN jsonb_build_object('error', 'insufficient_quantity_at_execution');
  END IF;

  SELECT * INTO _balance FROM public.portfolio_balance WHERE user_id = _user_id AND market = 'stock' FOR UPDATE;
  IF NOT FOUND THEN
    INSERT INTO public.portfolio_balance (user_id, market, balance, initial_balance, currency, locked_balance)
    VALUES (_user_id, 'stock', 1000000 + _proceeds, 1000000, 'INR', 0) RETURNING * INTO _balance;
  ELSE
    UPDATE public.portfolio_balance SET balance = balance + _proceeds, updated_at = now() WHERE id = _balance.id;
  END IF;

  INSERT INTO public.paper_trades (symbol, user_id, side, price, quantity, total, pnl, market, currency)
  VALUES (upper(_order.symbol), _user_id, 'sell', _current_price, _order.quantity, _proceeds, _total_pnl, 'stock', _currency);

  UPDATE public.limit_orders
  SET status = 'filled', executed_price = _current_price, avg_fill_price = _current_price,
      filled_quantity = _order.quantity, remaining_quantity = 0, executed_at = now(), updated_at = now(),
      last_status_reason = _reason
  WHERE id = _order.id;

  RETURN jsonb_build_object('result', 'success', 'proceeds', _proceeds, 'pnl', _total_pnl, 'reason', _reason);
END;
$function$;

-- ---------- Bracket entry: available-cash check, no double reservation ----------
CREATE OR REPLACE FUNCTION public.place_bracket_order(_user_id uuid, _symbol text, _yahoo_symbol text, _stock_name text, _entry_price numeric, _quantity numeric, _stop_loss_price numeric, _target_price numeric, _side text DEFAULT 'buy'::text)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  _bal public.portfolio_balance%ROWTYPE;
  _total numeric;
  _parent_id uuid := gen_random_uuid();
  _group_id uuid := gen_random_uuid();
  _sl_id uuid := gen_random_uuid();
  _tp_id uuid := gen_random_uuid();
BEGIN
  IF auth.role() <> 'service_role' AND auth.uid() IS DISTINCT FROM _user_id THEN
    RETURN jsonb_build_object('error', 'forbidden');
  END IF;
  IF _entry_price IS NULL OR _entry_price <= 0 OR _quantity IS NULL OR _quantity <= 0 THEN
    RETURN jsonb_build_object('error', 'invalid_order');
  END IF;
  IF _stop_loss_price IS NULL OR _stop_loss_price >= _entry_price THEN
    RETURN jsonb_build_object('error', 'stop_loss_must_be_below_entry_price');
  END IF;
  IF _target_price IS NULL OR _target_price <= _entry_price THEN
    RETURN jsonb_build_object('error', 'target_profit_must_be_above_entry_price');
  END IF;

  SELECT * INTO _bal FROM public.portfolio_balance WHERE user_id = _user_id AND market = 'stock' FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error', 'no_balance_record'); END IF;

  _total := _entry_price * _quantity;
  IF _total > _bal.balance - COALESCE(_bal.locked_balance,0) + 0.000001 THEN
    RETURN jsonb_build_object('error', 'insufficient_balance');
  END IF;

  -- The entry fills immediately, so cash is spent (not reserved).
  UPDATE public.portfolio_balance SET balance = balance - _total, updated_at = now() WHERE id = _bal.id;

  INSERT INTO public.limit_orders (
    id, user_id, symbol, yahoo_symbol, stock_name, side, order_type, order_category, limit_price, quantity,
    locked_amount, status, bracket_group_id, stop_loss_price, target_price, executed_price, executed_at, last_status_reason
  ) VALUES (
    _parent_id, _user_id, _symbol, _yahoo_symbol, _stock_name, 'buy', 'market', 'bracket', _entry_price, _quantity,
    0, 'filled', _group_id, _stop_loss_price, _target_price, _entry_price, now(), 'market_entry'
  );
  INSERT INTO public.limit_orders (id, user_id, symbol, yahoo_symbol, stock_name, side, order_type, order_category,
    limit_price, quantity, locked_amount, status, parent_order_id, bracket_group_id)
  VALUES (_sl_id, _user_id, _symbol, _yahoo_symbol, _stock_name, 'sell', 'stop_loss', 'stop_loss',
    _stop_loss_price, _quantity, 0, 'open', _parent_id, _group_id);
  INSERT INTO public.limit_orders (id, user_id, symbol, yahoo_symbol, stock_name, side, order_type, order_category,
    limit_price, quantity, locked_amount, status, parent_order_id, bracket_group_id)
  VALUES (_tp_id, _user_id, _symbol, _yahoo_symbol, _stock_name, 'sell', 'target', 'target',
    _target_price, _quantity, 0, 'open', _parent_id, _group_id);

  INSERT INTO public.paper_positions (user_id, symbol, side, entry_price, quantity, current_price, market, currency)
  VALUES (_user_id, _symbol, 'long', _entry_price, _quantity, _entry_price, 'stock', 'INR');
  INSERT INTO public.paper_trades (user_id, symbol, side, price, quantity, total, market, currency)
  VALUES (_user_id, _symbol, 'buy', _entry_price, _quantity, _total, 'stock', 'INR');

  RETURN jsonb_build_object('result', 'success', 'parent_order_id', _parent_id, 'bracket_group_id', _group_id,
    'sl_order_id', _sl_id, 'tp_order_id', _tp_id);
END;
$function$;

-- ---------- Grants for new functions ----------
REVOKE EXECUTE ON FUNCTION public.pt_market_buy(uuid,text,text,numeric,numeric,numeric,jsonb,text,uuid,uuid,numeric) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.pt_market_sell(uuid,text,text,uuid,numeric,numeric,numeric,jsonb,uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.pt_crypto_place_order(uuid,uuid,text,text,text,numeric,numeric,numeric,numeric,text,numeric,numeric,uuid,uuid,timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.pt_crypto_fill_order(uuid,uuid,numeric,numeric,numeric,jsonb) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.pt_release_legacy_crypto_lock(uuid,numeric) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.pt_crypto_cancel_order(uuid,uuid,text,text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.pt_ensure_balance() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.pt_claim_cash_reward(numeric) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.pt_resync_locked_balance() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pt_market_buy(uuid,text,text,numeric,numeric,numeric,jsonb,text,uuid,uuid,numeric) TO service_role;
GRANT EXECUTE ON FUNCTION public.pt_market_sell(uuid,text,text,uuid,numeric,numeric,numeric,jsonb,uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.pt_crypto_place_order(uuid,uuid,text,text,text,numeric,numeric,numeric,numeric,text,numeric,numeric,uuid,uuid,timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION public.pt_crypto_fill_order(uuid,uuid,numeric,numeric,numeric,jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.pt_release_legacy_crypto_lock(uuid,numeric) TO service_role;
GRANT EXECUTE ON FUNCTION public.pt_crypto_cancel_order(uuid,uuid,text,text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.pt_ensure_balance() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.pt_claim_cash_reward(numeric) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.pt_resync_locked_balance() TO authenticated, service_role;
