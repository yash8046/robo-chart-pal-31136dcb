-- One cash pool for stocks, crypto and F&O. Own project only. Safe to run twice.
-- Run it before deploying the matching fno-paper, fno-check-orders, fno-settle-expiries,
-- amo-release and gtt-eval functions. The versions that are live today keep working with it.
--
-- Before: every F&O commit copied the cash and margin of the F&O account over
-- portfolio_balance. Stock and crypto trades never reached the F&O account, so the next
-- F&O trade undid their effect on the cash and dropped the locks of their orders.
--
-- Now: portfolio_balance (market 'stock') is the only place that holds cash.
--   * An F&O commit adds the change it made to that row, under the row lock.
--   * F&O functions read their cash through fno_load_account().
--   * locked_balance is always the sum of what is really reserved (pt_expected_lock).
-- No balance is changed here.

-- 1. Stop when the functions replaced below are not the ones this file was written for.
DO $guard$
DECLARE
  _f record;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.fno_paper_accounts'::regclass
              AND attname = 'net_cash' AND NOT attisdropped) THEN
    RETURN; -- applied before
  END IF;
  FOR _f IN SELECT * FROM (VALUES
    ('public.fno_sync_portfolio_balance(uuid)', 'd7a78f6f138e11c8241035605adb2f92'),
    ('public.fno_commit_account(uuid,integer,jsonb,jsonb,jsonb)', '1997191f356340d17bc9c5215b2a3486'),
    ('public.fno_commit_order_account(uuid,integer,jsonb,jsonb,jsonb,jsonb)', 'a1180f25b770dc8adb1587c5a206cc89'),
    ('public.pt_resync_locked_balance()', '4353e7babb26a06da8f1b303b82c96d1'),
    ('public.pt_release_legacy_crypto_lock(uuid,numeric)', 'f0fa6d1de7f3c6d5a69027d9918e4729'),
    ('public.admin_reset_portfolio(uuid)', '8659e6008b0091f6d88c0284cf5c5bd9')
  ) AS v(sig, source_md5)
  LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid = to_regprocedure(_f.sig) AND md5(prosrc) = _f.source_md5) THEN
      RAISE EXCEPTION '% is missing or differs from the version this migration replaces. Nothing was changed.', _f.sig;
    END IF;
  END LOOP;
END $guard$;

-- 2. What F&O has added to (or taken from) the shared cash since the last F&O reset.
--    A reset gives back exactly this amount and leaves stock and crypto cash alone.
--    The first value counts what the pool received since F&O first wrote to it
--    (unify_fno_cash_with_portfolio_balance, 4 December 2026).
DO $column$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.fno_paper_accounts'::regclass
              AND attname = 'net_cash' AND NOT attisdropped) THEN
    RETURN;
  END IF;
  ALTER TABLE public.fno_paper_accounts ADD COLUMN net_cash numeric NOT NULL DEFAULT 0;

  WITH items AS (
    SELECT a.user_id, x.p, x.closed,
      (x.p->>'openedAt')::numeric >= u.since AS paid_from_pool,
      -- Premium paid (-) or received (+) and charges when the position was opened.
      COALESCE((SELECT sum(CASE WHEN l->>'side' = 'sell' THEN 1 ELSE -1 END
                           * (l->>'entryPrice')::numeric * (l->>'lots')::numeric * (x.p->>'lotSize')::numeric)
                  FROM jsonb_array_elements(x.p->'legs') l WHERE l->>'kind' = 'option'), 0)
        - COALESCE((x.p->>'entryCharges')::numeric, 0) AS entry_cash
    FROM public.fno_paper_accounts a
    CROSS JOIN (SELECT extract(epoch FROM timestamptz '2026-12-04 23:22:06+00') * 1000 AS since) u
    CROSS JOIN LATERAL (
      SELECT h AS p, true AS closed FROM jsonb_array_elements(COALESCE(a.state->'history', '[]')) h
       WHERE (h->>'closedAt')::numeric >= u.since
      UNION ALL
      SELECT o, false FROM jsonb_array_elements(COALESCE(a.state->'positions', '[]')) o
    ) x
  ), sums AS (
    SELECT user_id, round(sum(CASE
        WHEN closed THEN (p->>'realized')::numeric - CASE WHEN paid_from_pool THEN 0 ELSE entry_cash END
        WHEN paid_from_pool THEN entry_cash
        ELSE 0 END), 2) AS net
      FROM items GROUP BY user_id
  )
  UPDATE public.fno_paper_accounts a SET net_cash = s.net FROM sums s WHERE s.user_id = a.user_id;
END $column$;

COMMENT ON COLUMN public.fno_paper_accounts.net_cash IS
  'Change F&O made to portfolio_balance since the last F&O reset. The cash itself is only in portfolio_balance.';

