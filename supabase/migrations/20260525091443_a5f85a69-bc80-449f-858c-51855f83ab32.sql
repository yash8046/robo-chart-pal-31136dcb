-- Allow the trigger to accept changes from the system downgrade path.
CREATE OR REPLACE FUNCTION public.protect_subscription_sensitive_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF auth.role() = 'service_role' THEN
    RETURN NEW;
  END IF;

  IF auth.uid() IS NOT NULL AND public.has_permission(auth.uid(), 'credits.grant') THEN
    RETURN NEW;
  END IF;

  -- System maintenance path (e.g. expire_overdue_subscriptions). Scoped per-call.
  IF current_setting('app.system_downgrade', true) = 'on' THEN
    RETURN NEW;
  END IF;

  IF NEW.plan IS DISTINCT FROM OLD.plan
     OR NEW.monthly_credits IS DISTINCT FROM OLD.monthly_credits
     OR NEW.daily_credits IS DISTINCT FROM OLD.daily_credits
     OR NEW.bonus_credits IS DISTINCT FROM OLD.bonus_credits
     OR NEW.bonus_credits_expiry IS DISTINCT FROM OLD.bonus_credits_expiry
     OR NEW.billing_cycle_start IS DISTINCT FROM OLD.billing_cycle_start
     OR NEW.billing_cycle_end IS DISTINCT FROM OLD.billing_cycle_end
  THEN
    RAISE EXCEPTION 'Not allowed to modify subscription plan or credit allowances from client';
  END IF;

  RETURN NEW;
END;
$function$;

-- Downgrade function (idempotent). Sets the scoped flag and runs the update.
CREATE OR REPLACE FUNCTION public.expire_overdue_subscriptions()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE affected int;
BEGIN
  PERFORM set_config('app.system_downgrade', 'on', true);
  WITH downgraded AS (
    UPDATE public.user_subscriptions
       SET plan = 'starter',
           monthly_credits = 0,
           monthly_credits_used = 0,
           daily_credits = 0,
           daily_credits_used = 0,
           razorpay_subscription_status = CASE
             WHEN razorpay_subscription_status IN ('active','authenticated','created') THEN 'expired'
             ELSE razorpay_subscription_status
           END,
           updated_at = now()
     WHERE plan IN ('starter_plus','trader','pro')
       AND billing_cycle_end IS NOT NULL
       AND billing_cycle_end <= now()
     RETURNING 1
  )
  SELECT count(*) INTO affected FROM downgraded;
  PERFORM set_config('app.system_downgrade', 'off', true);
  RETURN affected;
END;
$$;

-- Admin list: also compute effective plan inline so stale rows never show as paid.
CREATE OR REPLACE FUNCTION public.admin_list_users(_search text DEFAULT NULL::text, _limit integer DEFAULT 50, _offset integer DEFAULT 0)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE total_count int; rows jsonb;
BEGIN
  PERFORM public.assert_permission('panel.read.users');
  SELECT count(*) INTO total_count FROM auth.users u
    LEFT JOIN public.profiles p ON p.id = u.id
  WHERE _search IS NULL OR u.email ILIKE '%'||_search||'%' OR p.full_name ILIKE '%'||_search||'%';
  SELECT COALESCE(jsonb_agg(to_jsonb(t)),'[]'::jsonb) INTO rows FROM (
    SELECT u.id, u.email, u.created_at, u.last_sign_in_at, p.full_name, p.avatar_preset,
      COALESCE(b.user_id IS NOT NULL,false) AS is_banned, b.reason AS ban_reason,
      CASE
        WHEN s.plan IN ('starter_plus','trader','pro')
             AND s.billing_cycle_end IS NOT NULL
             AND s.billing_cycle_end <= now()
          THEN 'starter'
        ELSE COALESCE(NULLIF(s.plan, 'free'), 'starter')
      END AS plan,
      s.billing_cycle_end AS plan_expires_at,
      COALESCE(
        CASE
          WHEN s.plan IN ('starter_plus','trader','pro')
               AND s.billing_cycle_end IS NOT NULL
               AND s.billing_cycle_end <= now()
            THEN s.bonus_credits + s.purchased_credits
          ELSE s.daily_credits + s.monthly_credits + s.bonus_credits + s.purchased_credits
        END, 0
      ) AS total_credits,
      (SELECT count(*) FROM public.paper_trades pt WHERE pt.user_id = u.id) AS trade_count,
      (SELECT count(*) FROM public.paper_positions pp WHERE pp.user_id = u.id) AS open_positions
    FROM auth.users u
    LEFT JOIN public.profiles p ON p.id = u.id
    LEFT JOIN public.user_bans b ON b.user_id = u.id
    LEFT JOIN public.user_subscriptions s ON s.user_id = u.id
    WHERE _search IS NULL OR u.email ILIKE '%'||_search||'%' OR p.full_name ILIKE '%'||_search||'%'
    ORDER BY u.created_at DESC
    LIMIT least(_limit,5000) OFFSET greatest(_offset,0)
  ) t;
  RETURN jsonb_build_object('rows', rows, 'total', total_count);
END $function$;

-- Hourly cron so DB state heals itself even if no admin opens the panel.
CREATE EXTENSION IF NOT EXISTS pg_cron;

DO $$
BEGIN
  PERFORM cron.unschedule('expire-overdue-subscriptions');
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

SELECT cron.schedule(
  'expire-overdue-subscriptions',
  '7 * * * *',
  $$ SELECT public.expire_overdue_subscriptions(); $$
);

-- Run once now to clean up current stale rows.
SELECT public.expire_overdue_subscriptions();