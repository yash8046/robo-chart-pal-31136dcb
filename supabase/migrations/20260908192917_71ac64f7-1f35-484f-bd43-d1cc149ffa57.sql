
CREATE OR REPLACE FUNCTION public.allocate_daily_credits_for_all()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  _seeded integer := 0;
  _updated integer := 0;
BEGIN
  -- 1. Make sure every paying member has a balance row at all.
  WITH paid AS (
    SELECT DISTINCT u.user_id FROM (
      SELECT e.user_id FROM public.user_entitlements e
        WHERE e.status = 'active' AND e.plan IS DISTINCT FROM 'starter'
      UNION
      SELECT s.user_id FROM public.user_subscriptions s
        WHERE s.plan IS DISTINCT FROM 'starter'
          AND (s.billing_cycle_end IS NULL OR s.billing_cycle_end > now())
    ) u
  ), ins AS (
    INSERT INTO public.user_credit_balances (user_id, daily_credits, daily_credit_date)
    SELECT p.user_id, 0, NULL FROM paid p
    ON CONFLICT (user_id) DO NOTHING
    RETURNING 1
  )
  SELECT count(*) INTO _seeded FROM ins;

  -- 2. Refill today's daily allowance for anyone whose effective plan is paid.
  WITH due AS (
    SELECT b.user_id,
           CASE public.effective_paid_plan(b.user_id)
             WHEN 'starter_plus' THEN 5
             WHEN 'trader'       THEN 5
             WHEN 'pro'          THEN 5
             ELSE 0
           END AS amount
      FROM public.user_credit_balances b
     WHERE b.daily_credit_date IS DISTINCT FROM _today
  ), upd AS (
    UPDATE public.user_credit_balances b
       SET daily_credits = d.amount,
           daily_credit_date = _today,
           updated_at = now()
      FROM due d
     WHERE b.user_id = d.user_id
       AND d.amount > 0
    RETURNING 1
  )
  SELECT count(*) INTO _updated FROM upd;

  RETURN jsonb_build_object('date', _today, 'balances_created', _seeded, 'users_refilled', _updated);
END;
$$;

REVOKE ALL ON FUNCTION public.allocate_daily_credits_for_all() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.allocate_daily_credits_for_all() TO service_role;
