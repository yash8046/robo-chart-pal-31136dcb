-- 1) Onboarding zero-trust gate
CREATE OR REPLACE FUNCTION public.enforce_onboarding_profile_completeness()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.onboarding_completed = true
     AND (OLD.onboarding_completed IS DISTINCT FROM true)
  THEN
    IF COALESCE(NULLIF(btrim(NEW.full_name), ''), NULL) IS NULL
       OR COALESCE(NULLIF(btrim(NEW.gender), ''), NULL) IS NULL
       OR COALESCE(NULLIF(btrim(NEW.contact_number), ''), NULL) IS NULL
       OR COALESCE(NULLIF(btrim(NEW.country), ''), NULL) IS NULL
       OR NEW.age IS NULL
       OR NEW.age < 1
       OR NEW.age > 120
       OR length(regexp_replace(COALESCE(NEW.contact_number, ''), '\D', '', 'g')) < 10
    THEN
      RAISE EXCEPTION 'onboarding_incomplete: full_name, gender, contact_number(>=10 digits), country and age are all required'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_onboarding_profile_completeness ON public.profiles;
CREATE TRIGGER trg_enforce_onboarding_profile_completeness
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.enforce_onboarding_profile_completeness();

-- 5) Fix legacy credit sync triggers (credit_ledger requires kind + idempotency_key)
CREATE OR REPLACE FUNCTION public.sync_user_credits_to_balance()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  _current integer;
  _delta integer;
BEGIN
  IF current_setting('app.skip_legacy_sync', true) = 'on' THEN
    RETURN NEW;
  END IF;
  PERFORM public.ensure_credit_balance(NEW.user_id);
  SELECT (daily_credits + monthly_credits +
          CASE WHEN bonus_expires_at IS NULL OR bonus_expires_at > now() THEN bonus_credits ELSE 0 END
          + topup_credits)
    INTO _current
  FROM public.user_credit_balances WHERE user_id = NEW.user_id;

  IF NEW.credits > COALESCE(_current, 0) THEN
    _delta := NEW.credits - COALESCE(_current, 0);
    UPDATE public.user_credit_balances
    SET topup_credits = topup_credits + _delta,
        updated_at = now()
    WHERE user_id = NEW.user_id;

    INSERT INTO public.credit_ledger
      (user_id, delta, bucket, kind, source, reference_id, idempotency_key, balance_after, metadata)
    VALUES
      (NEW.user_id, _delta, 'topup', 'grant', 'legacy_user_credits_sync', NULL,
       'legacy_uc_sync:' || NEW.user_id::text || ':' || extract(epoch from clock_timestamp())::text,
       NEW.credits,
       jsonb_build_object('reason', 'reverse_sync_from_user_credits'));
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.sync_user_subscriptions_bonus_to_balance()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  _active_bonus integer;
  _delta integer;
BEGIN
  IF current_setting('app.skip_legacy_sync', true) = 'on' THEN
    RETURN NEW;
  END IF;
  IF COALESCE(NEW.bonus_credits, 0) = COALESCE(OLD.bonus_credits, 0) THEN
    RETURN NEW;
  END IF;
  PERFORM public.ensure_credit_balance(NEW.user_id);

  SELECT CASE WHEN bonus_expires_at IS NULL OR bonus_expires_at > now() THEN bonus_credits ELSE 0 END
    INTO _active_bonus
  FROM public.user_credit_balances WHERE user_id = NEW.user_id;

  IF COALESCE(NEW.bonus_credits, 0) > COALESCE(_active_bonus, 0) THEN
    _delta := COALESCE(NEW.bonus_credits, 0) - COALESCE(_active_bonus, 0);
    UPDATE public.user_credit_balances
    SET bonus_credits = COALESCE(NEW.bonus_credits, 0),
        bonus_expires_at = COALESCE(NEW.bonus_credits_expiry, now() + interval '365 days'),
        updated_at = now()
    WHERE user_id = NEW.user_id;

    INSERT INTO public.credit_ledger
      (user_id, delta, bucket, kind, source, reference_id, idempotency_key, balance_after, metadata)
    VALUES
      (NEW.user_id, _delta, 'bonus', 'grant', 'legacy_subscription_sync', NULL,
       'legacy_sub_sync:' || NEW.user_id::text || ':' || extract(epoch from clock_timestamp())::text,
       COALESCE(NEW.bonus_credits, 0),
       jsonb_build_object('reason', 'reverse_sync_from_user_subscriptions'));
  END IF;
  RETURN NEW;
