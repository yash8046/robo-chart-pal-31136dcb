-- Production diagnostics for automated order execution
CREATE TABLE IF NOT EXISTS public.order_execution_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  source text NOT NULL DEFAULT 'cron',
  force boolean NOT NULL DEFAULT false,
  indian_market_open boolean NOT NULL DEFAULT false,
  us_market_open boolean NOT NULL DEFAULT false,
  pending_count integer NOT NULL DEFAULT 0,
  triggered_count integer NOT NULL DEFAULT 0,
  filled_count integer NOT NULL DEFAULT 0,
  failed_count integer NOT NULL DEFAULT 0,
  skipped_count integer NOT NULL DEFAULT 0,
  error_count integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'running',
  error text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS public.order_execution_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid REFERENCES public.order_execution_runs(id) ON DELETE CASCADE,
  order_id uuid,
  user_id uuid,
  stage text NOT NULL,
  symbol text,
  yahoo_symbol text,
  side text,
  order_category text,
  current_price numeric,
  limit_price numeric,
  market_open boolean,
  trigger_result text,
  rpc_name text,
  rpc_result jsonb,
  error text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.order_execution_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_execution_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Service role manages order execution runs" ON public.order_execution_runs;
CREATE POLICY "Service role manages order execution runs"
ON public.order_execution_runs
FOR ALL
USING (auth.role() = 'service_role')
WITH CHECK (auth.role() = 'service_role');

DROP POLICY IF EXISTS "Authenticated users read execution runs" ON public.order_execution_runs;
CREATE POLICY "Authenticated users read execution runs"
ON public.order_execution_runs
FOR SELECT
TO authenticated
USING (true);

DROP POLICY IF EXISTS "Service role manages order execution events" ON public.order_execution_events;
CREATE POLICY "Service role manages order execution events"
ON public.order_execution_events
FOR ALL
USING (auth.role() = 'service_role')
WITH CHECK (auth.role() = 'service_role');

DROP POLICY IF EXISTS "Users read own execution events" ON public.order_execution_events;
CREATE POLICY "Users read own execution events"
ON public.order_execution_events
FOR SELECT
TO authenticated
USING (auth.uid() = user_id);

