-- Fix migrate_local_trading_data — the idempotency check used to error
-- with "operator does not exist: boolean = integer" on every call,
-- making upgrade sync (PR 6) completely broken. user_migrations
-- stayed at 0 rows in prod because every invocation 500'd before
-- inserting anything.
--
-- Root cause:
--   _dup boolean;
--   GET DIAGNOSTICS _dup = ROW_COUNT;         -- int cast to boolean (0/1)
--   IF _dup = false OR _dup = 0 THEN ...      -- "boolean = integer" errors
--
-- Fix: drop the integer comparison; `IF NOT _dup THEN` is enough.
-- Function body otherwise identical to the one applied in
-- 20261215170000_upgrade_sync_migrate_local_data.sql.
CREATE OR REPLACE FUNCTION public.migrate_local_trading_data(
  _user_id uuid, _migration_key text, _balance jsonb, _positions jsonb,
  _trades jsonb, _watchlist jsonb
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  _dup boolean;
  _positions_new int := 0;
  _trades_new int := 0;
  _watchlist_upserts int := 0;
  _local_cash numeric;
  _current_cash numeric;
  _p jsonb; _t jsonb; _w jsonb;
BEGIN
  IF auth.role() <> 'service_role' THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  IF _user_id IS NULL OR _migration_key IS NULL OR length(_migration_key) < 8 THEN
    RETURN jsonb_build_object('error','invalid_input');
  END IF;

  INSERT INTO public.user_migrations (user_id, migration_key)
  VALUES (_user_id, _migration_key)
  ON CONFLICT (user_id, migration_key) DO NOTHING;
  GET DIAGNOSTICS _dup = ROW_COUNT;
  IF NOT _dup THEN
    RETURN jsonb_build_object('result','duplicate','migration_key',_migration_key);
  END IF;

  IF _positions IS NOT NULL AND jsonb_typeof(_positions) = 'array' THEN
    FOR _p IN SELECT * FROM jsonb_array_elements(_positions) LOOP
      IF NOT EXISTS (SELECT 1 FROM public.paper_positions WHERE id = (_p->>'id')::uuid) THEN
        INSERT INTO public.paper_positions (
          id, user_id, market, symbol, side, entry_price, quantity,
          current_price, total_buy_charges, currency,
          collateral, borrowed_notional, margin_settings, unpledge_remaining,
          created_at
        ) VALUES (
          (_p->>'id')::uuid, _user_id, _p->>'market', _p->>'symbol', _p->>'side',
          (_p->>'entry_price')::numeric, (_p->>'quantity')::numeric,
          (_p->>'current_price')::numeric, COALESCE((_p->>'total_buy_charges')::numeric, 0),
          COALESCE(_p->>'currency', 'INR'),
          COALESCE((_p->>'collateral')::numeric, 0),
          COALESCE((_p->>'borrowed_notional')::numeric, 0),
          COALESCE((_p->'margin_settings'), NULL),
          COALESCE((_p->>'unpledge_remaining')::numeric, 0),
          COALESCE((_p->>'created_at')::timestamptz, now())
        );
        _positions_new := _positions_new + 1;
      END IF;
    END LOOP;
  END IF;

  IF _trades IS NOT NULL AND jsonb_typeof(_trades) = 'array' THEN
    FOR _t IN SELECT * FROM jsonb_array_elements(_trades) LOOP
      IF NOT EXISTS (SELECT 1 FROM public.paper_trades WHERE id = (_t->>'id')::uuid) THEN
        INSERT INTO public.paper_trades (
          id, user_id, symbol, side, price, quantity, total, charges,
          charges_breakdown, net_amount, mode, market, currency, pnl, created_at
        ) VALUES (
          (_t->>'id')::uuid, _user_id, _t->>'symbol', _t->>'side',
          (_t->>'price')::numeric, (_t->>'quantity')::numeric,
          (_t->>'total')::numeric, COALESCE((_t->>'charges')::numeric, 0),
          COALESCE((_t->'charges_breakdown'), '{}'::jsonb),
          COALESCE((_t->>'net_amount')::numeric, 0),
          COALESCE(_t->>'mode', 'regular'),
          COALESCE(_t->>'market', 'stock'),
          COALESCE(_t->>'currency', 'INR'),
          NULLIF((_t->>'pnl')::text, '')::numeric,
          COALESCE((_t->>'executed_at')::timestamptz, now())
        );
        _trades_new := _trades_new + 1;
      END IF;
    END LOOP;
  END IF;

  IF _watchlist IS NOT NULL AND jsonb_typeof(_watchlist) = 'array' THEN
    FOR _w IN SELECT * FROM jsonb_array_elements(_watchlist) LOOP
      INSERT INTO public.user_watchlist (user_id, symbol, added_at)
      VALUES (_user_id, _w->>'symbol', COALESCE((_w->>'added_at')::timestamptz, now()))
      ON CONFLICT (user_id, symbol) DO NOTHING;
      _watchlist_upserts := _watchlist_upserts + 1;
    END LOOP;
  END IF;

  IF _balance IS NOT NULL AND jsonb_typeof(_balance) = 'object' THEN
    _local_cash := (_balance->>'balance')::numeric;
    SELECT balance INTO _current_cash
      FROM public.portfolio_balance WHERE user_id = _user_id AND market = 'stock';
    IF _current_cash IS NULL THEN
      INSERT INTO public.portfolio_balance (user_id, market, balance, locked_balance, initial_balance)
      VALUES (_user_id, 'stock', COALESCE(_local_cash, 100000),
              COALESCE((_balance->>'locked_balance')::numeric, 0),
              COALESCE((_balance->>'initial_balance')::numeric, _local_cash, 100000))
      ON CONFLICT (user_id, market) DO NOTHING;
    ELSIF _local_cash IS NOT NULL AND _local_cash > _current_cash THEN
      UPDATE public.portfolio_balance
         SET balance = _local_cash,
             locked_balance = GREATEST(locked_balance, COALESCE((_balance->>'locked_balance')::numeric, 0)),
             updated_at = now()
       WHERE user_id = _user_id AND market = 'stock';
    END IF;
  END IF;

  UPDATE public.user_migrations
     SET payload_stats = jsonb_build_object(
       'positions_new', _positions_new,
       'trades_new', _trades_new,
       'watchlist_upserts', _watchlist_upserts
     )
   WHERE user_id = _user_id AND migration_key = _migration_key;

  RETURN jsonb_build_object(
    'result', 'success', 'migration_key', _migration_key,
    'positions_new', _positions_new, 'trades_new', _trades_new,
    'watchlist_upserts', _watchlist_upserts
  );
END $function$;
