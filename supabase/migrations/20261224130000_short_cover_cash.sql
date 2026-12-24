-- Three repairs for stock shorts. Own project only. Safe to run twice.
-- Lovable Cloud has no short positions; there the check below stops this file.
--
-- 1. Closing a short takes the right amount of cash.
-- Before: a buy that closed a short was charged the full price of the shares and also got the
-- margin back as cash. Opening the short had only reserved the margin and never credited the
-- sale, so every round trip cost the user the price of the shares minus the margin.
--
-- Now: closing a short changes the cash by its profit or loss and the charges, and frees the
-- margin. Only shares that open a new holding are paid for. A short can always be closed.
--
-- 2. Only an intraday sale can open a short, as the app says. A delivery sale of more shares than
-- the user holds (a repeated tap, an old screen) opened one too; it is refused now.
--
-- 3. A limit order to sell counted shorted shares as if the user owned them. Only owned shares count.
--
-- No balance is changed here.

DO $guard$
DECLARE
  _source text;
BEGIN
  SELECT prosrc INTO _source FROM pg_proc
    WHERE oid = to_regprocedure('public.pt_market_buy(uuid,text,text,numeric,numeric,numeric,jsonb,text,uuid,uuid,numeric)');
  IF _source IS NULL OR (md5(_source) <> 'cc8267eea07d0f818be80c4e7cbe51f0' AND position('_long_cost' IN _source) = 0) THEN
    RAISE EXCEPTION 'pt_market_buy is missing or differs from the version this migration replaces. Nothing was changed.';
  END IF;
  SELECT prosrc INTO _source FROM pg_proc
    WHERE oid = to_regprocedure('public.pt_market_sell_v2(uuid,text,text,uuid,numeric,numeric,numeric,jsonb,uuid,text)');
  IF _source IS NULL OR (md5(_source) <> '7e7da25e426b66c97ae32b122a4d88d1' AND position('insufficient_quantity' IN _source) = 0) THEN
    RAISE EXCEPTION 'pt_market_sell_v2 is missing or differs from the version this migration replaces. Nothing was changed.';
  END IF;
END $guard$;