-- 3. Everything that is reserved in the shared pool. The only definition of the total:
--    waiting stock and crypto buys, margin of stock shorts, F&O margin and order locks.
CREATE OR REPLACE FUNCTION public.pt_expected_lock(_user_id uuid)
RETURNS numeric
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT COALESCE((SELECT sum(locked_amount) FROM public.limit_orders
                    WHERE user_id = _user_id AND side = 'buy' AND status IN ('pending','open','triggered')
                      AND COALESCE(order_category, 'limit') <> 'bracket'), 0)
       + COALESCE((SELECT sum(locked_amount) FROM public.crypto_limit_orders
                    WHERE user_id = _user_id AND status = 'pending'), 0)
       + COALESCE((SELECT sum(collateral) FROM public.paper_positions
                    WHERE user_id = _user_id AND market = 'stock' AND side = 'short'), 0)
       + COALESCE((SELECT (state->>'blocked')::numeric FROM public.fno_paper_accounts
                    WHERE user_id = _user_id), 0);
$function$;

-- 4. The F&O account as F&O functions must read it: "cash" is the shared cash without
--    what other markets have reserved. One statement, so cash and version belong together.
CREATE OR REPLACE FUNCTION public.fno_load_account(_user_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT jsonb_build_object(
    'state', jsonb_set(a.state, '{cash}', to_jsonb(round(
      COALESCE(b.balance, a.initial_cash) - public.pt_expected_lock(a.user_id)
        + COALESCE((a.state->>'blocked')::numeric, 0), 2))),
    'version', a.version, 'initial_cash', a.initial_cash, 'net_cash', a.net_cash)
  FROM public.fno_paper_accounts a
  LEFT JOIN public.portfolio_balance b ON b.user_id = a.user_id AND b.market = 'stock'
  WHERE a.user_id = _user_id;
$function$;

-- 5. The commit. _base_cash is the cash the caller calculated with; older functions do not
--    send it and calculate with the cash of the stored state.
DROP FUNCTION IF EXISTS public.fno_commit_order_account(uuid, integer, jsonb, jsonb, jsonb, jsonb);
DROP FUNCTION IF EXISTS public.fno_commit_account(uuid, integer, jsonb, jsonb, jsonb);

CREATE OR REPLACE FUNCTION public.fno_commit_account(_user_id uuid, _expected_version integer, _state jsonb, _orders jsonb DEFAULT '[]'::jsonb, _trades jsonb DEFAULT '[]'::jsonb, _base_cash numeric DEFAULT NULL)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  _v integer;
  _bal public.portfolio_balance%ROWTYPE;
  _old public.fno_paper_accounts%ROWTYPE;
  _blocked_before numeric;
  _blocked_after numeric := COALESCE((_state->>'blocked')::numeric, 0);
  _base numeric;
  _change numeric;
  _cash numeric;
BEGIN
  -- The cash row is locked first, like in pt_market_buy and pt_market_sell, so trades of
  -- one user wait for each other and cannot block each other for good.
  SELECT * INTO _bal FROM public.portfolio_balance WHERE user_id = _user_id AND market = 'stock' FOR UPDATE;
  IF NOT FOUND THEN
    INSERT INTO public.portfolio_balance (user_id, market, balance, initial_balance, locked_balance, currency)
    SELECT a.user_id, 'stock', a.initial_cash, a.initial_cash, 0, 'INR'
      FROM public.fno_paper_accounts a WHERE a.user_id = _user_id
    ON CONFLICT (user_id, market) DO NOTHING;
    SELECT * INTO _bal FROM public.portfolio_balance WHERE user_id = _user_id AND market = 'stock' FOR UPDATE;
  END IF;

  SELECT * INTO _old FROM public.fno_paper_accounts
   WHERE user_id = _user_id AND version = _expected_version FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;

  _blocked_before := COALESCE((_old.state->>'blocked')::numeric, 0);
  _base := COALESCE(_base_cash, (_old.state->>'cash')::numeric, 0);
  _change := round(COALESCE((_state->>'cash')::numeric, _base) - _base, 2);
  _cash := _bal.balance - public.pt_expected_lock(_user_id) + _blocked_before;

  -- A stock or crypto trade used the money after the caller had read it. Answer "changed",
  -- so the caller reads again. Closing a position is never refused for this reason when
  -- it frees money, and a second try with fresh figures always gets through.
  IF abs(_cash - _base) >= 0.01
     AND _cash + _change - _blocked_after < 0
     AND _change - (_blocked_after - _blocked_before) < 0 THEN
    RETURN NULL;
  END IF;

  -- "cash" in the state is a copy for older functions. Nothing may treat it as the balance.
  UPDATE public.fno_paper_accounts
     SET state = jsonb_set(_state, '{cash}', to_jsonb(round(_cash + _change, 2))),
         net_cash = net_cash + _change, version = version + 1, updated_at = now()
   WHERE user_id = _user_id RETURNING version INTO _v;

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

  UPDATE public.portfolio_balance
     SET balance = balance + _change, locked_balance = public.pt_expected_lock(_user_id), updated_at = now()
   WHERE id = _bal.id;

  RETURN _v;
END;
$function$;

CREATE OR REPLACE FUNCTION public.fno_commit_order_account(_user_id uuid, _expected_version integer, _state jsonb, _orders jsonb, _trades jsonb, _events jsonb, _base_cash numeric DEFAULT NULL)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v integer; e jsonb; o jsonb; exec_id uuid;
BEGIN
 v:=public.fno_commit_account(_user_id,_expected_version,_state,_orders,_trades,_base_cash);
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

-- 6. The function that copied one account over the other. Nothing calls it any more.
DROP FUNCTION IF EXISTS public.fno_sync_portfolio_balance(uuid);

-- 7. Three functions had their own idea of what is reserved and forgot F&O margin and shorts.
--    The app calls this one while loading, so it kept removing the F&O margin.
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
  _expected := public.pt_expected_lock(_uid);
  IF abs(COALESCE(_bal.locked_balance,0) - _expected) > 0.01 THEN
    UPDATE public.portfolio_balance SET locked_balance = _expected, updated_at = now() WHERE id = _bal.id RETURNING * INTO _bal;
  END IF;
  RETURN jsonb_build_object('result','success','balance',_bal.balance,'locked_balance',_bal.locked_balance);
END $function$;

CREATE OR REPLACE FUNCTION public.pt_release_legacy_crypto_lock(_user_id uuid, _claimed numeric)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _bal public.portfolio_balance%ROWTYPE; _release numeric;
BEGIN
  IF auth.role() <> 'service_role' THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  SELECT * INTO _bal FROM public.portfolio_balance WHERE user_id = _user_id AND market = 'stock' FOR UPDATE;
  IF NOT FOUND OR _claimed IS NULL OR _claimed <= 0 THEN RETURN jsonb_build_object('result','success','released',0); END IF;
  _release := LEAST(_claimed, GREATEST(COALESCE(_bal.locked_balance,0) - public.pt_expected_lock(_user_id), 0));
  IF _release > 0 THEN
    -- Legacy crypto holds deducted the amount from balance AND added it to locked_balance.
    UPDATE public.portfolio_balance SET balance = balance + _release, locked_balance = locked_balance - _release, updated_at = now()
    WHERE id = _bal.id;
  END IF;
  RETURN jsonb_build_object('result','success','released',_release);
END $function$;

-- The admin panel promises that F&O practice is not touched. So its margin stays reserved,
-- and what F&O earned or lost stays in the cash until the user resets F&O.
CREATE OR REPLACE FUNCTION public.admin_reset_portfolio(_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  trades_count int; positions_count int; orders_count int;
BEGIN
  PERFORM public.assert_permission('portfolio.reset');
  PERFORM 1 FROM public.portfolio_balance WHERE user_id = _user_id FOR UPDATE;

  SELECT count(*) INTO trades_count FROM public.paper_trades WHERE user_id = _user_id;
  SELECT count(*) INTO positions_count FROM public.paper_positions WHERE user_id = _user_id;
  SELECT (SELECT count(*) FROM public.limit_orders WHERE user_id = _user_id)
       + (SELECT count(*) FROM public.crypto_limit_orders WHERE user_id = _user_id) INTO orders_count;
  DELETE FROM public.crypto_limit_orders WHERE user_id = _user_id;
  DELETE FROM public.gtt_orders WHERE user_id = _user_id;

  DELETE FROM public.paper_trades WHERE user_id = _user_id;
  DELETE FROM public.paper_positions WHERE user_id = _user_id;
  DELETE FROM public.limit_orders WHERE user_id = _user_id;

  UPDATE public.portfolio_balance
     SET balance = initial_balance + COALESCE((SELECT net_cash FROM public.fno_paper_accounts WHERE user_id = _user_id), 0),
         locked_balance = public.pt_expected_lock(_user_id), updated_at = now()
   WHERE user_id = _user_id;

  PERFORM public.write_admin_audit('reset_portfolio', 'user', _user_id::text,
    jsonb_build_object('trades_deleted', trades_count, 'positions_deleted', positions_count, 'orders_deleted', orders_count));
  RETURN jsonb_build_object('ok', true, 'trades_deleted', trades_count, 'positions_deleted', positions_count, 'orders_deleted', orders_count);
END;
$function$;

-- 8. Rights. The functions replaced in step 7 keep the ones they have.
REVOKE ALL ON FUNCTION
  public.pt_expected_lock(uuid),
  public.fno_load_account(uuid),
  public.fno_commit_account(uuid, integer, jsonb, jsonb, jsonb, numeric),
  public.fno_commit_order_account(uuid, integer, jsonb, jsonb, jsonb, jsonb, numeric)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION
  public.pt_expected_lock(uuid),
  public.fno_load_account(uuid),
  public.fno_commit_account(uuid, integer, jsonb, jsonb, jsonb, numeric),
  public.fno_commit_order_account(uuid, integer, jsonb, jsonb, jsonb, jsonb, numeric)
TO service_role;

NOTIFY pgrst, 'reload schema';
