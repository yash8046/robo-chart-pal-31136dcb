-- PR 2 · Strip the in-cycle daily top-up from ensure_credit_balance.
--
-- Previously, every call to ensure_credit_balance() reset paid users'
-- daily_credits to 5 on each new IST day. That was the "5 free daily
-- credits from any subscription" top-up the user wants gone — monthly
-- credits are now the only recurring grant for all plans.
--
-- What changes:
--   - _plan_daily is 0 for every plan (not 5 for paid plans).
--   - The daily_credits update still runs but writes 0, so any leftover
--     daily_credits from before the sunset get zeroed on next ensure.
--     Keeps the function idempotent and the bake-period drop-column
--     migration safe to apply later.
--   - Monthly grant logic + verified-renewal ledger entry are UNCHANGED.
--   - admin_set_credits still accepts a _daily arg so manual admin
--     grants can continue; only the automatic refill is retired.
--
-- The daily_credits COLUMN stays for backward compat. A follow-up
-- migration drops it once no readers remain.

CREATE OR REPLACE FUNCTION public.ensure_credit_balance(_user_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  _month_key text;
  _sub record; _plan_monthly int; _plan_daily int; _daily_plan text;
  _prev_key text; _prev_credits int;
  _cycle_start timestamptz; _cycle_end timestamptz;
  _ent_start timestamptz; _ent_end timestamptz;
  _ent_source text; _store_end timestamptz;
BEGIN
  INSERT INTO public.user_credit_balances (user_id, bonus_credits, bonus_expires_at, daily_credits, daily_credit_date)
  VALUES (_user_id, 10, now()+interval '30 days', 0, _today)
  ON CONFLICT (user_id) DO NOTHING;

  SELECT plan, billing_cycle_start, billing_cycle_end, monthly_credits, monthly_credits_used
    INTO _sub FROM public.user_subscriptions WHERE user_id=_user_id LIMIT 1;

  _daily_plan := public.effective_paid_plan(_user_id);

  -- Daily top-up retired; monthly grant below is the only recurring
  -- credit refill. Still zero the daily bucket on each ensure so any
  -- leftover from before the sunset decays cleanly.
  _plan_daily := 0;

  UPDATE public.user_credit_balances
     SET daily_credits=_plan_daily, daily_credit_date=_today, updated_at=now()
   WHERE user_id=_user_id
     AND (daily_credit_date IS DISTINCT FROM _today OR daily_credits > _plan_daily);

  _plan_monthly := CASE _daily_plan
    WHEN 'starter_plus' THEN 20 WHEN 'trader' THEN 100 WHEN 'pro' THEN 250 ELSE 0 END;

  SELECT e.current_period_start, e.current_period_end, e.source
    INTO _ent_start, _ent_end, _ent_source
    FROM public.user_entitlements e
   WHERE e.user_id = _user_id AND e.status = 'active'
   ORDER BY e.updated_at DESC LIMIT 1;

  _cycle_start := _sub.billing_cycle_start;
  _cycle_end := _sub.billing_cycle_end;

  IF _cycle_start IS NULL OR (_cycle_end IS NOT NULL AND _cycle_end <= now()) THEN
    IF _ent_start IS NOT NULL AND (_ent_end IS NULL OR _ent_end > now()) THEN
      _cycle_start := _ent_start;
      _cycle_end := _ent_end;
    END IF;
  END IF;

  IF _ent_source = 'google_play' THEN
    SELECT MAX(g.expires_at) INTO _store_end
      FROM public.google_play_purchases g
     WHERE g.user_id = _user_id AND g.product_type = 'subs'
       AND g.verified_at IS NOT NULL AND g.expires_at IS NOT NULL
       AND g.purchase_state NOT IN ('pending_verification','credited_pending_verification','on_hold','expired','revoked','processing_error','credit_grant_failed');
    IF _store_end IS NULL OR _store_end <= now() THEN
      _plan_monthly := 0;
    ELSE
      _cycle_end := LEAST(COALESCE(_cycle_end, _store_end), _store_end);
    END IF;
  END IF;

  IF _plan_monthly > 0
     AND _cycle_start IS NOT NULL
     AND _cycle_start <= now()
     AND (_cycle_end IS NULL OR _cycle_end > now()) THEN

    _month_key := public.cycle_period_key(_cycle_start);

    SELECT monthly_period_key, monthly_credits
      INTO _prev_key, _prev_credits
      FROM public.user_credit_balances WHERE user_id=_user_id;

    IF _prev_key IS NULL OR _month_key > _prev_key THEN
      UPDATE public.user_credit_balances
         SET monthly_credits=_plan_monthly, monthly_period_key=_month_key, updated_at=now()
       WHERE user_id=_user_id;

      PERFORM set_config('app.system_downgrade','on', true);
      UPDATE public.user_subscriptions
         SET monthly_credits=_plan_monthly, monthly_credits_used=0, updated_at=now()
       WHERE user_id=_user_id;
      PERFORM set_config('app.system_downgrade','off', true);

      INSERT INTO public.credit_refill_audit(
        user_id, plan, previous_month_key, new_month_key,
        monthly_credits_before, monthly_credits_after, reason,
        billing_cycle_start, billing_cycle_end)
      VALUES (
        _user_id, _daily_plan, _prev_key, _month_key,
        _prev_credits, _plan_monthly,
        CASE
          WHEN _prev_key IS NULL THEN 'initial_grant'
          WHEN split_part(_prev_key, '#', 1) = split_part(_month_key, '#', 1) THEN 'anniversary_rollover'
          ELSE 'verified_renewal'
        END,
        _cycle_start, _cycle_end);

      INSERT INTO public.credit_ledger (
        user_id, delta, bucket, kind, source, reference_id, idempotency_key, metadata, balance_after
      )
      SELECT _user_id, _plan_monthly, 'monthly', 'grant', 'monthly_subscription_refill',
             'monthly-refill:' || _month_key,
             'monthly-refill:' || _month_key,
             jsonb_build_object('period_key', _month_key, 'plan', _daily_plan),
             b.daily_credits + b.monthly_credits + b.topup_credits
               + CASE WHEN b.bonus_expires_at > now() THEN b.bonus_credits ELSE 0 END
        FROM public.user_credit_balances b
       WHERE b.user_id = _user_id
      ON CONFLICT (user_id, idempotency_key) DO NOTHING;
    ELSIF _prev_key IS DISTINCT FROM _month_key THEN
      UPDATE public.user_credit_balances
         SET monthly_period_key=_month_key, updated_at=now()
       WHERE user_id=_user_id;
    END IF;
  END IF;
END;
$function$;