CREATE OR REPLACE FUNCTION public.pt_market_buy(_user_id uuid, _market text, _symbol text, _price numeric, _quantity numeric, _charges numeric, _breakdown jsonb, _currency text, _trade_id uuid, _position_id uuid, _release_order_amount numeric DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  _bal public.portfolio_balance%ROWTYPE;
  _total numeric;
  _available numeric; _ms jsonb; _lev numeric; _borrowed numeric; _funding numeric;
  _short public.paper_positions%ROWTYPE;
  _take numeric;
  _left numeric;
  _cover_qty numeric := 0;      -- shares that close a short
  _cover_release numeric := 0;  -- margin of those shares, no longer reserved
  _cover_pnl numeric := 0;      -- their profit or loss
  _long_qty numeric;            -- shares that open a holding
  _long_cost numeric;           -- cash paid for them
  _required numeric;
  _net numeric;                 -- amount shown on the trade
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
  _ms := COALESCE(NULLIF(current_setting('app.tools_order_margin',true),'')::jsonb, public.tools_effective_margin(_user_id));
  _lev := LEAST(10, GREATEST(1, COALESCE((_ms->>CASE WHEN _market='crypto' THEN 'crypto_leverage' ELSE 'stock_leverage' END)::numeric, 1)));

  -- A buy closes open shorts of this symbol first, oldest first. Worked out before anything is
  -- written. The row of the cash is locked, so no other trade of this user runs in between.
  IF _market = 'stock' THEN
    SELECT COALESCE(sum(s.take), 0), COALESCE(sum(s.margin * s.take / s.quantity), 0), COALESCE(sum((s.entry_price - _price) * s.take), 0)
      INTO _cover_qty, _cover_release, _cover_pnl
      FROM (
        SELECT p.quantity, p.entry_price, COALESCE(p.collateral, 0) AS margin,
               LEAST(p.quantity, GREATEST(_quantity - COALESCE(sum(p.quantity) OVER (
                 ORDER BY p.created_at, p.id ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0), 0)) AS take
          FROM public.paper_positions p
         WHERE p.user_id = _user_id AND p.market = 'stock' AND p.side = 'short' AND upper(p.symbol) = upper(_symbol)
           AND p.quantity > 0
      ) s;
  END IF;
  _long_qty := _quantity - _cover_qty;
  IF _long_qty <= 0.000000001 THEN _long_qty := 0; END IF;

  -- The covered shares cost nothing now: opening the short never credited the sale. They bring
  -- their profit or loss and free their margin.
  _long_cost := _price * _long_qty / _lev;
  _borrowed := _price * _long_qty - _long_cost;
  _funding := CASE WHEN _market='stock' AND _lev>1 AND _long_qty>0 THEN COALESCE((_ms->>'pledge_charge')::numeric,0) ELSE 0 END;
  _charges := _charges + _funding;
  _net := _price * _cover_qty + _long_cost + _charges;

  -- New shares need free cash. Closing a short is always allowed, or a loss could never be ended.
  _required := _long_cost + _charges - _cover_pnl;
  _available := _bal.balance - COALESCE(_bal.locked_balance,0) + COALESCE(_release_order_amount,0) + _cover_release;
  IF _long_qty > 0 AND _required > _available + 0.000001 THEN
    RETURN jsonb_build_object('error','insufficient_balance','required',_required,'available',_available);
  END IF;

  _left := _cover_qty;
  FOR _short IN
    SELECT * FROM public.paper_positions
    WHERE _cover_qty > 0 AND user_id = _user_id AND market = 'stock' AND side = 'short' AND upper(symbol) = upper(_symbol)
      AND quantity > 0
    ORDER BY created_at ASC, id ASC
    FOR UPDATE
  LOOP
    EXIT WHEN _left <= 0.000000001;
    _take := LEAST(_short.quantity, _left);
    IF _take >= _short.quantity - 0.000000001 THEN
      DELETE FROM public.paper_positions WHERE id = _short.id;
    ELSE
      UPDATE public.paper_positions
      SET quantity = quantity - _take,
          collateral = GREATEST(COALESCE(_short.collateral,0) * (1 - _take / _short.quantity), 0)
      WHERE id = _short.id;
    END IF;
    _left := _left - _take;
  END LOOP;

  INSERT INTO public.paper_trades (id, user_id, symbol, side, price, quantity, total, charges, charges_breakdown, net_amount, mode, market, currency, pnl)
  VALUES (_trade_id, _user_id, _symbol, 'buy', _price, _quantity, _total, _charges, COALESCE(_breakdown,'{}'::jsonb) || jsonb_build_object('cover_qty',_cover_qty,'cover_pnl',_cover_pnl,'cover_margin_released',_cover_release), _net, 'regular', _market, COALESCE(NULLIF(_currency,''),'INR'), CASE WHEN _cover_qty > 0 THEN round(_cover_pnl, 2) ELSE NULL END);

  IF _long_qty > 0 THEN
    INSERT INTO public.paper_positions (id, user_id, symbol, side, entry_price, quantity, current_price, total_buy_charges, market, currency)
    VALUES (_position_id, _user_id, _symbol, 'long', _price, _long_qty, _price, _charges, _market, COALESCE(NULLIF(_currency,''),'INR'));
    UPDATE public.paper_positions
      SET margin_settings = _ms,
          borrowed_notional = _borrowed,
          collateral = _long_cost,
          unpledge_remaining = CASE WHEN _market='stock' AND _lev>1 THEN COALESCE((_ms->>'unpledge_charge')::numeric, 0) ELSE 0 END
      WHERE id = _position_id;
  END IF;

  UPDATE public.portfolio_balance
  SET balance = balance - _long_cost - _charges + _cover_pnl,
      locked_balance = GREATEST(COALESCE(locked_balance,0) - COALESCE(_release_order_amount,0) - _cover_release, 0),
      updated_at = now()
  WHERE id = _bal.id
  RETURNING * INTO _bal;

  RETURN jsonb_build_object('result','success','trade_id',_trade_id,'position_id',_position_id,
    'price',_price,'quantity',_quantity,'total',_total,'charges',_charges,'net_amount',_net,
    'cover_qty',_cover_qty,'cover_pnl',_cover_pnl,'cover_margin_released',_cover_release,
    'balance',_bal.balance,'locked_balance',_bal.locked_balance);
END $function$;

CREATE OR REPLACE FUNCTION public.pt_market_sell_v2(_user_id uuid, _market text, _symbol text, _position_id uuid, _price numeric, _quantity numeric, _charges numeric, _breakdown jsonb, _trade_id uuid, _product text DEFAULT 'delivery'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  _held numeric;
BEGIN
  IF auth.role() <> 'service_role' THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  IF _product = 'intraday' THEN
    PERFORM set_config('app.tools_order_margin', '{"stock_leverage": 5}', true);
  ELSIF _market = 'stock' AND _position_id IS NULL THEN
    -- Same lock as pt_market_sell, so the holding cannot change before the sale. A repeated
    -- trade id goes through and gets the answer "duplicate" there.
    PERFORM 1 FROM public.portfolio_balance WHERE user_id = _user_id AND market = 'stock' FOR UPDATE;
    SELECT COALESCE(sum(quantity), 0) INTO _held FROM public.paper_positions
      WHERE user_id = _user_id AND market = 'stock' AND side = 'long' AND upper(symbol) = upper(_symbol);
    IF _held + 0.000000001 < _quantity AND NOT EXISTS (SELECT 1 FROM public.paper_trades WHERE id = _trade_id) THEN
      RETURN jsonb_build_object('error','insufficient_quantity','held',_held);
    END IF;
  END IF;
  RETURN public.pt_market_sell(
    _user_id, _market, _symbol, _position_id, _price, _quantity, _charges,
    _breakdown, _trade_id
  );
END $function$;

DO $limit_sell$
DECLARE
  _sig text;
  _def text;
  _from constant text := $a$AND market = 'stock' AND upper(symbol) = upper(_symbol);$a$;
  _to constant text := $b$AND market = 'stock' AND side = 'long' AND upper(symbol) = upper(_symbol);$b$;
BEGIN
  FOREACH _sig IN ARRAY ARRAY[
    'public.place_limit_sell_order(uuid,text,text,text,numeric,numeric)',
    'public.place_limit_sell_order(uuid,text,text,text,numeric,numeric,text,boolean,timestamptz,timestamptz)'
  ] LOOP
    _def := pg_get_functiondef(to_regprocedure(_sig));
    CONTINUE WHEN position(_to IN _def) > 0; -- applied before
    IF _def IS NULL OR (length(_def) - length(replace(_def, _from, ''))) / length(_from) <> 1 THEN
      RAISE EXCEPTION '% is missing or differs from the version this migration changes. Nothing was changed.', _sig;
    END IF;
    EXECUTE replace(_def, _from, _to);
  END LOOP;
END $limit_sell$;
