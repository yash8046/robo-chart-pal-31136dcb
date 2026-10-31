CREATE TABLE public.fno_instrument_specs (
  symbol text PRIMARY KEY CHECK (symbol ~ '^[A-Z0-9&_-]{1,20}$'),
  name text NOT NULL,
  kind text NOT NULL DEFAULT 'index' CHECK (kind IN ('index','stock')),
  exchange text NOT NULL DEFAULT 'NSE' CHECK (exchange IN ('NSE','BSE')),
  underlying_yahoo text NOT NULL,
  lot_size integer NOT NULL CHECK (lot_size > 0 AND lot_size <= 100000),
  strike_step numeric NOT NULL CHECK (strike_step > 0),
  tick_size numeric NOT NULL DEFAULT 0.05 CHECK (tick_size > 0),
  expiry_weekday smallint NOT NULL CHECK (expiry_weekday BETWEEN 1 AND 5),
  weekly_expiry boolean NOT NULL DEFAULT false,
  iv_factor numeric NOT NULL DEFAULT 1 CHECK (iv_factor > 0 AND iv_factor <= 5),
  fallback_iv numeric NOT NULL DEFAULT 0.15 CHECK (fallback_iv > 0 AND fallback_iv < 3),
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  effective_from date,
  review_due date,
  notes text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);
GRANT SELECT ON public.fno_instrument_specs TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.fno_instrument_specs TO authenticated;
GRANT ALL ON public.fno_instrument_specs TO service_role;
ALTER TABLE public.fno_instrument_specs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anyone reads F&O instrument specs" ON public.fno_instrument_specs FOR SELECT USING (true);
CREATE POLICY "Admins insert F&O instrument specs" ON public.fno_instrument_specs FOR INSERT TO authenticated WITH CHECK (public.is_admin(auth.uid()));
CREATE POLICY "Admins update F&O instrument specs" ON public.fno_instrument_specs FOR UPDATE TO authenticated USING (public.is_admin(auth.uid())) WITH CHECK (public.is_admin(auth.uid()));
CREATE POLICY "Admins delete F&O instrument specs" ON public.fno_instrument_specs FOR DELETE TO authenticated USING (public.is_admin(auth.uid()));
COMMENT ON TABLE public.fno_instrument_specs IS 'Admin-editable F&O practice contract specs (lot size, strike step, expiry rule). Overrides built-in defaults in app and functions.';

CREATE TABLE public.trading_holidays (
  holiday_date date NOT NULL,
  exchange text NOT NULL CHECK (exchange IN ('NSE','BSE','NYSE')),
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  is_full_day boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid,
  PRIMARY KEY (holiday_date, exchange)
);
GRANT SELECT ON public.trading_holidays TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.trading_holidays TO authenticated;
GRANT ALL ON public.trading_holidays TO service_role;
ALTER TABLE public.trading_holidays ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anyone reads trading holidays" ON public.trading_holidays FOR SELECT USING (true);
CREATE POLICY "Admins insert trading holidays" ON public.trading_holidays FOR INSERT TO authenticated WITH CHECK (public.is_admin(auth.uid()));
CREATE POLICY "Admins update trading holidays" ON public.trading_holidays FOR UPDATE TO authenticated USING (public.is_admin(auth.uid())) WITH CHECK (public.is_admin(auth.uid()));
CREATE POLICY "Admins delete trading holidays" ON public.trading_holidays FOR DELETE TO authenticated USING (public.is_admin(auth.uid()));

