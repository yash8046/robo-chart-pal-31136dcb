-- Test fixture: tables and functions as they are live on the own Supabase project
-- (oeizvgtxbhpjleqisiee), read on 24 December 2026, before 20261224121000_fno_shared_cash.
-- Structure only, no data. Used by fnoSharedCash.test.ts on a throwaway Postgres.
-- Do not run it anywhere else. Policies, unrelated triggers and columns are left out.

DO $roles$ BEGIN
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
EXCEPTION WHEN duplicate_object THEN NULL; END $roles$;
CREATE SCHEMA auth;
CREATE TABLE auth.users (id uuid PRIMARY KEY);
CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('test.role', true), '') $$;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('test.uid', true), '')::uuid $$;

-- Stand-ins for functions that have nothing to do with cash.
CREATE TABLE public.gtt_orders (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL);
CREATE TABLE public.user_migrations (user_id uuid, migration_key text, payload_stats jsonb, PRIMARY KEY (user_id, migration_key));
CREATE TABLE public.user_watchlist (user_id uuid, symbol text, added_at timestamptz, PRIMARY KEY (user_id, symbol));
CREATE FUNCTION public.tools_margin_enabled() RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.current_plan_id(uuid) RETURNS text LANGUAGE sql AS $$ SELECT 'free' $$;
CREATE FUNCTION public.is_admin(uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
CREATE FUNCTION public.assert_permission(text) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION public.write_admin_audit(text, text, text, jsonb) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION public.fno_sync_order_schedule() RETURNS void LANGUAGE sql AS $$ SELECT $$;

CREATE TABLE public.portfolio_balance (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  market text NOT NULL,
  balance numeric DEFAULT 1000000 NOT NULL,
  initial_balance numeric DEFAULT 1000000 NOT NULL,
  currency text DEFAULT 'INR'::text NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  user_id uuid NOT NULL,
  locked_balance numeric DEFAULT 0 NOT NULL,
  CONSTRAINT portfolio_balance_market_check CHECK ((market = ANY (ARRAY['stock'::text, 'crypto'::text]))),
  CONSTRAINT portfolio_balance_pkey PRIMARY KEY (id),
  CONSTRAINT portfolio_balance_user_market_unique UNIQUE (user_id, market),
  CONSTRAINT portfolio_balance_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE
);

CREATE TABLE public.fno_paper_accounts (
  user_id uuid NOT NULL,
  initial_cash numeric NOT NULL,
  state jsonb NOT NULL,
  version integer DEFAULT 0 NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT fno_paper_accounts_initial_cash_check CHECK ((initial_cash > (0)::numeric)),
  CONSTRAINT fno_paper_accounts_pkey PRIMARY KEY (user_id)
);

CREATE TABLE public.fno_orders (
  id uuid NOT NULL,
  user_id uuid NOT NULL,
  instrument text NOT NULL,
  expiry date NOT NULL,
  kind text NOT NULL,
  option_type text,
  strike numeric,
  side text NOT NULL,
  lots integer NOT NULL,
  lot_size integer NOT NULL,
  order_category text NOT NULL,
  limit_price numeric,
  stop_loss_price numeric,
  target_price numeric,
  time_in_force text DEFAULT 'DAY'::text NOT NULL,
  status text DEFAULT 'pending'::text NOT NULL,
  locked_amount numeric DEFAULT 0 NOT NULL,
  trading_day date NOT NULL,
  executed_price numeric,
  executed_at timestamp with time zone,
  cancelled_at timestamp with time zone,
  cancel_reason text,
  parent_order_id uuid,
  bracket_group_id uuid,
  position_id uuid,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  metadata jsonb DEFAULT '{}'::jsonb NOT NULL,
  is_amo boolean DEFAULT false NOT NULL,
  amo_status text,
  amo_group_id uuid,
  parked_session date,
  release_at timestamp with time zone,
  filled_qty integer DEFAULT 0 NOT NULL,
  remaining_qty integer,
  avg_fill_price numeric,
  CONSTRAINT fno_orders_amo_status_check CHECK ((amo_status = ANY (ARRAY['parked'::text, 'released'::text, 'rejected'::text, 'expired'::text, 'cancelled'::text]))),
  CONSTRAINT fno_orders_kind_check CHECK ((kind = ANY (ARRAY['option'::text, 'future'::text]))),
  CONSTRAINT fno_orders_locked_amount_check CHECK ((locked_amount >= (0)::numeric)),
  CONSTRAINT fno_orders_lot_size_check CHECK ((lot_size > 0)),
  CONSTRAINT fno_orders_lots_check CHECK (((lots >= 1) AND (lots <= 50))),
  CONSTRAINT fno_orders_option_type_check CHECK ((option_type = ANY (ARRAY['CE'::text, 'PE'::text]))),
  CONSTRAINT fno_orders_order_category_check CHECK ((order_category = ANY (ARRAY['limit'::text, 'bracket_entry'::text, 'stop_loss'::text, 'target'::text]))),
  CONSTRAINT fno_orders_side_check CHECK ((side = ANY (ARRAY['buy'::text, 'sell'::text]))),
  CONSTRAINT fno_orders_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'open'::text, 'filled'::text, 'partially_filled'::text, 'cancelled'::text, 'rejected'::text]))),
  CONSTRAINT fno_orders_time_in_force_check CHECK ((time_in_force = ANY (ARRAY['DAY'::text, 'IOC'::text]))),
  CONSTRAINT fno_orders_pkey PRIMARY KEY (id)
);

CREATE TABLE public.paper_fno_trades (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  user_id uuid NOT NULL,
  position_id uuid NOT NULL,
  instrument text NOT NULL,
  expiry date NOT NULL,
  strategy_name text,
  legs jsonb NOT NULL,
  exit_prices jsonb NOT NULL,
  settle_spot numeric,
  charges numeric DEFAULT 0 NOT NULL,
  realized numeric NOT NULL,
  reason text NOT NULL,
  opened_at timestamp with time zone,
  closed_at timestamp with time zone NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT paper_fno_trades_reason_check CHECK ((reason = ANY (ARRAY['square_off'::text, 'expiry_settlement'::text, 'stop_loss'::text, 'target'::text]))),
  CONSTRAINT paper_fno_trades_pkey PRIMARY KEY (id),
  CONSTRAINT paper_fno_trades_position_id_key UNIQUE (position_id)
);

CREATE TABLE public.executions (
  execution_id uuid NOT NULL,
  order_id uuid NOT NULL,
  user_id uuid NOT NULL,
  qty integer NOT NULL,
  price numeric NOT NULL,
  snapshot_json jsonb,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT executions_price_check CHECK ((price > (0)::numeric)),
  CONSTRAINT executions_qty_check CHECK ((qty > 0)),
  CONSTRAINT executions_pkey PRIMARY KEY (execution_id)
);

