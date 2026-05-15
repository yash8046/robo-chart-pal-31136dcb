
CREATE OR REPLACE FUNCTION public.admin_set_plan(_user_id uuid, _plan text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_monthly integer;
  v_bonus_default integer := 0;
  v_cycle_end timestamptz;
BEGIN
  IF NOT public.is_admin(auth.uid()) THEN RAISE EXCEPTION 'forbidden'; END IF;
  IF _plan NOT IN ('starter','starter_plus','trader','pro') THEN
    RAISE EXCEPTION 'invalid_plan';
  END IF;

  v_monthly := CASE _plan
    WHEN 'starter' THEN 0
    WHEN 'starter_plus' THEN 20
    WHEN 'trader' THEN 100
    WHEN 'pro' THEN 500
  END;

  v_cycle_end := CASE WHEN _plan = 'starter' THEN NULL ELSE now() + interval '30 days' END;

  INSERT INTO public.user_subscriptions (user_id, plan, monthly_credits, monthly_credits_used, billing_cycle_start, billing_cycle_end)
  VALUES (_user_id, _plan, v_monthly, 0, now(), v_cycle_end)
  ON CONFLICT (user_id) DO UPDATE SET
    plan = EXCLUDED.plan,
    monthly_credits = EXCLUDED.monthly_credits,
    monthly_credits_used = 0,
    billing_cycle_start = now(),
    billing_cycle_end = EXCLUDED.billing_cycle_end,
    subscription_cancel_at_cycle_end = false,
    updated_at = now();

  PERFORM public.write_admin_audit('set_plan', 'user', _user_id::text,
    jsonb_build_object('plan', _plan, 'monthly_credits', v_monthly));

  RETURN jsonb_build_object('ok', true, 'plan', _plan, 'monthly_credits', v_monthly);
END;
$function$;