CREATE INDEX IF NOT EXISTS idx_order_execution_runs_started ON public.order_execution_runs(started_at DESC);
CREATE INDEX IF NOT EXISTS idx_order_execution_events_run ON public.order_execution_events(run_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_order_execution_events_order ON public.order_execution_events(order_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_limit_orders_active_scan ON public.limit_orders(status, order_category, yahoo_symbol, symbol) WHERE status IN ('pending', 'open', 'triggered', 'executing');

-- Support production execution states.
ALTER TABLE public.limit_orders DROP CONSTRAINT IF EXISTS limit_orders_status_check;
ALTER TABLE public.limit_orders ADD CONSTRAINT limit_orders_status_check
CHECK (status = ANY (ARRAY['pending','open','triggered','executing','filled','partially_filled','cancelled','rejected','failed']));

-- Clean up known duplicate physical device tokens before enforcing uniqueness.
DELETE FROM public.device_tokens d
USING public.device_tokens newer
WHERE d.token = newer.token
  AND d.id <> newer.id
  AND COALESCE(d.last_seen_at, d.created_at) < COALESCE(newer.last_seen_at, newer.created_at);

DROP INDEX IF EXISTS public.idx_device_tokens_unique_token;
CREATE UNIQUE INDEX IF NOT EXISTS idx_device_tokens_unique_token ON public.device_tokens(token);

-- Remove unsafe legacy overloads so background code cannot accidentally call auth.uid-only versions.
DROP FUNCTION IF EXISTS public.execute_limit_buy_order(uuid, uuid, numeric);
DROP FUNCTION IF EXISTS public.execute_limit_sell_order(uuid, uuid, numeric);

CREATE OR REPLACE FUNCTION public.execute_limit_buy_order(_user_id uuid, _order_id uuid, _current_price numeric, _reason text DEFAULT 'limit_triggered'::text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  _order public.limit_orders%ROWTYPE;
  _actual_cost numeric;
  _refund numeric;
  _balance public.portfolio_balance%ROWTYPE;
  _is_fallback boolean;
BEGIN
  IF auth.role() <> 'service_role' AND auth.uid() IS DISTINCT FROM _user_id THEN
    RETURN jsonb_build_object('error', 'forbidden');
  END IF;

  IF _current_price IS NULL OR _current_price <= 0 THEN
    RETURN jsonb_build_object('error', 'invalid_price');
  END IF;

  SELECT * INTO _order
  FROM public.limit_orders
  WHERE id = _order_id AND user_id = _user_id AND side = 'buy' AND status IN ('pending', 'open', 'triggered')
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('result', 'already_final_or_not_found');
  END IF;

  UPDATE public.limit_orders
  SET status = 'executing', updated_at = now(), last_status_reason = _reason
  WHERE id = _order.id;

  _is_fallback := _reason IN ('market_fallback', 'timeout_market_fill', 'force_fill');

  IF NOT _is_fallback AND _current_price > _order.limit_price THEN
    UPDATE public.limit_orders SET status = _order.status, updated_at = now() WHERE id = _order.id;
    RETURN jsonb_build_object('error', 'price_above_limit', 'current', _current_price, 'limit', _order.limit_price);
  END IF;

  _actual_cost := _current_price * _order.quantity;

  SELECT * INTO _balance
  FROM public.portfolio_balance
  WHERE user_id = _user_id AND market = 'stock'
  FOR UPDATE;

  IF NOT FOUND THEN
    UPDATE public.limit_orders SET status = 'failed', updated_at = now(), last_status_reason = 'no_balance_record' WHERE id = _order.id;
    RETURN jsonb_build_object('error', 'no_balance_record');
  END IF;

  _refund := _order.locked_amount - _actual_cost;

  UPDATE public.portfolio_balance
  SET balance = balance - _actual_cost,
      locked_balance = GREATEST(locked_balance - _order.locked_amount, 0),
      updated_at = now()
  WHERE id = _balance.id;

  INSERT INTO public.paper_positions (symbol, user_id, side, entry_price, quantity, current_price, market, currency)
  VALUES (upper(_order.symbol), _user_id, 'long', _current_price, _order.quantity, _current_price, 'stock', 'INR');

  INSERT INTO public.paper_trades (symbol, user_id, side, price, quantity, total, pnl, market, currency)
  VALUES (upper(_order.symbol), _user_id, 'buy', _current_price, _order.quantity, _actual_cost, 0, 'stock', 'INR');

  UPDATE public.limit_orders
  SET status = 'filled',
      executed_price = _current_price,
      avg_fill_price = _current_price,
      filled_quantity = _order.quantity,
      remaining_quantity = 0,
      executed_at = now(),
      updated_at = now(),
      last_status_reason = _reason
  WHERE id = _order.id;

  RETURN jsonb_build_object('result', 'success', 'fill_price', _current_price, 'cost', _actual_cost, 'refund', _refund, 'reason', _reason);
END;
$function$;

CREATE OR REPLACE FUNCTION public.execute_limit_sell_order(_user_id uuid, _order_id uuid, _current_price numeric, _reason text DEFAULT 'limit_triggered'::text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  _order public.limit_orders%ROWTYPE;
  _remaining numeric;
  _pos public.paper_positions%ROWTYPE;
  _take numeric;
  _proceeds numeric := 0;
  _total_pnl numeric := 0;
  _balance public.portfolio_balance%ROWTYPE;
BEGIN
  IF auth.role() <> 'service_role' AND auth.uid() IS DISTINCT FROM _user_id THEN
    RETURN jsonb_build_object('error', 'forbidden');
  END IF;

  IF _current_price IS NULL OR _current_price <= 0 THEN
    RETURN jsonb_build_object('error', 'invalid_price');
  END IF;

  SELECT * INTO _order
  FROM public.limit_orders
  WHERE id = _order_id AND user_id = _user_id AND side = 'sell' AND status IN ('pending', 'open', 'triggered')
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('result', 'already_final_or_not_found');
  END IF;

  UPDATE public.limit_orders
  SET status = 'executing', updated_at = now(), last_status_reason = _reason
  WHERE id = _order.id;

  _remaining := _order.quantity;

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

    IF _take >= _pos.quantity THEN
      DELETE FROM public.paper_positions WHERE id = _pos.id;
    ELSE
      UPDATE public.paper_positions SET quantity = quantity - _take WHERE id = _pos.id;
    END IF;

    _remaining := _remaining - _take;
  END LOOP;

  IF _remaining > 0 THEN
    UPDATE public.limit_orders
    SET status = 'failed', updated_at = now(), last_status_reason = 'insufficient_quantity_at_execution'
    WHERE id = _order.id;
    RETURN jsonb_build_object('error', 'insufficient_quantity_at_execution');
  END IF;

  SELECT * INTO _balance
  FROM public.portfolio_balance
  WHERE user_id = _user_id AND market = 'stock'
  FOR UPDATE;

  IF NOT FOUND THEN
    INSERT INTO public.portfolio_balance (user_id, market, balance, initial_balance, currency, locked_balance)
    VALUES (_user_id, 'stock', 1000000 + _proceeds, 1000000, 'INR', 0)
    RETURNING * INTO _balance;
  ELSE
    UPDATE public.portfolio_balance SET balance = balance + _proceeds, updated_at = now() WHERE id = _balance.id;
  END IF;

  INSERT INTO public.paper_trades (symbol, user_id, side, price, quantity, total, pnl, market, currency)
  VALUES (upper(_order.symbol), _user_id, 'sell', _current_price, _order.quantity, _proceeds, _total_pnl, 'stock', 'INR');

  UPDATE public.limit_orders
  SET status = 'filled',
      executed_price = _current_price,
      avg_fill_price = _current_price,
      filled_quantity = _order.quantity,
      remaining_quantity = 0,
      executed_at = now(),
      updated_at = now(),
      last_status_reason = _reason
  WHERE id = _order.id;

  RETURN jsonb_build_object('result', 'success', 'proceeds', _proceeds, 'pnl', _total_pnl, 'reason', _reason);
END;
$function$;

CREATE OR REPLACE FUNCTION public.execute_bracket_leg(_user_id uuid, _order_id uuid, _current_price numeric, _reason text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  _order public.limit_orders%ROWTYPE;
  _parent public.limit_orders%ROWTYPE;
  _position public.paper_positions%ROWTYPE;
  _pnl numeric;
  _sell_total numeric;
  _entry_price numeric;
BEGIN
  IF auth.role() <> 'service_role' AND auth.uid() IS DISTINCT FROM _user_id THEN
    RETURN jsonb_build_object('error', 'forbidden');
  END IF;

  IF _current_price IS NULL OR _current_price <= 0 THEN
    RETURN jsonb_build_object('error', 'invalid_price');
  END IF;

  SELECT * INTO _order
  FROM public.limit_orders
  WHERE id = _order_id AND user_id = _user_id AND status IN ('open', 'triggered')
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('result', 'already_final_or_not_found');
  END IF;

  IF _order.bracket_group_id IS NULL THEN
    RETURN jsonb_build_object('error', 'not_a_bracket_order');
  END IF;

  UPDATE public.limit_orders SET status = 'executing', updated_at = now(), last_status_reason = _reason WHERE id = _order.id;

  SELECT * INTO _parent
  FROM public.limit_orders
  WHERE id = _order.parent_order_id AND user_id = _user_id
  FOR UPDATE;

  _entry_price := COALESCE(_parent.executed_price, _parent.limit_price, _order.limit_price);

  SELECT * INTO _position
  FROM public.paper_positions
  WHERE user_id = _user_id AND symbol = _order.symbol AND market = 'stock' AND entry_price = _entry_price
  ORDER BY created_at DESC
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND THEN
    SELECT * INTO _position
    FROM public.paper_positions
    WHERE user_id = _user_id AND symbol = _order.symbol AND market = 'stock'
    ORDER BY created_at DESC
    LIMIT 1
    FOR UPDATE;
  END IF;

  IF NOT FOUND THEN
    UPDATE public.limit_orders SET status = 'failed', updated_at = now(), last_status_reason = 'position_not_found' WHERE id = _order.id;
    RETURN jsonb_build_object('error', 'position_not_found');
  END IF;

  UPDATE public.limit_orders
  SET status = 'cancelled', cancelled_at = now(), last_status_reason = 'sibling_' || _order.order_category || '_triggered', updated_at = now()
  WHERE bracket_group_id = _order.bracket_group_id AND id != _order_id AND user_id = _user_id AND status IN ('open', 'triggered');

  IF _position.side = 'long' THEN
    _pnl := (_current_price - _entry_price) * _order.quantity;
  ELSE
    _pnl := (_entry_price - _current_price) * _order.quantity;
  END IF;

  _sell_total := _current_price * _order.quantity;

  INSERT INTO public.paper_trades (user_id, symbol, side, price, quantity, total, pnl, market, currency)
  VALUES (_user_id, _order.symbol, _order.side, _current_price, _order.quantity, _sell_total, _pnl, 'stock', 'INR');

  IF _position.quantity <= _order.quantity THEN
    DELETE FROM public.paper_positions WHERE id = _position.id;
  ELSE
    UPDATE public.paper_positions SET quantity = quantity - _order.quantity, current_price = _current_price WHERE id = _position.id;
  END IF;

  UPDATE public.portfolio_balance
  SET locked_balance = GREATEST(locked_balance - COALESCE(_parent.locked_amount, 0), 0),
      balance = balance + _sell_total,
      updated_at = now()
  WHERE user_id = _user_id AND market = 'stock';

  UPDATE public.limit_orders
  SET status = 'filled', executed_price = _current_price, executed_at = now(), avg_fill_price = _current_price,
      filled_quantity = _order.quantity, remaining_quantity = 0, last_status_reason = _reason, updated_at = now()
  WHERE id = _order_id;

  RETURN jsonb_build_object('result', 'success', 'filled_price', _current_price, 'pnl', _pnl, 'entry_price', _entry_price, 'category', _order.order_category);
END;
$function$;

REVOKE ALL ON FUNCTION public.execute_limit_buy_order(uuid, uuid, numeric, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.execute_limit_sell_order(uuid, uuid, numeric, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.execute_bracket_leg(uuid, uuid, numeric, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.execute_limit_buy_order(uuid, uuid, numeric, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.execute_limit_sell_order(uuid, uuid, numeric, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.execute_bracket_leg(uuid, uuid, numeric, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_order_system_diagnostics()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public, cron, net'
AS $function$
  SELECT jsonb_build_object(
    'generated_at', now(),
    'cron_jobs', COALESCE((SELECT jsonb_agg(jsonb_build_object('jobid', jobid, 'jobname', jobname, 'schedule', schedule, 'active', active, 'command', left(command, 220))) FROM cron.job WHERE jobname ILIKE '%limit%'), '[]'::jsonb),
    'cron_recent_runs', COALESCE((SELECT jsonb_agg(jsonb_build_object('jobid', jobid, 'status', status, 'return_message', left(COALESCE(return_message, ''), 260), 'start_time', start_time, 'end_time', end_time)) FROM (SELECT * FROM cron.job_run_details WHERE jobid IN (SELECT jobid FROM cron.job WHERE jobname ILIKE '%limit%') ORDER BY start_time DESC LIMIT 20) r), '[]'::jsonb),
    'http_recent', COALESCE((SELECT jsonb_agg(jsonb_build_object('status_code', status_code, 'created', created, 'timed_out', timed_out, 'error_msg', error_msg, 'content', left(COALESCE(content, ''), 240))) FROM (SELECT * FROM net._http_response ORDER BY created DESC LIMIT 20) h), '[]'::jsonb),
    'orders', (SELECT jsonb_build_object('active', count(*) FILTER (WHERE status IN ('pending','open','triggered','executing')), 'pending', count(*) FILTER (WHERE status='pending'), 'open', count(*) FILTER (WHERE status='open'), 'executing', count(*) FILTER (WHERE status='executing'), 'failed', count(*) FILTER (WHERE status='failed'), 'filled', count(*) FILTER (WHERE status='filled'), 'last_update', max(updated_at)) FROM public.limit_orders),
    'recent_runs', COALESCE((SELECT jsonb_agg(to_jsonb(x)) FROM (SELECT id, started_at, finished_at, source, force, indian_market_open, us_market_open, pending_count, triggered_count, filled_count, failed_count, skipped_count, error_count, status, error FROM public.order_execution_runs ORDER BY started_at DESC LIMIT 10) x), '[]'::jsonb),
    'duplicate_tokens', COALESCE((SELECT jsonb_agg(jsonb_build_object('token_prefix', left(token, 12), 'users', users, 'platforms', platforms, 'last_seen', last_seen)) FROM (SELECT token, count(distinct user_id) users, array_agg(distinct platform) platforms, max(last_seen_at) last_seen FROM public.device_tokens GROUP BY token HAVING count(distinct user_id) > 1 ORDER BY users DESC LIMIT 20) d), '[]'::jsonb),
    'token_mappings', COALESCE((SELECT jsonb_agg(jsonb_build_object('user_id', user_id, 'platform', platform, 'token_prefix', left(token, 12), 'last_seen_at', last_seen_at)) FROM (SELECT user_id, platform, token, last_seen_at FROM public.device_tokens ORDER BY last_seen_at DESC LIMIT 50) t), '[]'::jsonb)
  );
$function$;

REVOKE ALL ON FUNCTION public.get_order_system_diagnostics() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_order_system_diagnostics() TO authenticated, service_role;