CREATE TABLE public.processed_executions (
  execution_id uuid NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT processed_executions_pkey PRIMARY KEY (execution_id)
);

CREATE TABLE public.fno_order_events (
  event_key text NOT NULL,
  user_id uuid NOT NULL,
  event jsonb NOT NULL,
  status text DEFAULT 'pending'::text NOT NULL,
  attempts integer DEFAULT 0 NOT NULL,
  claim_token uuid,
  claimed_at timestamp with time zone,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  completed_at timestamp with time zone,
  last_error text,
  CONSTRAINT fno_order_events_pkey PRIMARY KEY (event_key)
);

CREATE TABLE public.paper_positions (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  symbol text NOT NULL,
  side text DEFAULT 'long'::text NOT NULL,
  entry_price numeric NOT NULL,
  quantity numeric NOT NULL,
  current_price numeric DEFAULT 0 NOT NULL,
  market text DEFAULT 'stock'::text NOT NULL,
  currency text DEFAULT 'INR'::text NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  user_id uuid NOT NULL,
  total_buy_charges numeric DEFAULT 0 NOT NULL,
  margin_settings jsonb DEFAULT '{}'::jsonb NOT NULL,
  borrowed_notional numeric DEFAULT 0 NOT NULL,
  collateral numeric DEFAULT 0 NOT NULL,
  unpledge_remaining numeric DEFAULT 0 NOT NULL,
  CONSTRAINT paper_positions_market_check CHECK ((market = ANY (ARRAY['stock'::text, 'crypto'::text]))),
  CONSTRAINT paper_positions_pkey PRIMARY KEY (id),
  CONSTRAINT paper_positions_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE
);

CREATE TABLE public.paper_trades (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  symbol text NOT NULL,
  side text NOT NULL,
  price numeric NOT NULL,
  quantity numeric NOT NULL,
  total numeric NOT NULL,
  pnl numeric,
  market text DEFAULT 'stock'::text NOT NULL,
  currency text DEFAULT 'INR'::text NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  user_id uuid NOT NULL,
  charges numeric DEFAULT 0 NOT NULL,
  charges_breakdown jsonb DEFAULT '{}'::jsonb NOT NULL,
  net_amount numeric,
  realized_pnl numeric,
  mode text DEFAULT 'regular'::text NOT NULL,
  CONSTRAINT paper_trades_market_check CHECK ((market = ANY (ARRAY['stock'::text, 'crypto'::text]))),
  CONSTRAINT paper_trades_side_check CHECK ((side = ANY (ARRAY['buy'::text, 'sell'::text]))),
  CONSTRAINT paper_trades_pkey PRIMARY KEY (id),
  CONSTRAINT paper_trades_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE
);

CREATE TABLE public.limit_orders (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  user_id uuid NOT NULL,
  symbol text NOT NULL,
  yahoo_symbol text,
  stock_name text NOT NULL,
  side text DEFAULT 'buy'::text NOT NULL,
  order_type text DEFAULT 'limit'::text NOT NULL,
  limit_price numeric NOT NULL,
  quantity numeric NOT NULL,
  locked_amount numeric NOT NULL,
  executed_price numeric,
  status text DEFAULT 'pending'::text NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  executed_at timestamp with time zone,
  cancelled_at timestamp with time zone,
  metadata jsonb DEFAULT '{}'::jsonb NOT NULL,
  time_in_force text DEFAULT 'DAY'::text NOT NULL,
  allow_market_fallback boolean DEFAULT false NOT NULL,
  expires_at timestamp with time zone,
  timeout_at timestamp with time zone,
  filled_quantity numeric DEFAULT 0 NOT NULL,
  remaining_quantity numeric,
  avg_fill_price numeric,
  last_status_reason text,
  stop_loss_price numeric,
  target_price numeric,
  order_category text DEFAULT 'limit'::text NOT NULL,
  parent_order_id uuid,
  bracket_group_id uuid,
  price_currency text DEFAULT 'INR'::text NOT NULL,
  fx_rate_at_placement numeric,
  order_kind text DEFAULT 'limit'::text NOT NULL,
  sip_holding_id uuid,
  cost_basis_inr numeric,
  margin_settings jsonb DEFAULT '{}'::jsonb NOT NULL,
  CONSTRAINT limit_orders_price_currency_check CHECK ((price_currency = ANY (ARRAY['INR'::text, 'USD'::text]))),
  CONSTRAINT limit_orders_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'open'::text, 'triggered'::text, 'executing'::text, 'filled'::text, 'partially_filled'::text, 'cancelled'::text, 'rejected'::text, 'failed'::text]))),
  CONSTRAINT limit_orders_tif_check CHECK ((time_in_force = ANY (ARRAY['DAY'::text, 'IOC'::text, 'GTC'::text]))),
  CONSTRAINT limit_orders_pkey PRIMARY KEY (id)
);

CREATE TABLE public.crypto_limit_orders (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  user_id uuid NOT NULL,
  pair text NOT NULL,
  side text NOT NULL,
  order_category text DEFAULT 'limit'::text NOT NULL,
  limit_price_usd numeric NOT NULL,
  account_price_inr numeric NOT NULL,
  quantity numeric NOT NULL,
  locked_amount numeric DEFAULT 0 NOT NULL,
  display_currency text DEFAULT 'INR'::text NOT NULL,
  stop_loss_price_usd numeric,
  target_price_usd numeric,
  bracket_group_id uuid,
  parent_order_id uuid,
  status text DEFAULT 'pending'::text NOT NULL,
  cancel_reason text,
  fill_price_usd numeric,
  filled_at timestamp with time zone,
  expires_at timestamp with time zone NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  margin_settings jsonb DEFAULT '{}'::jsonb NOT NULL,
  CONSTRAINT crypto_limit_orders_account_price_inr_check CHECK ((account_price_inr > (0)::numeric)),
  CONSTRAINT crypto_limit_orders_display_currency_check CHECK ((display_currency = ANY (ARRAY['INR'::text, 'USD'::text]))),
  CONSTRAINT crypto_limit_orders_limit_price_usd_check CHECK ((limit_price_usd > (0)::numeric)),
  CONSTRAINT crypto_limit_orders_locked_amount_check CHECK ((locked_amount >= (0)::numeric)),
  CONSTRAINT crypto_limit_orders_order_category_check CHECK ((order_category = ANY (ARRAY['limit'::text, 'bracket'::text, 'stop_loss'::text, 'target'::text]))),
  CONSTRAINT crypto_limit_orders_quantity_check CHECK ((quantity > (0)::numeric)),
  CONSTRAINT crypto_limit_orders_side_check CHECK ((side = ANY (ARRAY['buy'::text, 'sell'::text]))),
  CONSTRAINT crypto_limit_orders_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'filled'::text, 'cancelled'::text, 'expired'::text, 'failed'::text]))),
  CONSTRAINT crypto_limit_orders_pkey PRIMARY KEY (id)
);

