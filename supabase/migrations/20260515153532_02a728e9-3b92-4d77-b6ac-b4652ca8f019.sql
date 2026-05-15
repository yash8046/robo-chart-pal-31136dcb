
ALTER TABLE public.purchases
  ADD COLUMN IF NOT EXISTS environment text NOT NULL DEFAULT 'production',
  ADD COLUMN IF NOT EXISTS purchase_type text NOT NULL DEFAULT 'real',
  ADD COLUMN IF NOT EXISTS is_test boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS verified_server_side boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS platform text,
  ADD COLUMN IF NOT EXISTS raw_provider_response jsonb;

ALTER TABLE public.purchases
  DROP CONSTRAINT IF EXISTS purchases_environment_check,
  ADD CONSTRAINT purchases_environment_check CHECK (environment IN ('test','production')),
  DROP CONSTRAINT IF EXISTS purchases_purchase_type_check,
  ADD CONSTRAINT purchases_purchase_type_check CHECK (purchase_type IN ('sandbox','real')),
  DROP CONSTRAINT IF EXISTS purchases_platform_check,
  ADD CONSTRAINT purchases_platform_check CHECK (platform IS NULL OR platform IN ('playstore','appstore','razorpay','stripe'));

ALTER TABLE public.google_play_purchases
  ADD COLUMN IF NOT EXISTS environment text NOT NULL DEFAULT 'production',
  ADD COLUMN IF NOT EXISTS purchase_type text NOT NULL DEFAULT 'real',
  ADD COLUMN IF NOT EXISTS is_test boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS verified_server_side boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS platform text NOT NULL DEFAULT 'playstore',
  ADD COLUMN IF NOT EXISTS raw_provider_response jsonb;

ALTER TABLE public.user_subscriptions
  ADD COLUMN IF NOT EXISTS environment text NOT NULL DEFAULT 'production',
  ADD COLUMN IF NOT EXISTS is_test boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS platform text;

-- Backfill (disable banned-mutation trigger which requires authenticated context)
ALTER TABLE public.purchases DISABLE TRIGGER trg_block_banned_account_mutation;
ALTER TABLE public.google_play_purchases DISABLE TRIGGER trg_block_banned_account_mutation;
ALTER TABLE public.user_subscriptions DISABLE TRIGGER trg_block_banned_account_mutation;

UPDATE public.purchases
   SET is_test = true,
       environment = 'test',
       purchase_type = 'sandbox',
       verified_server_side = (status IN ('verified','credited')),
       platform = COALESCE(platform,
         CASE WHEN raw_response->>'provider' = 'razorpay' THEN 'razorpay' ELSE 'playstore' END),
       raw_provider_response = COALESCE(raw_provider_response, raw_response);

UPDATE public.google_play_purchases
   SET is_test = true,
       environment = 'test',
       purchase_type = 'sandbox',
       verified_server_side = (verified_at IS NOT NULL),
       raw_provider_response = COALESCE(raw_provider_response, raw_response);

UPDATE public.user_subscriptions
   SET is_test = true,
       environment = 'test'
 WHERE plan <> 'starter';

ALTER TABLE public.purchases ENABLE TRIGGER trg_block_banned_account_mutation;
ALTER TABLE public.google_play_purchases ENABLE TRIGGER trg_block_banned_account_mutation;
ALTER TABLE public.user_subscriptions ENABLE TRIGGER trg_block_banned_account_mutation;

CREATE INDEX IF NOT EXISTS idx_purchases_environment ON public.purchases(environment) WHERE is_test = false;
CREATE INDEX IF NOT EXISTS idx_purchases_is_test ON public.purchases(is_test);
CREATE INDEX IF NOT EXISTS idx_purchases_platform ON public.purchases(platform);
CREATE INDEX IF NOT EXISTS idx_user_subs_is_test ON public.user_subscriptions(is_test);

CREATE OR REPLACE VIEW public.production_purchases
WITH (security_invoker=on) AS
SELECT * FROM public.purchases WHERE is_test = false AND environment = 'production';

CREATE OR REPLACE VIEW public.sandbox_purchases
WITH (security_invoker=on) AS
SELECT * FROM public.purchases WHERE is_test = true OR environment = 'test';

CREATE TABLE IF NOT EXISTS public.purchase_fraud_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid,
  purchase_token text,
  product_id text,
  reason text NOT NULL,
  severity text NOT NULL DEFAULT 'info',
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.purchase_fraud_log ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Service role manages fraud log" ON public.purchase_fraud_log;
CREATE POLICY "Service role manages fraud log" ON public.purchase_fraud_log
  USING (auth.role() = 'service_role') WITH CHECK (auth.role() = 'service_role');
DROP POLICY IF EXISTS "Admins read fraud log" ON public.purchase_fraud_log;
CREATE POLICY "Admins read fraud log" ON public.purchase_fraud_log
  FOR SELECT TO authenticated USING (public.is_admin(auth.uid()));