CREATE TABLE public.fno_orders (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL,
  instrument text NOT NULL,
  expiry date NOT NULL,
  kind text NOT NULL CHECK (kind IN ('option','future')),
  option_type text CHECK (option_type IN ('CE','PE')),
  strike numeric,
  side text NOT NULL CHECK (side IN ('buy','sell')),
  lots integer NOT NULL CHECK (lots BETWEEN 1 AND 50),
  lot_size integer NOT NULL CHECK (lot_size > 0),
  order_category text NOT NULL CHECK (order_category IN ('limit','bracket_entry','stop_loss','target')),
  limit_price numeric,
  stop_loss_price numeric,
  target_price numeric,
  time_in_force text NOT NULL DEFAULT 'DAY' CHECK (time_in_force IN ('DAY','IOC')),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','open','filled','partially_filled','cancelled','rejected')),
  locked_amount numeric NOT NULL DEFAULT 0 CHECK (locked_amount >= 0),
  trading_day date NOT NULL,
  executed_price numeric,
  executed_at timestamptz,
  cancelled_at timestamptz,
  cancel_reason text,
  parent_order_id uuid,
  bracket_group_id uuid,
  position_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX fno_orders_user_active_idx ON public.fno_orders (user_id, created_at DESC) WHERE status IN ('pending','open');
CREATE INDEX fno_orders_user_recent_idx ON public.fno_orders (user_id, updated_at DESC);
GRANT SELECT ON public.fno_orders TO authenticated;
GRANT ALL ON public.fno_orders TO service_role;
ALTER TABLE public.fno_orders ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users read own F&O orders" ON public.fno_orders FOR SELECT TO authenticated USING (auth.uid() = user_id);
COMMENT ON TABLE public.fno_orders IS 'F&O practice limit/bracket orders; written only via fno_commit_account together with the account ledger.';

CREATE TABLE public.paper_fno_trades (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  position_id uuid NOT NULL UNIQUE,
  instrument text NOT NULL,
  expiry date NOT NULL,
  strategy_name text,
  legs jsonb NOT NULL,
  exit_prices jsonb NOT NULL,
  settle_spot numeric,
  charges numeric NOT NULL DEFAULT 0,
  realized numeric NOT NULL,
  reason text NOT NULL CHECK (reason IN ('square_off','expiry_settlement','stop_loss','target')),
  opened_at timestamptz,
  closed_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX paper_fno_trades_user_idx ON public.paper_fno_trades (user_id, closed_at DESC);
GRANT SELECT ON public.paper_fno_trades TO authenticated;
GRANT ALL ON public.paper_fno_trades TO service_role;
ALTER TABLE public.paper_fno_trades ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users read own F&O trades" ON public.paper_fno_trades FOR SELECT TO authenticated USING (auth.uid() = user_id);

CREATE OR REPLACE FUNCTION public.fno_commit_account(_user_id uuid, _expected_version integer, _state jsonb, _orders jsonb DEFAULT '[]'::jsonb, _trades jsonb DEFAULT '[]'::jsonb)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE _v integer;
BEGIN
  UPDATE public.fno_paper_accounts
     SET state = _state, version = version + 1, updated_at = now()
   WHERE user_id = _user_id AND version = _expected_version
  RETURNING version INTO _v;
  IF NOT FOUND THEN RETURN NULL; END IF;

  INSERT INTO public.fno_orders AS o (id, user_id, instrument, expiry, kind, option_type, strike, side, lots, lot_size, order_category, limit_price, stop_loss_price, target_price, time_in_force, status, locked_amount, trading_day, executed_price, executed_at, cancelled_at, cancel_reason, parent_order_id, bracket_group_id, position_id, created_at, updated_at, metadata)
  SELECT r.id, _user_id, r.instrument, r.expiry, r.kind, r.option_type, r.strike, r.side, r.lots, r.lot_size, r.order_category, r.limit_price, r.stop_loss_price, r.target_price, r.time_in_force, r.status, COALESCE(r.locked_amount, 0), r.trading_day, r.executed_price, r.executed_at, r.cancelled_at, r.cancel_reason, r.parent_order_id, r.bracket_group_id, r.position_id, COALESCE(r.created_at, now()), now(), COALESCE(r.metadata, '{}'::jsonb)
    FROM jsonb_populate_recordset(NULL::public.fno_orders, _orders) r
  ON CONFLICT (id) DO UPDATE SET
    status = EXCLUDED.status, locked_amount = EXCLUDED.locked_amount, limit_price = EXCLUDED.limit_price,
    stop_loss_price = EXCLUDED.stop_loss_price, target_price = EXCLUDED.target_price,
    executed_price = EXCLUDED.executed_price, executed_at = EXCLUDED.executed_at,
    cancelled_at = EXCLUDED.cancelled_at, cancel_reason = EXCLUDED.cancel_reason,
    position_id = EXCLUDED.position_id, metadata = EXCLUDED.metadata, updated_at = now()
  WHERE o.user_id = _user_id;

  INSERT INTO public.paper_fno_trades (user_id, position_id, instrument, expiry, strategy_name, legs, exit_prices, settle_spot, charges, realized, reason, opened_at, closed_at)
  SELECT _user_id, (t->>'position_id')::uuid, t->>'instrument', (t->>'expiry')::date, t->>'strategy_name', t->'legs', t->'exit_prices',
         NULLIF(t->>'settle_spot','')::numeric, COALESCE((t->>'charges')::numeric, 0), (t->>'realized')::numeric, t->>'reason',
         NULLIF(t->>'opened_at','')::timestamptz, (t->>'closed_at')::timestamptz
    FROM jsonb_array_elements(_trades) t
  ON CONFLICT (position_id) DO NOTHING;
  RETURN _v;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.fno_commit_account(uuid, integer, jsonb, jsonb, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fno_commit_account(uuid, integer, jsonb, jsonb, jsonb) TO service_role;

CREATE OR REPLACE FUNCTION public.fno_settlement_candidates(_after uuid DEFAULT NULL, _limit integer DEFAULT 200)
RETURNS TABLE (user_id uuid)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT a.user_id FROM public.fno_paper_accounts a
   WHERE (_after IS NULL OR a.user_id > _after)
     AND (jsonb_array_length(COALESCE(a.state->'positions', '[]'::jsonb)) > 0
          OR EXISTS (SELECT 1 FROM public.fno_orders o WHERE o.user_id = a.user_id AND o.status IN ('pending','open')))
   ORDER BY a.user_id
   LIMIT LEAST(GREATEST(_limit, 1), 500);
$$;
REVOKE EXECUTE ON FUNCTION public.fno_settlement_candidates(uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fno_settlement_candidates(uuid, integer) TO service_role;