END;
$$;

-- 4a) Mark yuvraj as tester; backfill his purchases/subs
INSERT INTO public.purchase_testers (user_id, note, added_by, created_at)
VALUES ('e4db4540-30c0-4e46-88f9-888e2749faf0', 'Owner test — exclude from revenue',
        'e4db4540-30c0-4e46-88f9-888e2749faf0', now())
ON CONFLICT (user_id) DO NOTHING;

UPDATE public.purchases
SET is_test = true
WHERE user_id = 'e4db4540-30c0-4e46-88f9-888e2749faf0'
  AND is_test = false;

UPDATE public.user_subscriptions
SET is_test = true
WHERE user_id = 'e4db4540-30c0-4e46-88f9-888e2749faf0'
  AND is_test = false;

-- 4b) Revenue summary: yearly SKUs + purchase_testers exclusion
CREATE OR REPLACE FUNCTION public.admin_revenue_summary(_include_test boolean DEFAULT false)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  result jsonb;
BEGIN
  PERFORM public.assert_permission('panel.read.revenue');

  WITH priced_purchases AS (
    SELECT
      p.*,
      COALESCE(NULLIF(p.paid_amount, 0),
        CASE p.product_id
          WHEN 'credits_25'      THEN 49::numeric
          WHEN 'credits_60'      THEN 99::numeric
          WHEN 'credits_150'     THEN 199::numeric
          WHEN 'algo_99'         THEN 99::numeric
          WHEN 'algo_299'        THEN 299::numeric
          WHEN 'algo_499'        THEN 499::numeric
          WHEN 'algo_99_yearly'  THEN 999::numeric
          WHEN 'algo_299_yearly' THEN 2999::numeric
          WHEN 'algo_499_yearly' THEN 4999::numeric
          WHEN 'base_yearly'     THEN 999::numeric
          WHEN 'pro_yearly'      THEN 2999::numeric
          WHEN 'elite_yearly'    THEN 4999::numeric
          ELSE 0::numeric
        END
      ) AS revenue_amount,
      COALESCE((p.raw_response->>'credits_added')::integer, 0) AS credits_added,
      COALESCE(p.platform,
        CASE WHEN p.raw_response->>'provider' = 'razorpay' THEN 'razorpay' ELSE 'playstore' END
      ) AS provider_norm,
      (p.is_test = true OR EXISTS (
        SELECT 1 FROM public.purchase_testers pt WHERE pt.user_id = p.user_id
      )) AS is_test_effective
    FROM public.purchases p
  ), scoped AS (
    SELECT * FROM priced_purchases
    WHERE (_include_test OR is_test_effective = false)
  ), confirmed_purchases AS (
    SELECT * FROM scoped
    WHERE status IN ('verified', 'credited')
       OR (status = 'credited_pending_verification' AND credits_added > 0)
  ), pending_purchases AS (
    SELECT * FROM scoped
    WHERE status IN ('pending_verification', 'verified_pending_credit')
       OR (status = 'credited_pending_verification' AND credits_added <= 0)
  ), test_only AS (
    SELECT revenue_amount AS amt
    FROM priced_purchases
    WHERE is_test_effective = true
  )
  SELECT jsonb_build_object(
    'include_test',    _include_test,
    'total_revenue',   COALESCE((SELECT sum(revenue_amount) FROM confirmed_purchases), 0),
    'revenue_30d',     COALESCE((SELECT sum(revenue_amount) FROM confirmed_purchases WHERE purchase_time > now() - interval '30 days'), 0),
    'revenue_7d',      COALESCE((SELECT sum(revenue_amount) FROM confirmed_purchases WHERE purchase_time > now() - interval '7 days'), 0),
    'pending_revenue', COALESCE((SELECT sum(revenue_amount) FROM pending_purchases), 0),
    'test_revenue',    COALESCE((SELECT sum(amt) FROM test_only), 0),
    'test_orders',     (SELECT count(*) FROM test_only),
    'verified_count',  (SELECT count(*) FROM scoped WHERE verified_server_side = true),
    'total_orders',    (SELECT count(*) FROM confirmed_purchases),
    'paying_users',    (SELECT count(DISTINCT user_id) FROM confirmed_purchases),
    'by_provider', (
      SELECT COALESCE(jsonb_agg(to_jsonb(pv)), '[]'::jsonb) FROM (
        SELECT provider_norm AS provider, count(*) AS orders, COALESCE(sum(revenue_amount),0) AS revenue
        FROM confirmed_purchases GROUP BY provider_norm ORDER BY revenue DESC
      ) pv
    ),
    'by_product', (
      SELECT COALESCE(jsonb_agg(to_jsonb(p)), '[]'::jsonb) FROM (
        SELECT product_id, type, count(*) AS orders, COALESCE(sum(revenue_amount),0) AS revenue
        FROM confirmed_purchases GROUP BY product_id, type ORDER BY revenue DESC LIMIT 20
      ) p
    ),
    'plans', (
      SELECT COALESCE(jsonb_agg(to_jsonb(pl)), '[]'::jsonb) FROM (
        SELECT plan, count(*) AS users,
          COALESCE(sum(CASE plan
            WHEN 'starter_plus' THEN 99::numeric
            WHEN 'trader'       THEN 299::numeric
            WHEN 'pro'          THEN 499::numeric
            WHEN 'basic'        THEN 99::numeric
            WHEN 'elite'        THEN 499::numeric
            ELSE 0::numeric END), 0) AS monthly_revenue
        FROM public.user_subscriptions us
        WHERE plan <> 'starter'
          AND (_include_test
               OR (is_test = false AND NOT EXISTS (
                    SELECT 1 FROM public.purchase_testers pt WHERE pt.user_id = us.user_id
                  )))
          AND (billing_cycle_end IS NULL OR billing_cycle_end > now())
        GROUP BY plan ORDER BY users DESC
      ) pl
    )
  ) INTO result;
  RETURN result;