CREATE OR REPLACE FUNCTION public.admin_revenue_summary(_include_test boolean DEFAULT false)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  result jsonb;
BEGIN
  PERFORM public.assert_permission('panel.read.revenue');

  WITH priced_purchases AS (
    SELECT
      p.*,
      COALESCE(NULLIF(p.paid_amount, 0),
        CASE p.product_id
          WHEN 'credits_25' THEN 49::numeric
          WHEN 'credits_60' THEN 99::numeric
          WHEN 'credits_150' THEN 199::numeric
          WHEN 'algo_99' THEN 99::numeric
          WHEN 'algo_299' THEN 299::numeric
          WHEN 'algo_499' THEN 499::numeric
          ELSE 0::numeric
        END
      ) AS revenue_amount,
      COALESCE((p.raw_response->>'credits_added')::integer, 0) AS credits_added,
      COALESCE(p.platform,
        CASE WHEN p.raw_response->>'provider' = 'razorpay' THEN 'razorpay' ELSE 'playstore' END
      ) AS provider_norm
    FROM public.purchases p
    WHERE (_include_test OR p.is_test = false)
  ), confirmed_purchases AS (
    SELECT * FROM priced_purchases
    WHERE status IN ('verified', 'credited')
       OR (status = 'credited_pending_verification' AND credits_added > 0)
  ), pending_purchases AS (
    SELECT * FROM priced_purchases
    WHERE status IN ('pending_verification', 'verified_pending_credit')
       OR (status = 'credited_pending_verification' AND credits_added <= 0)
  ), test_only AS (
    SELECT
      COALESCE(NULLIF(p.paid_amount,0),
        CASE p.product_id
          WHEN 'credits_25' THEN 49::numeric WHEN 'credits_60' THEN 99::numeric
          WHEN 'credits_150' THEN 199::numeric WHEN 'algo_99' THEN 99::numeric
          WHEN 'algo_299' THEN 299::numeric WHEN 'algo_499' THEN 499::numeric
          ELSE 0::numeric END) AS amt
    FROM public.purchases p WHERE p.is_test = true
  )
  SELECT jsonb_build_object(
    'include_test',    _include_test,
    'total_revenue',   COALESCE((SELECT sum(revenue_amount) FROM confirmed_purchases), 0),
    'revenue_30d',     COALESCE((SELECT sum(revenue_amount) FROM confirmed_purchases WHERE purchase_time > now() - interval '30 days'), 0),
    'revenue_7d',      COALESCE((SELECT sum(revenue_amount) FROM confirmed_purchases WHERE purchase_time > now() - interval '7 days'), 0),
    'pending_revenue', COALESCE((SELECT sum(revenue_amount) FROM pending_purchases), 0),
    'test_revenue',    COALESCE((SELECT sum(amt) FROM test_only), 0),
    'test_orders',     (SELECT count(*) FROM test_only),
    'verified_count',  (SELECT count(*) FROM public.purchases WHERE verified_server_side = true AND (_include_test OR is_test = false)),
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
            WHEN 'trader' THEN 299::numeric
            WHEN 'pro' THEN 499::numeric ELSE 0::numeric END), 0) AS monthly_revenue
        FROM public.user_subscriptions
        WHERE plan <> 'starter'
          AND (_include_test OR is_test = false)
          AND (billing_cycle_end IS NULL OR billing_cycle_end > now())
        GROUP BY plan ORDER BY users DESC
      ) pl
    )
  ) INTO result;
  RETURN result;
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_recent_purchases(_limit integer DEFAULT 50, _include_test boolean DEFAULT true, _filter text DEFAULT 'all')
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  result jsonb;
BEGIN
  PERFORM public.assert_permission('panel.read.revenue');
  SELECT COALESCE(jsonb_agg(to_jsonb(t)), '[]'::jsonb) INTO result FROM (
    SELECT
      p.id, p.user_id, u.email, p.product_id, p.type,
      COALESCE(NULLIF(p.paid_amount,0),
        CASE p.product_id
          WHEN 'credits_25' THEN 49::numeric WHEN 'credits_60' THEN 99::numeric
          WHEN 'credits_150' THEN 199::numeric WHEN 'algo_99' THEN 99::numeric
          WHEN 'algo_299' THEN 299::numeric WHEN 'algo_499' THEN 499::numeric
          ELSE p.paid_amount END) AS paid_amount,
      p.amount,
      CASE WHEN p.status = 'credited_pending_verification'
        AND COALESCE((p.raw_response->>'credits_added')::integer,0) > 0
        THEN 'credited' ELSE p.status END AS status,
      p.purchase_time, p.order_id,
      p.environment, p.purchase_type, p.is_test, p.verified_server_side,
      COALESCE(p.platform,
        CASE WHEN p.raw_response->>'provider' = 'razorpay' THEN 'razorpay' ELSE 'playstore' END
      ) AS platform
    FROM public.purchases p
    LEFT JOIN auth.users u ON u.id = p.user_id
    WHERE (_include_test OR p.is_test = false)
      AND (
        _filter = 'all'
        OR (_filter = 'production' AND p.is_test = false AND p.environment = 'production')
        OR (_filter = 'test'       AND p.is_test = true)
        OR (_filter = 'sandbox'    AND p.purchase_type = 'sandbox')
        OR (_filter IN ('playstore','appstore','razorpay','stripe')
            AND COALESCE(p.platform,
                  CASE WHEN p.raw_response->>'provider' = 'razorpay' THEN 'razorpay' ELSE 'playstore' END) = _filter)
      )
    ORDER BY p.purchase_time DESC NULLS LAST
    LIMIT least(_limit, 500)
  ) t;
  RETURN result;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.admin_revenue_summary(boolean) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_recent_purchases(integer, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_revenue_summary(boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_recent_purchases(integer, boolean, text) TO authenticated;
