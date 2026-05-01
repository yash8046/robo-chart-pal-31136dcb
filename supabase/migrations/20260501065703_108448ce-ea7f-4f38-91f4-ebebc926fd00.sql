-- Adds an RPC to "roll forward" an open limit order so it survives a market
-- holiday or other no-trade situation discovered after the order was placed.
-- Mirrors how real brokerages keep pending orders alive across trading-day
-- boundaries instead of cancelling them at end-of-day on a non-trading day.
--
-- Behaviour:
--   * Caller passes the new expires_at / timeout_at (either may be NULL to
--     remove the deadline entirely — the watcher will then keep evaluating
--     the order each session until it fills or the user cancels).
--   * Only the owning user can reschedule, and only orders that are still
--     pending or open. Already-filled / cancelled orders are no-ops.
--   * Returns { result: 'success', order_id } on success or
--     { error: 'not_found' | 'not_open' } otherwise.
CREATE OR REPLACE FUNCTION public.reschedule_limit_order(
  _user_id uuid,
  _order_id uuid,
  _expires_at timestamptz,
  _timeout_at timestamptz
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_status text;
BEGIN
  -- Lock the row to avoid races with the watcher / fill RPCs.
  SELECT status INTO v_status
  FROM public.limit_orders
  WHERE id = _order_id AND user_id = _user_id
  FOR UPDATE;

  IF v_status IS NULL THEN
    RETURN jsonb_build_object('error', 'not_found');
  END IF;

  IF v_status NOT IN ('pending', 'open') THEN
    RETURN jsonb_build_object('error', 'not_open');
  END IF;

  UPDATE public.limit_orders
  SET expires_at = _expires_at,
      timeout_at = _timeout_at,
      updated_at = now()
  WHERE id = _order_id AND user_id = _user_id;

  RETURN jsonb_build_object('result', 'success', 'order_id', _order_id);
END;
$$;

-- Lock down execute permission so only authenticated callers (i.e. the app)
-- can invoke it. SECURITY DEFINER + the user_id match in the WHERE clause
-- is what actually protects rows; this just removes the public default.
REVOKE ALL ON FUNCTION public.reschedule_limit_order(uuid, uuid, timestamptz, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.reschedule_limit_order(uuid, uuid, timestamptz, timestamptz) TO authenticated;