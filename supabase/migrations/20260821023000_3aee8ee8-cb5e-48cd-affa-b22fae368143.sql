
ALTER TABLE public.promo_campaigns
  ADD COLUMN IF NOT EXISTS target_mode text NOT NULL DEFAULT 'all',
  ADD COLUMN IF NOT EXISTS target_plans text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS target_user_ids uuid[] NOT NULL DEFAULT '{}';

CREATE OR REPLACE FUNCTION public.current_plan_id(_user_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN s.plan IS NULL THEN 'free'
    WHEN s.plan IN ('starter_plus','trader','pro')
         AND s.billing_cycle_end IS NOT NULL
         AND s.billing_cycle_end <= now() THEN 'free'
    WHEN s.plan = 'starter_plus' THEN 'basic'
    WHEN s.plan = 'trader' THEN 'pro'
    WHEN s.plan = 'pro' THEN 'elite'
    ELSE 'free'
  END
  FROM public.user_subscriptions s
  WHERE s.user_id = _user_id
  LIMIT 1;
$$;

GRANT EXECUTE ON FUNCTION public.current_plan_id(uuid) TO authenticated, service_role;

DROP POLICY IF EXISTS "Active promos readable by authenticated" ON public.promo_campaigns;

CREATE POLICY "Targeted active promos readable by authenticated"
ON public.promo_campaigns
FOR SELECT
TO authenticated
USING (
  enabled = true
  AND (starts_at IS NULL OR starts_at <= now())
  AND (ends_at IS NULL OR ends_at >= now())
  AND (
    target_mode = 'all'
    OR auth.uid() = ANY (target_user_ids)
    OR (
      array_length(target_plans, 1) IS NOT NULL
      AND COALESCE(public.current_plan_id(auth.uid()), 'free') = ANY (target_plans)
    )
  )
);

CREATE OR REPLACE FUNCTION public.admin_promo_audience_estimate(_plans text[], _user_ids uuid[])
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE plan_counts jsonb; total_plan int;
BEGIN
  PERFORM public.assert_permission('panel.read.users');

  SELECT COALESCE(jsonb_object_agg(p, c), '{}'::jsonb), COALESCE(sum(c), 0)
    INTO plan_counts, total_plan
  FROM (
    SELECT public.current_plan_id(u.id) AS p, count(*)::int AS c
    FROM auth.users u
    GROUP BY 1
  ) x
  WHERE _plans IS NOT NULL AND x.p = ANY (_plans);

  RETURN jsonb_build_object(
    'plan_counts', plan_counts,
    'plan_total', COALESCE(total_plan, 0),
    'user_total', COALESCE(array_length(_user_ids, 1), 0)
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_promo_audience_estimate(text[], uuid[]) TO authenticated, service_role;
