-- Moves on-device paper trades to the cloud account (called by migrate-local-data).
-- Replaces the version in 20261215190000, which set cash to the higher of the two
-- balances: a user who had bought shares on the device got the shares and the money.
-- Now the change in cash since the start is added to the cloud balance.
--
-- Works whether or not the two earlier migrations were applied. Safe to run twice.

CREATE TABLE IF NOT EXISTS public.user_migrations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  migration_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  payload_stats jsonb NOT NULL DEFAULT '{}'::jsonb,
  UNIQUE (user_id, migration_key)
);
ALTER TABLE public.user_migrations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.user_migrations FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.user_migrations TO service_role;

CREATE OR REPLACE FUNCTION public.migrate_local_trading_data(
  _user_id uuid, _migration_key text, _balance jsonb, _positions jsonb, _trades jsonb, _watchlist jsonb
) RETURNS jsonb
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

REVOKE ALL ON FUNCTION public.migrate_local_trading_data(uuid, text, jsonb, jsonb, jsonb, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.migrate_local_trading_data(uuid, text, jsonb, jsonb, jsonb, jsonb) TO service_role;
