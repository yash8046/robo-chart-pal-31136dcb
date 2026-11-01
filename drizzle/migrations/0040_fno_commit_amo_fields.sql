-- Carries AMO fields through the atomic order commit and marks parked AMOs cancelled when their order is cancelled.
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
         NULLIF(t->>'settle_spot','')::numeric, COALESCE((t->>'charges')::numeric, 0), (t->>'realized')::numeric, t->'reason',
         NULLIF(t->>'opened_at','')::timestamptz, (t->>'closed_at')::timestamptz
    FROM jsonb_array_elements(_trades) t
  ON CONFLICT (position_id) DO NOTHING;
  RETURN _v;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.fno_commit_account(uuid, integer, jsonb, jsonb, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fno_commit_account(uuid, integer, jsonb, jsonb, jsonb) TO service_role;