CREATE TABLE public.tool_closed_trades (
  user_id uuid NOT NULL,
  journal_key text NOT NULL,
  market text NOT NULL,
  source_trade_id uuid NOT NULL,
  symbol text NOT NULL,
  entry_price numeric,
  exit_price numeric,
  quantity numeric,
  realized_pnl numeric NOT NULL,
  currency text DEFAULT 'INR'::text NOT NULL,
  opened_at timestamp with time zone,
  closed_at timestamp with time zone NOT NULL,
  initial_risk numeric,
  details jsonb DEFAULT '{}'::jsonb NOT NULL,
  CONSTRAINT tool_closed_trades_market_check CHECK ((market = ANY (ARRAY['stocks'::text, 'crypto'::text, 'fno'::text]))),
  CONSTRAINT tool_closed_trades_pkey PRIMARY KEY (user_id, journal_key)
);

CREATE TABLE public.custom_margin_settings (
  user_id uuid NOT NULL,
  stock_leverage numeric DEFAULT 1 NOT NULL,
  stock_interest_pct numeric DEFAULT 0 NOT NULL,
  pledge_charge numeric DEFAULT 0 NOT NULL,
  unpledge_charge numeric DEFAULT 0 NOT NULL,
  fno_margin_pct numeric,
  crypto_leverage numeric DEFAULT 1 NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE OR REPLACE FUNCTION public.admin_add_bonus_cash(_user_id uuid, _market text, _amount numeric, _note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_new_balance numeric;
BEGIN
  IF NOT public.is_admin(auth.uid()) THEN RAISE EXCEPTION 'forbidden'; END IF;
  IF _market NOT IN ('stock','crypto') THEN RAISE EXCEPTION 'invalid_market'; END IF;
  IF _amount IS NULL OR _amount = 0 THEN RAISE EXCEPTION 'invalid_amount'; END IF;

  INSERT INTO public.portfolio_balance (user_id, market, balance, initial_balance, currency)
  VALUES (_user_id, _market, GREATEST(0, 10000000 + _amount), 10000000, 'INR')
  ON CONFLICT (user_id, market) DO UPDATE SET
    balance = GREATEST(0, public.portfolio_balance.balance + _amount),
    updated_at = now()
  RETURNING balance INTO v_new_balance;

  PERFORM public.write_admin_audit('add_bonus_cash', 'user', _user_id::text,
    jsonb_build_object('market', _market, 'amount', _amount, 'note', _note, 'new_balance', v_new_balance));

  RETURN jsonb_build_object('ok', true, 'market', _market, 'amount', _amount, 'new_balance', v_new_balance);
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_reset_portfolio(_user_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  trades_count int; positions_count int; orders_count int;
BEGIN
  PERFORM public.assert_permission('portfolio.reset');

  SELECT count(*) INTO trades_count FROM public.paper_trades WHERE user_id = _user_id;
  SELECT count(*) INTO positions_count FROM public.paper_positions WHERE user_id = _user_id;
  SELECT (SELECT count(*) FROM public.limit_orders WHERE user_id = _user_id)
       + (SELECT count(*) FROM public.crypto_limit_orders WHERE user_id = _user_id) INTO orders_count;
  DELETE FROM public.crypto_limit_orders WHERE user_id = _user_id;
  DELETE FROM public.gtt_orders WHERE user_id = _user_id;

  DELETE FROM public.paper_trades WHERE user_id = _user_id;
  DELETE FROM public.paper_positions WHERE user_id = _user_id;
  DELETE FROM public.limit_orders WHERE user_id = _user_id;

  UPDATE public.portfolio_balance SET balance = initial_balance, locked_balance = 0, updated_at = now()
   WHERE user_id = _user_id;

  PERFORM public.write_admin_audit('reset_portfolio', 'user', _user_id::text,
    jsonb_build_object('trades_deleted', trades_count, 'positions_deleted', positions_count, 'orders_deleted', orders_count));
  RETURN jsonb_build_object('ok', true, 'trades_deleted', trades_count, 'positions_deleted', positions_count, 'orders_deleted', orders_count);
END;
$function$;

CREATE OR REPLACE FUNCTION public.cancel_limit_order(_user_id uuid, _order_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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

  IF _order.status NOT IN ('pending', 'open', 'partially_filled') THEN
    RETURN jsonb_build_object('result', 'already_final', 'status', _order.status);
  END IF;

  -- Unlock funds for buy orders
  IF _order.side = 'buy' AND _order.locked_amount > 0 THEN
    UPDATE public.portfolio_balance
    SET locked_balance = GREATEST(locked_balance - _order.locked_amount, 0),
        updated_at = now()
    WHERE user_id = _user_id AND market = 'stock';
  END IF;

  UPDATE public.limit_orders
  SET status = 'cancelled',
      cancelled_at = now(),
      updated_at = now(),
      remaining_quantity = 0,
      last_status_reason = 'user_cancelled'
  WHERE id = _order.id;

  RETURN jsonb_build_object('result', 'success', 'unlocked', _order.locked_amount);
END;
$function$;

CREATE OR REPLACE FUNCTION public.capture_fno_journal_trade()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE lot numeric;
BEGIN
 SELECT (p->>'lotSize')::numeric INTO lot FROM public.fno_paper_accounts a CROSS JOIN LATERAL jsonb_array_elements(a.state->'history') p WHERE a.user_id=NEW.user_id AND p->>'id'=NEW.position_id::text LIMIT 1;
 INSERT INTO public.tool_closed_trades(user_id,journal_key,market,source_trade_id,symbol,entry_price,exit_price,quantity,realized_pnl,currency,opened_at,closed_at,details)
 VALUES(NEW.user_id,'fno:'||NEW.id,'fno',NEW.id,NEW.instrument,CASE WHEN jsonb_array_length(NEW.legs)=1 THEN (NEW.legs->0->>'entryPrice')::numeric END,CASE WHEN jsonb_array_length(NEW.legs)=1 THEN (NEW.exit_prices->>0)::numeric END,CASE WHEN lot IS NOT NULL THEN (SELECT sum((v->>'lots')::numeric*lot) FROM jsonb_array_elements(NEW.legs) v) END,NEW.realized,'INR',NEW.opened_at,NEW.closed_at,jsonb_build_object('legs',NEW.legs,'exit_prices',NEW.exit_prices,'lot_size',lot,'charges',NEW.charges,'expiry',NEW.expiry,'strategy',NEW.strategy_name)) ON CONFLICT DO NOTHING;
 RETURN NEW;
END $function$;

CREATE OR REPLACE FUNCTION public.execute_limit_buy_order(_user_id uuid, _order_id uuid, _current_price numeric, _reason text DEFAULT 'limit_triggered'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE o public.limit_orders%ROWTYPE; r jsonb;
BEGIN
 IF auth.role()<>'service_role' THEN RAISE EXCEPTION 'forbidden'; END IF;
 SELECT * INTO o FROM public.limit_orders WHERE id=_order_id AND user_id=_user_id AND side='buy' AND status IN ('pending','open','triggered') FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('result','already_final_or_not_found'); END IF;
 IF _current_price IS NULL OR _current_price<=0 THEN RETURN jsonb_build_object('error','invalid_price'); END IF;
 IF _reason NOT IN ('market_fallback','timeout_market_fill','force_fill') AND _current_price>o.limit_price THEN RETURN jsonb_build_object('error','price_above_limit'); END IF;
 PERFORM set_config('app.tools_order_margin',o.margin_settings::text,true);
 r:=public.pt_market_buy(_user_id,'stock',upper(o.symbol),_current_price,o.quantity,0,'{}',COALESCE(o.price_currency,'INR'),gen_random_uuid(),gen_random_uuid(),o.locked_amount);
 IF r->>'result'<>'success' THEN RETURN r; END IF;
 UPDATE public.limit_orders SET status='filled',executed_price=_current_price,avg_fill_price=_current_price,filled_quantity=o.quantity,remaining_quantity=0,executed_at=now(),updated_at=now(),last_status_reason=_reason WHERE id=o.id;
 RETURN r||jsonb_build_object('fill_price',_current_price,'cost',r->'net_amount','reason',_reason);
END $function$;

CREATE OR REPLACE FUNCTION public.fno_commit_account(_user_id uuid, _expected_version integer, _state jsonb, _orders jsonb DEFAULT '[]'::jsonb, _trades jsonb DEFAULT '[]'::jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE _v integer;
BEGIN
  UPDATE public.fno_paper_accounts SET state = _state, version = version + 1, updated_at = now()
   WHERE user_id = _user_id AND version = _expected_version RETURNING version INTO _v;
  IF NOT FOUND THEN RETURN NULL; END IF;

  INSERT INTO public.fno_orders AS o (id, user_id, instrument, expiry, kind, option_type, strike, side, lots, lot_size, order_category, limit_price, stop_loss_price, target_price, time_in_force, status, locked_amount, trading_day, executed_price, executed_at, cancelled_at, cancel_reason, parent_order_id, bracket_group_id, position_id, created_at, updated_at, metadata, is_amo, amo_status, amo_group_id, parked_session, release_at)
  SELECT r.id, _user_id, r.instrument, r.expiry, r.kind, r.option_type, r.strike, r.side, r.lots, r.lot_size, r.order_category, r.limit_price, r.stop_loss_price, r.target_price, r.time_in_force, r.status, COALESCE(r.locked_amount, 0), r.trading_day, r.executed_price, r.executed_at, r.cancelled_at, r.cancel_reason, r.parent_order_id, r.bracket_group_id, r.position_id, COALESCE(r.created_at, now()), now(), COALESCE(r.metadata, '{}'::jsonb), COALESCE(r.is_amo, false), r.amo_status, r.amo_group_id, r.parked_session, r.release_at
    FROM jsonb_populate_recordset(NULL::public.fno_orders, _orders) r
  ON CONFLICT (id) DO UPDATE SET
    status = EXCLUDED.status, locked_amount = EXCLUDED.locked_amount, limit_price = EXCLUDED.limit_price,
    stop_loss_price = EXCLUDED.stop_loss_price, target_price = EXCLUDED.target_price,
    executed_price = EXCLUDED.executed_price, executed_at = EXCLUDED.executed_at,
    cancelled_at = EXCLUDED.cancelled_at, cancel_reason = EXCLUDED.cancel_reason,
    position_id = EXCLUDED.position_id, metadata = EXCLUDED.metadata, updated_at = now(),
    is_amo = EXCLUDED.is_amo,
    amo_status = CASE WHEN EXCLUDED.status = 'cancelled' AND o.amo_status = 'parked' THEN 'cancelled' ELSE COALESCE(EXCLUDED.amo_status, o.amo_status) END,
    amo_group_id = COALESCE(EXCLUDED.amo_group_id, o.amo_group_id),
    parked_session = COALESCE(EXCLUDED.parked_session, o.parked_session),
    release_at = COALESCE(EXCLUDED.release_at, o.release_at)
  WHERE o.user_id = _user_id;

  INSERT INTO public.paper_fno_trades (user_id, position_id, instrument, expiry, strategy_name, legs, exit_prices, settle_spot, charges, realized, reason, opened_at, closed_at)
  SELECT _user_id, (t->>'position_id')::uuid, t->>'instrument', (t->>'expiry')::date, t->>'strategy_name', t->'legs', t->'exit_prices',
         NULLIF(t->>'settle_spot','')::numeric, COALESCE((t->>'charges')::numeric, 0), (t->>'realized')::numeric, t->>'reason',
         NULLIF(t->>'opened_at','')::timestamptz, (t->>'closed_at')::timestamptz
    FROM jsonb_array_elements(_trades) t
  ON CONFLICT (position_id) DO NOTHING;

  -- Mirror the new F&O cash + blocked into the unified pool, so the Portfolio
  -- page and the F&O header always show the same numbers.
  PERFORM public.fno_sync_portfolio_balance(_user_id);

  RETURN _v;
END;
$function$;
REVOKE ALL ON FUNCTION public.fno_commit_account(uuid,integer,jsonb,jsonb,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fno_commit_account(uuid,integer,jsonb,jsonb,jsonb) TO service_role;

CREATE OR REPLACE FUNCTION public.fno_commit_order_account(_user_id uuid, _expected_version integer, _state jsonb, _orders jsonb, _trades jsonb, _events jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v integer; e jsonb; o jsonb; exec_id uuid;
BEGIN
 v:=public.fno_commit_account(_user_id,_expected_version,_state,_orders,_trades);
 IF v IS NULL THEN RETURN NULL; END IF;
 FOR e IN SELECT value FROM jsonb_array_elements(_events) LOOP
   IF e->>'category'<>'bracket_entry' AND COALESCE(e->>'reason','') NOT IN ('user','oco','position_closed') THEN
    INSERT INTO public.fno_order_events(event_key,user_id,event) VALUES('fno_'||(e->>'type')||':'||(e->>'orderId'),_user_id,e) ON CONFLICT DO NOTHING;
   END IF;
   IF e->>'type'='filled' THEN
     SELECT value INTO o FROM jsonb_array_elements(_orders) WHERE value->>'id' = e->>'orderId' LIMIT 1;
     IF o IS NOT NULL AND (o->>'status')='filled' THEN
       exec_id := md5('exec:'||(e->>'orderId'))::uuid;
       INSERT INTO public.processed_executions(execution_id) VALUES(exec_id) ON CONFLICT DO NOTHING;
       IF FOUND THEN
         INSERT INTO public.executions(execution_id,order_id,user_id,qty,price,snapshot_json)
           VALUES(exec_id,(e->>'orderId')::uuid,_user_id,(o->>'lots')::integer,
                  COALESCE(NULLIF(e->>'price','')::numeric,(o->>'executed_price')::numeric),o);
         UPDATE public.fno_orders SET filled_qty=(o->>'lots')::integer, remaining_qty=0,
           avg_fill_price=COALESCE(NULLIF(e->>'price','')::numeric,(o->>'executed_price')::numeric)
         WHERE id=(e->>'orderId')::uuid;
       END IF;
     END IF;
   END IF;
 END LOOP;
 PERFORM public.fno_sync_order_schedule();
 RETURN v;
END; $function$;
REVOKE ALL ON FUNCTION public.fno_commit_order_account(uuid,integer,jsonb,jsonb,jsonb,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fno_commit_order_account(uuid,integer,jsonb,jsonb,jsonb,jsonb) TO service_role;

CREATE OR REPLACE FUNCTION public.fno_sync_portfolio_balance(_user_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  _state jsonb;
  _fno_cash numeric;
  _fno_blocked numeric;
BEGIN
  SELECT state INTO _state FROM public.fno_paper_accounts WHERE user_id = _user_id FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;
  _fno_cash := COALESCE((_state->>'cash')::numeric, 0);
  _fno_blocked := COALESCE((_state->>'blocked')::numeric, 0);

  -- Upsert a stock-row balance if one isn't present yet, so a user who first
  -- trades F&O still has a single pool to anchor to.
  INSERT INTO public.portfolio_balance (user_id, market, balance, initial_balance, locked_balance, currency)
  VALUES (_user_id, 'stock', _fno_cash, _fno_cash, _fno_blocked, 'INR')
  ON CONFLICT (user_id, market) DO UPDATE
    SET balance = EXCLUDED.balance,
        locked_balance = EXCLUDED.locked_balance,
        updated_at = now();
END; $function$;
REVOKE ALL ON FUNCTION public.fno_sync_portfolio_balance(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fno_sync_portfolio_balance(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.migrate_local_trading_data(_user_id uuid, _migration_key text, _balance jsonb, _positions jsonb, _trades jsonb, _watchlist jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  _positions_new int := 0;
  _trades_new int := 0;
  _watchlist_upserts int := 0;
  _cash numeric := (_balance->>'balance')::numeric;
  _start numeric := (_balance->>'initial_balance')::numeric;
  _locked numeric := GREATEST(COALESCE((_balance->>'locked_balance')::numeric, 0), 0);
BEGIN
  IF auth.role() <> 'service_role' THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  IF _user_id IS NULL OR _migration_key IS NULL OR length(_migration_key) < 8 THEN
    RETURN jsonb_build_object('error', 'invalid_input');
  END IF;

  INSERT INTO public.user_migrations (user_id, migration_key) VALUES (_user_id, _migration_key)
  ON CONFLICT (user_id, migration_key) DO NOTHING;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('result', 'duplicate', 'migration_key', _migration_key);
  END IF;

  -- The cloud ledger holds long positions only; the app closes shorts before sending.
  INSERT INTO public.paper_positions (
    id, user_id, market, symbol, side, entry_price, quantity, current_price, total_buy_charges, currency,
    collateral, borrowed_notional, margin_settings, unpledge_remaining, created_at)
  SELECT (p->>'id')::uuid, _user_id, p->>'market', p->>'symbol', 'long',
    (p->>'entry_price')::numeric, (p->>'quantity')::numeric, COALESCE((p->>'current_price')::numeric, 0),
    COALESCE((p->>'total_buy_charges')::numeric, 0), COALESCE(p->>'currency', 'INR'),
    COALESCE((p->>'collateral')::numeric, 0), COALESCE((p->>'borrowed_notional')::numeric, 0),
    COALESCE(NULLIF(p->'margin_settings', 'null'::jsonb), '{}'::jsonb), COALESCE((p->>'unpledge_remaining')::numeric, 0),
    LEAST(COALESCE((p->>'created_at')::timestamptz, now()), now())
  FROM jsonb_array_elements(CASE WHEN jsonb_typeof(_positions) = 'array' THEN _positions ELSE '[]'::jsonb END) p
  WHERE p->>'side' = 'long' AND (p->>'quantity')::numeric > 0 AND (p->>'entry_price')::numeric > 0
  ON CONFLICT (id) DO NOTHING;
  GET DIAGNOSTICS _positions_new = ROW_COUNT;

  INSERT INTO public.paper_trades (
    id, user_id, symbol, side, price, quantity, total, charges, charges_breakdown, net_amount, mode, market, currency, pnl, created_at)
  SELECT (t->>'id')::uuid, _user_id, t->>'symbol', t->>'side', (t->>'price')::numeric, (t->>'quantity')::numeric,
    (t->>'total')::numeric, COALESCE((t->>'charges')::numeric, 0),
    COALESCE(NULLIF(t->'charges_breakdown', 'null'::jsonb), '{}'::jsonb), (t->>'net_amount')::numeric,
    COALESCE(t->>'mode', 'regular'), COALESCE(t->>'market', 'stock'), COALESCE(t->>'currency', 'INR'),
    (t->>'pnl')::numeric, LEAST(COALESCE((t->>'executed_at')::timestamptz, now()), now())
  FROM jsonb_array_elements(CASE WHEN jsonb_typeof(_trades) = 'array' THEN _trades ELSE '[]'::jsonb END) t
  WHERE (t->>'quantity')::numeric > 0 AND (t->>'price')::numeric > 0
  ON CONFLICT (id) DO NOTHING;
  GET DIAGNOSTICS _trades_new = ROW_COUNT;

  INSERT INTO public.user_watchlist (user_id, symbol, added_at)
  SELECT _user_id, w->>'symbol', COALESCE((w->>'added_at')::timestamptz, now())
  FROM jsonb_array_elements(CASE WHEN jsonb_typeof(_watchlist) = 'array' THEN _watchlist ELSE '[]'::jsonb END) w
  WHERE w->>'symbol' IS NOT NULL
  ON CONFLICT (user_id, symbol) DO NOTHING;
  GET DIAGNOSTICS _watchlist_upserts = ROW_COUNT;

  IF _cash IS NOT NULL AND _start IS NOT NULL THEN
    INSERT INTO public.portfolio_balance AS b (user_id, market, balance, locked_balance, initial_balance)
    VALUES (_user_id, 'stock', GREATEST(_cash, 0), _locked, _start)
    ON CONFLICT (user_id, market) DO UPDATE
      SET balance = GREATEST(b.balance + _cash - _start, 0),
          locked_balance = b.locked_balance + _locked,
          updated_at = now();
  END IF;

  UPDATE public.user_migrations
     SET payload_stats = jsonb_build_object('positions_new', _positions_new, 'trades_new', _trades_new, 'watchlist_upserts', _watchlist_upserts)
   WHERE user_id = _user_id AND migration_key = _migration_key;

  RETURN jsonb_build_object('result', 'success', 'migration_key', _migration_key,
    'positions_new', _positions_new, 'trades_new', _trades_new, 'watchlist_upserts', _watchlist_upserts);
END $function$;
REVOKE ALL ON FUNCTION public.migrate_local_trading_data(uuid,text,jsonb,jsonb,jsonb,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.migrate_local_trading_data(uuid,text,jsonb,jsonb,jsonb,jsonb) TO service_role;

CREATE OR REPLACE FUNCTION public.place_limit_buy_order(_user_id uuid, _symbol text, _yahoo_symbol text, _stock_name text, _limit_price numeric, _quantity numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION public.place_limit_buy_order(_user_id uuid, _symbol text, _yahoo_symbol text, _stock_name text, _limit_price numeric, _quantity numeric, _time_in_force text DEFAULT 'DAY'::text, _allow_market_fallback boolean DEFAULT false, _timeout_at timestamp with time zone DEFAULT NULL::timestamp with time zone, _expires_at timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _cost numeric;
  _balance public.portfolio_balance%ROWTYPE;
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
  IF _tif NOT IN ('DAY', 'IOC') THEN
    RETURN jsonb_build_object('error', 'invalid_time_in_force');
  END IF;

  _cost := _limit_price * _quantity / COALESCE((public.tools_effective_margin(_user_id)->>'stock_leverage')::numeric,1) + COALESCE((public.tools_effective_margin(_user_id)->>'pledge_charge')::numeric,0);

  SELECT * INTO _balance
  FROM public.portfolio_balance
  WHERE user_id = _user_id AND market = 'stock'
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'no_balance_record');
  END IF;

  IF (_balance.balance - _balance.locked_balance) < _cost THEN
    RETURN jsonb_build_object(
      'error', 'insufficient_balance',
      'required', _cost,
      'available', _balance.balance - _balance.locked_balance
    );
  END IF;

  -- Lock the funds
  UPDATE public.portfolio_balance
  SET locked_balance = locked_balance + _cost, updated_at = now()
  WHERE id = _balance.id;

  INSERT INTO public.limit_orders (
    user_id, symbol, yahoo_symbol, stock_name, side, order_type,
    limit_price, quantity, locked_amount, status,
    time_in_force, allow_market_fallback, timeout_at, expires_at,
    remaining_quantity, filled_quantity
  ) VALUES (
    _user_id, upper(_symbol), nullif(_yahoo_symbol, ''), _stock_name,
    'buy', 'limit', _limit_price, _quantity, _cost, 'pending',
    _tif, COALESCE(_allow_market_fallback, false), _timeout_at, _expires_at,
    _quantity, 0
  ) RETURNING * INTO _order;

  RETURN jsonb_build_object(
    'result', 'success',
    'order_id', _order.id,
    'locked_amount', _cost,
    'time_in_force', _tif
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.portfolio_balance_reject_crypto()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.market = 'crypto' THEN
    RAISE EXCEPTION 'portfolio_balance does not store a separate crypto cash pool — use market=stock';
  END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.pt_crypto_cancel_order(_user_id uuid, _order_id uuid, _reason text, _status text DEFAULT 'cancelled'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
END $function$;

CREATE OR REPLACE FUNCTION public.pt_crypto_place_order(_user_id uuid, _order_id uuid, _pair text, _side text, _category text, _limit_price_usd numeric, _account_price_inr numeric, _quantity numeric, _lock_amount numeric, _display_currency text, _stop_usd numeric, _target_usd numeric, _bracket_group_id uuid, _parent_order_id uuid, _expires_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
    _lock_amount:=_account_price_inr*_quantity/COALESCE((public.tools_effective_margin(_user_id)->>'crypto_leverage')::numeric,1);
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
END $function$;

CREATE OR REPLACE FUNCTION public.pt_market_buy(_user_id uuid, _market text, _symbol text, _price numeric, _quantity numeric, _charges numeric, _breakdown jsonb, _currency text, _trade_id uuid, _position_id uuid, _release_order_amount numeric DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  _bal public.portfolio_balance%ROWTYPE;
  _total numeric;
  _debit numeric;
  _available numeric; _ms jsonb; _lev numeric; _borrowed numeric; _funding numeric;
  _short public.paper_positions%ROWTYPE;
  _cover_qty numeric := 0;
  _cover_take numeric;
  _cover_release numeric := 0;  -- margin released back to cash
  _cover_pnl numeric := 0;      -- realised on the short that was covered
  _long_qty numeric := _quantity;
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
  _borrowed := _total - _total/_lev;
  _funding := CASE WHEN _market='stock' AND _lev>1 THEN COALESCE((_ms->>'pledge_charge')::numeric,0) ELSE 0 END;
  _charges := _charges + _funding;
  _debit := _total/_lev + _charges;
  _available := _bal.balance - COALESCE(_bal.locked_balance,0) + COALESCE(_release_order_amount,0);
  IF _debit > _available + 0.000001 THEN
    RETURN jsonb_build_object('error','insufficient_balance','required',_debit,'available',_available);
  END IF;

  -- Cover any open short for this symbol FIRST (FIFO). Covering releases the
  -- margin that was locked when the short was opened and realises P&L as
  -- (short_entry − buy_price) × covered_qty. Any remaining buy quantity opens
  -- a new long position as before.
  IF _market = 'stock' THEN
    FOR _short IN
      SELECT * FROM public.paper_positions
      WHERE user_id = _user_id AND market = 'stock' AND side = 'short' AND upper(symbol) = upper(_symbol)
      ORDER BY created_at ASC, id ASC
      FOR UPDATE
    LOOP
      EXIT WHEN _long_qty <= 0.000000001;
      _cover_take := LEAST(_short.quantity, _long_qty);
      _cover_qty := _cover_qty + _cover_take;
      _cover_release := _cover_release + COALESCE(_short.collateral,0) * (_cover_take / _short.quantity);
      _cover_pnl := _cover_pnl + (_short.entry_price - _price) * _cover_take;
      IF _cover_take >= _short.quantity - 0.000000001 THEN
        DELETE FROM public.paper_positions WHERE id = _short.id;
      ELSE
        UPDATE public.paper_positions
        SET quantity = quantity - _cover_take,
            collateral = GREATEST(COALESCE(collateral,0) - COALESCE(_short.collateral,0) * (_cover_take / _short.quantity), 0)
        WHERE id = _short.id;
      END IF;
      _long_qty := _long_qty - _cover_take;
    END LOOP;
  END IF;

  INSERT INTO public.paper_trades (id, user_id, symbol, side, price, quantity, total, charges, charges_breakdown, net_amount, mode, market, currency, pnl)
  VALUES (_trade_id, _user_id, _symbol, 'buy', _price, _quantity, _total, _charges, COALESCE(_breakdown,'{}'::jsonb) || jsonb_build_object('cover_qty',_cover_qty,'cover_pnl',_cover_pnl,'cover_margin_released',_cover_release), _debit, 'regular', _market, COALESCE(NULLIF(_currency,''),'INR'), CASE WHEN _cover_qty > 0 THEN round(_cover_pnl, 2) ELSE NULL END);

  -- Open a long position only for the portion that WASN'T used to cover a short.
  IF _long_qty > 0.000000001 THEN
    INSERT INTO public.paper_positions (id, user_id, symbol, side, entry_price, quantity, current_price, total_buy_charges, market, currency)
    VALUES (_position_id, _user_id, _symbol, 'long', _price, _long_qty, _price, _charges, _market, COALESCE(NULLIF(_currency,''),'INR'));
    UPDATE public.paper_positions
      SET margin_settings = _ms,
          borrowed_notional = _borrowed * (_long_qty / _quantity),
          collateral = (_total / _lev) * (_long_qty / _quantity),
          unpledge_remaining = CASE WHEN _market='stock' AND _lev>1 THEN COALESCE((_ms->>'unpledge_charge')::numeric, 0) ELSE 0 END
      WHERE id = _position_id;
  END IF;

  -- Balance update: debit the trade, release any margin from covered shorts,
  -- credit the cover P&L (which can be negative if the stock went up).
  UPDATE public.portfolio_balance
  SET balance = balance - _debit + _cover_release + _cover_pnl,
      locked_balance = GREATEST(COALESCE(locked_balance,0) - COALESCE(_release_order_amount,0) - _cover_release, 0),
      updated_at = now()
  WHERE id = _bal.id
  RETURNING * INTO _bal;

  RETURN jsonb_build_object('result','success','trade_id',_trade_id,'position_id',_position_id,
    'price',_price,'quantity',_quantity,'total',_total,'charges',_charges,'net_amount',_debit,
    'cover_qty',_cover_qty,'cover_pnl',_cover_pnl,'cover_margin_released',_cover_release,
    'balance',_bal.balance,'locked_balance',_bal.locked_balance);
END $function$;

CREATE OR REPLACE FUNCTION public.pt_market_buy_v2(_user_id uuid, _market text, _symbol text, _price numeric, _quantity numeric, _charges numeric, _breakdown jsonb, _currency text, _trade_id uuid, _position_id uuid, _release_order_amount numeric DEFAULT 0, _product text DEFAULT 'delivery'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF auth.role() <> 'service_role' THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  IF _product = 'intraday' THEN
    PERFORM set_config('app.tools_order_margin', '{"stock_leverage": 5}', true);
  END IF;
  RETURN public.pt_market_buy(
    _user_id, _market, _symbol, _price, _quantity, _charges, _breakdown,
    _currency, _trade_id, _position_id, _release_order_amount
  );
END $function$;
REVOKE ALL ON FUNCTION public.pt_market_buy_v2(uuid,text,text,numeric,numeric,numeric,jsonb,text,uuid,uuid,numeric,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pt_market_buy_v2(uuid,text,text,numeric,numeric,numeric,jsonb,text,uuid,uuid,numeric,text) TO service_role;

CREATE OR REPLACE FUNCTION public.pt_market_sell(_user_id uuid, _market text, _symbol text, _position_id uuid, _price numeric, _quantity numeric, _charges numeric, _breakdown jsonb, _trade_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
  _sym text; _borrowed numeric:=0; _interest numeric:=0; _funding numeric; _entries jsonb:='[]';
  _short_qty numeric := 0;    -- quantity opened as short
  _short_margin numeric := 0; -- new margin locked for short entry
  _short_rate numeric := 0.25;-- 25% of notional margin requirement
  _existing_short public.paper_positions%ROWTYPE;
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
  -- Short-sell path: no (or insufficient) long position. Only allowed for
  -- intraday stock and only when the caller passes a symbol (not a specific
  -- position_id, which always points at a long row).
  IF _held + 0.000000001 < _quantity THEN
    IF _position_id IS NOT NULL OR _market <> 'stock' OR _symbol IS NULL OR upper(_symbol) = '' THEN
      RETURN jsonb_build_object('error','insufficient_quantity','held',_held);
    END IF;
    _short_qty := _quantity - _held;
    _short_margin := round(_short_qty * _price * _short_rate, 2);
    -- Check availability: locked total after + any borrow-coupon can't exceed cash balance.
    IF (_bal.balance - _bal.locked_balance) < _short_margin + _charges THEN
      RETURN jsonb_build_object('error','insufficient_balance','available',_bal.balance - _bal.locked_balance,'needed',_short_margin + _charges);
    END IF;
  END IF;

  -- Close any long legs first (up to _held), then open the rest as short.
  _remaining := LEAST(_held, _quantity);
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
    _borrowed:=_borrowed+_pos.borrowed_notional*(_take/_pos.quantity);
    _funding:=CASE WHEN _market='stock' AND _pos.borrowed_notional>0 THEN _pos.borrowed_notional*(_take/_pos.quantity)*COALESCE((_pos.margin_settings->>'stock_interest_pct')::numeric,0)/100*GREATEST(0,extract(epoch from now()-_pos.created_at))/86400/365 + _pos.unpledge_remaining*(_take/_pos.quantity) ELSE 0 END;
    _interest:=_interest+_funding;
    _entries:=_entries||jsonb_build_array(jsonb_build_object('position_id',_pos.id,'entry_price',_pos.entry_price,'quantity',_take,'opened_at',_pos.created_at,'funding',_funding,'borrowed',_pos.borrowed_notional*(_take/_pos.quantity)));
    IF _take >= _pos.quantity - 0.000000001 THEN
      DELETE FROM public.paper_positions WHERE id = _pos.id;
    ELSE
      UPDATE public.paper_positions
      SET unpledge_remaining=unpledge_remaining*(1-_take/quantity),borrowed_notional=borrowed_notional*(1-_take/quantity),collateral=collateral*(1-_take/quantity),quantity = quantity - _take,
          total_buy_charges = GREATEST(COALESCE(total_buy_charges,0) - _prorata, 0)
      WHERE id = _pos.id;
    END IF;
    _remaining := _remaining - _take;
  END LOOP;

  -- Open / extend short position for the excess quantity.
  IF _short_qty > 0 THEN
    -- Reuse the symbol resolved above or fall back to the request's symbol.
    _sym := COALESCE(_sym, _symbol);
    SELECT * INTO _existing_short FROM public.paper_positions
      WHERE user_id = _user_id AND market = _market AND side = 'short'
        AND upper(symbol) = upper(_sym)
      ORDER BY created_at ASC, id ASC
      LIMIT 1
      FOR UPDATE;
    IF FOUND THEN
      -- Weighted-average the new short into the existing short entry price.
      UPDATE public.paper_positions
      SET entry_price = round(((entry_price * quantity) + (_price * _short_qty)) / (quantity + _short_qty), 4),
          quantity = quantity + _short_qty,
          collateral = COALESCE(collateral,0) + _short_margin,
          total_buy_charges = COALESCE(total_buy_charges,0)
      WHERE id = _existing_short.id;
    ELSE
      INSERT INTO public.paper_positions (user_id, symbol, side, entry_price, quantity, current_price, market, currency, total_buy_charges, borrowed_notional, collateral, margin_settings)
      VALUES (_user_id, _sym, 'short', _price, _short_qty, _price, _market, COALESCE(_currency,'INR'), 0, 0, _short_margin, jsonb_build_object('short_margin_pct', _short_rate * 100, 'opened_as','short'));
    END IF;
    UPDATE public.portfolio_balance SET locked_balance = locked_balance + _short_margin, updated_at = now()
      WHERE id = _bal.id RETURNING * INTO _bal;
  END IF;

  _total := _price * _quantity;
  _charges := _charges + _interest;
  _breakdown := COALESCE(_breakdown,'{}') || jsonb_build_object('funding',_interest,'entry_allocations',_entries,'short_qty',_short_qty,'short_margin',_short_margin);
  _net := _total - _charges - _borrowed;
  _pnl := round(_gross - _buy_charges - _charges, 2);

  INSERT INTO public.paper_trades (id, user_id, symbol, side, price, quantity, total, pnl, charges, charges_breakdown, net_amount, mode, market, currency)
  VALUES (_trade_id, _user_id, _sym, 'sell', _price, _quantity, _total, _pnl, _charges, COALESCE(_breakdown,'{}'::jsonb), _net, 'regular', _market, COALESCE(_currency,'INR'));

  UPDATE public.tool_closed_trades SET entry_price=(SELECT sum((v->>'entry_price')::numeric*(v->>'quantity')::numeric)/NULLIF(_quantity - _short_qty, 0) FROM jsonb_array_elements(_entries) v),opened_at=(SELECT min((v->>'opened_at')::timestamptz) FROM jsonb_array_elements(_entries) v),details=details||jsonb_build_object('entry_allocations',_entries,'funding',_interest) WHERE user_id=_user_id AND journal_key=_market||':'||_trade_id;

  -- Credit cash from closed long legs only (short entry doesn't credit cash,
  -- it just locks margin — gross proceeds of short sale are notional against
  -- the margin lock, realised only when the short is covered).
  IF _quantity - _short_qty > 0 THEN
    UPDATE public.portfolio_balance SET balance = balance + (_net - _short_qty * _price), updated_at = now()
      WHERE id = _bal.id RETURNING * INTO _bal;
  ELSE
    UPDATE public.portfolio_balance SET balance = balance - _charges, updated_at = now()
      WHERE id = _bal.id RETURNING * INTO _bal;
  END IF;

  RETURN jsonb_build_object('result','success','trade_id',_trade_id,'price',_price,'quantity',_quantity,
    'total',_total,'charges',_charges,'net_amount',_net,'pnl',_pnl,'currency',COALESCE(_currency,'INR'),
    'short_qty',_short_qty,'short_margin',_short_margin,
    'balance',_bal.balance,'locked_balance',_bal.locked_balance);
END $function$;

CREATE OR REPLACE FUNCTION public.pt_market_sell_v2(_user_id uuid, _market text, _symbol text, _position_id uuid, _price numeric, _quantity numeric, _charges numeric, _breakdown jsonb, _trade_id uuid, _product text DEFAULT 'delivery'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF auth.role() <> 'service_role' THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  IF _product = 'intraday' THEN
    PERFORM set_config('app.tools_order_margin', '{"stock_leverage": 5}', true);
  END IF;
  RETURN public.pt_market_sell(
    _user_id, _market, _symbol, _position_id, _price, _quantity, _charges,
    _breakdown, _trade_id
  );
END $function$;
REVOKE ALL ON FUNCTION public.pt_market_sell_v2(uuid,text,text,uuid,numeric,numeric,numeric,jsonb,uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pt_market_sell_v2(uuid,text,text,uuid,numeric,numeric,numeric,jsonb,uuid,text) TO service_role;

CREATE OR REPLACE FUNCTION public.pt_release_legacy_crypto_lock(_user_id uuid, _claimed numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
END $function$;

CREATE OR REPLACE FUNCTION public.pt_resync_locked_balance()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
END $function$;

CREATE OR REPLACE FUNCTION public.tools_effective_margin(_user_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE s public.custom_margin_settings%ROWTYPE;
BEGIN
 IF NOT public.tools_margin_enabled() OR COALESCE(public.current_plan_id(_user_id),'free') NOT IN ('pro','elite') THEN RETURN jsonb_build_object('stock_leverage',1,'crypto_leverage',1,'stock_interest_pct',0,'pledge_charge',0,'unpledge_charge',0,'fno_margin_pct',NULL); END IF;
 SELECT * INTO s FROM public.custom_margin_settings WHERE user_id=_user_id;
 RETURN jsonb_build_object('stock_leverage',LEAST(10,GREATEST(1,COALESCE(s.stock_leverage,1))),'crypto_leverage',LEAST(10,GREATEST(1,COALESCE(s.crypto_leverage,1))),'stock_interest_pct',LEAST(36,GREATEST(0,COALESCE(s.stock_interest_pct,0))),'pledge_charge',LEAST(1000,GREATEST(0,COALESCE(s.pledge_charge,0))),'unpledge_charge',LEAST(1000,GREATEST(0,COALESCE(s.unpledge_charge,0))),'fno_margin_pct',s.fno_margin_pct);
END $function$;

CREATE TRIGGER trg_portfolio_balance_reject_crypto BEFORE INSERT OR UPDATE OF market ON public.portfolio_balance FOR EACH ROW EXECUTE FUNCTION portfolio_balance_reject_crypto();
CREATE TRIGGER capture_fno_journal_trade AFTER INSERT ON public.paper_fno_trades FOR EACH ROW EXECUTE FUNCTION capture_fno_journal_trade();