END;
$$;

-- 2) Streak leaderboard added to admin_trading_leaderboards
CREATE OR REPLACE FUNCTION public.admin_trading_leaderboards()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  result jsonb;
BEGIN
  IF NOT is_admin(auth.uid()) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  WITH
  realized_per_user AS (
    SELECT pt.user_id,
      COALESCE(SUM(pt.pnl), 0) AS realized_pnl,
      COUNT(*) FILTER (WHERE pt.pnl IS NOT NULL AND pt.pnl <> 0) AS closed_trades
    FROM public.paper_trades pt
    GROUP BY pt.user_id
  ),
  realized_30d_per_user AS (
    SELECT pt.user_id, COALESCE(SUM(pt.pnl), 0) AS realized_pnl_30d
    FROM public.paper_trades pt
    WHERE pt.created_at >= now() - interval '30 days'
    GROUP BY pt.user_id
  ),
  unrealized_per_user AS (
    SELECT pp.user_id,
      COALESCE(SUM((pp.current_price - pp.entry_price) * pp.quantity), 0) AS unrealized_pnl,
      COUNT(*) AS open_positions
    FROM public.paper_positions pp
    GROUP BY pp.user_id
  ),
  active_users AS (
    SELECT pt.user_id, COUNT(*) AS trade_count
    FROM public.paper_trades pt
    WHERE pt.created_at >= now() - interval '30 days'
    GROUP BY pt.user_id
    ORDER BY trade_count DESC
    LIMIT 100
  ),
  active_users_named AS (
    SELECT au.user_id,
      au.trade_count,
      (COALESCE(r30.realized_pnl_30d, 0) + COALESCE(u.unrealized_pnl, 0)) AS pnl_30d,
      COALESCE(r30.realized_pnl_30d, 0) AS realized_pnl_30d,
      COALESCE(u.unrealized_pnl, 0) AS unrealized_pnl,
      COALESCE(u.open_positions, 0) AS open_positions,
      p.full_name, p.email
    FROM active_users au
    LEFT JOIN realized_30d_per_user r30 ON r30.user_id = au.user_id
    LEFT JOIN unrealized_per_user u ON u.user_id = au.user_id
    LEFT JOIN public.profiles p ON p.id = au.user_id
    ORDER BY au.trade_count DESC
  ),
  top_symbols AS (
    SELECT pt.symbol, pt.market, COUNT(*) AS trade_count,
      COUNT(DISTINCT pt.user_id) AS user_count,
      COALESCE(SUM(pt.quantity * pt.price), 0) AS volume_inr
    FROM public.paper_trades pt
    WHERE pt.created_at >= now() - interval '30 days'
    GROUP BY pt.symbol, pt.market
    ORDER BY trade_count DESC
    LIMIT 100
  ),
  pnl_per_user AS (
    SELECT
      COALESCE(r.user_id, u.user_id) AS user_id,
      COALESCE(r.realized_pnl, 0) + COALESCE(u.unrealized_pnl, 0) AS total_pnl,
      COALESCE(r.realized_pnl, 0) AS realized_pnl,
      COALESCE(u.unrealized_pnl, 0) AS unrealized_pnl,
      COALESCE(r.closed_trades, 0) AS closed_trades,
      COALESCE(u.open_positions, 0) AS open_positions
    FROM realized_per_user r
    FULL OUTER JOIN unrealized_per_user u ON u.user_id = r.user_id
  ),
  top_profit AS (
    SELECT pu.user_id, pu.total_pnl, pu.realized_pnl, pu.unrealized_pnl,
      pu.closed_trades, pu.open_positions, p.full_name, p.email
    FROM pnl_per_user pu LEFT JOIN public.profiles p ON p.id = pu.user_id
    WHERE pu.total_pnl > 0
    ORDER BY pu.total_pnl DESC
    LIMIT 100
  ),
  top_loss AS (
    SELECT pu.user_id, pu.total_pnl, pu.realized_pnl, pu.unrealized_pnl,
      pu.closed_trades, pu.open_positions, p.full_name, p.email
    FROM pnl_per_user pu LEFT JOIN public.profiles p ON p.id = pu.user_id
    WHERE pu.total_pnl < 0
    ORDER BY pu.total_pnl ASC
    LIMIT 100
  ),
  top_levels AS (
    SELECT ul.user_id, ul.level, ul.xp, ul.tag,
      p.full_name, p.email
    FROM public.user_levels ul
    LEFT JOIN public.profiles p ON p.id = ul.user_id
    ORDER BY ul.level DESC, ul.xp DESC
    LIMIT 100
  ),
  top_streaks AS (
    SELECT us.user_id,
      us.current_streak,
      us.longest_streak,
      us.last_login_date,
      p.full_name, p.email
    FROM public.user_streaks us
    LEFT JOIN public.profiles p ON p.id = us.user_id
    WHERE us.last_login_date >= (CURRENT_DATE - INTERVAL '1 day')
      AND us.current_streak > 0
    ORDER BY us.current_streak DESC, us.longest_streak DESC
    LIMIT 100
  ),
  recent AS (
    (
      SELECT pt.id, pt.user_id, pt.symbol, pt.side, pt.price, pt.quantity,
        pt.pnl AS realized_pnl, pt.market, pt.currency, pt.created_at,
        'filled'::text AS status, p.full_name, p.email
      FROM public.paper_trades pt
      LEFT JOIN public.profiles p ON p.id = pt.user_id
      ORDER BY pt.created_at DESC
      LIMIT 150
    )
    UNION ALL
    (
      SELECT lo.id, lo.user_id, lo.symbol, lo.side, lo.limit_price AS price, lo.quantity,
        NULL::numeric AS realized_pnl, NULL::text AS market, NULL::text AS currency,
        lo.created_at, 'queued'::text AS status, p.full_name, p.email
      FROM public.limit_orders lo
      LEFT JOIN public.profiles p ON p.id = lo.user_id
      WHERE lo.status = 'pending'
      ORDER BY lo.created_at DESC
      LIMIT 150
    )
  ),
  recent_sorted AS (
    SELECT * FROM recent ORDER BY created_at DESC LIMIT 200
  )
  SELECT jsonb_build_object(
    'most_active',  COALESCE((SELECT jsonb_agg(to_jsonb(active_users_named)) FROM active_users_named), '[]'::jsonb),
    'top_symbols',  COALESCE((SELECT jsonb_agg(to_jsonb(top_symbols)) FROM top_symbols), '[]'::jsonb),
    'top_profit',   COALESCE((SELECT jsonb_agg(to_jsonb(top_profit)) FROM top_profit), '[]'::jsonb),
    'top_loss',     COALESCE((SELECT jsonb_agg(to_jsonb(top_loss)) FROM top_loss), '[]'::jsonb),
    'top_levels',   COALESCE((SELECT jsonb_agg(to_jsonb(top_levels)) FROM top_levels), '[]'::jsonb),
    'top_streaks',  COALESCE((SELECT jsonb_agg(to_jsonb(top_streaks)) FROM top_streaks), '[]'::jsonb),
    'recent_trades',COALESCE((SELECT jsonb_agg(to_jsonb(recent_sorted)) FROM recent_sorted), '[]'::jsonb),
    'generated_at', to_jsonb(now())
  ) INTO result;
  RETURN result;
END;
$$;