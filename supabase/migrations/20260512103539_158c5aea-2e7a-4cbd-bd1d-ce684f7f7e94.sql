
-- Admin RBAC foundation
CREATE TYPE public.app_role AS ENUM ('super_admin', 'admin', 'moderator', 'support', 'analyst');

CREATE TABLE public.user_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role public.app_role NOT NULL,
  granted_by uuid REFERENCES auth.users(id),
  granted_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, role)
);

ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;

-- Security definer helpers (avoid RLS recursion)
CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role)
$$;

CREATE OR REPLACE FUNCTION public.is_admin(_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_id = _user_id
      AND role IN ('super_admin','admin','moderator','support','analyst')
  )
$$;

CREATE OR REPLACE FUNCTION public.current_user_roles()
RETURNS SETOF public.app_role LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT role FROM public.user_roles WHERE user_id = auth.uid()
$$;

-- RLS: only admins can view, only super_admin can grant/revoke
CREATE POLICY "Admins read roles" ON public.user_roles FOR SELECT TO authenticated
  USING (public.is_admin(auth.uid()) OR user_id = auth.uid());

CREATE POLICY "Super admin grants" ON public.user_roles FOR INSERT TO authenticated
  WITH CHECK (public.has_role(auth.uid(), 'super_admin'));

CREATE POLICY "Super admin revokes" ON public.user_roles FOR DELETE TO authenticated
  USING (public.has_role(auth.uid(), 'super_admin'));

-- Audit log
CREATE TABLE public.admin_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid REFERENCES auth.users(id),
  action text NOT NULL,
  target_type text,
  target_id text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  ip_address text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_audit_actor ON public.admin_audit_logs(actor_id, created_at DESC);
CREATE INDEX idx_audit_action ON public.admin_audit_logs(action, created_at DESC);

ALTER TABLE public.admin_audit_logs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins read audit" ON public.admin_audit_logs FOR SELECT TO authenticated
  USING (public.is_admin(auth.uid()));
CREATE POLICY "Admins write audit" ON public.admin_audit_logs FOR INSERT TO authenticated
  WITH CHECK (public.is_admin(auth.uid()) AND actor_id = auth.uid());

-- Dashboard stats RPC (admin-only)
CREATE OR REPLACE FUNCTION public.get_admin_dashboard_stats()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  result jsonb;
BEGIN
  IF NOT public.is_admin(auth.uid()) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  SELECT jsonb_build_object(
    'users', jsonb_build_object(
      'total', (SELECT count(*) FROM auth.users),
      'new_24h', (SELECT count(*) FROM auth.users WHERE created_at > now() - interval '24 hours'),
      'new_7d', (SELECT count(*) FROM auth.users WHERE created_at > now() - interval '7 days'),
      'active_24h', (SELECT count(DISTINCT user_id) FROM public.paper_trades WHERE created_at > now() - interval '24 hours'),
      'active_7d', (SELECT count(DISTINCT user_id) FROM public.paper_trades WHERE created_at > now() - interval '7 days')
    ),
    'trading', jsonb_build_object(
      'total_trades', (SELECT count(*) FROM public.paper_trades),
      'trades_24h', (SELECT count(*) FROM public.paper_trades WHERE created_at > now() - interval '24 hours'),
      'open_positions', (SELECT count(*) FROM public.paper_positions),
      'long_positions', (SELECT count(*) FROM public.paper_positions WHERE side = 'long'),
      'short_positions', (SELECT count(*) FROM public.paper_positions WHERE side = 'short'),
      'open_limit_orders', (SELECT count(*) FROM public.limit_orders WHERE status IN ('pending','open','executing'))
    ),
    'revenue', jsonb_build_object(
      'paid_subscriptions', (SELECT count(*) FROM public.user_entitlements WHERE plan <> 'starter' AND status = 'active'),
      'total_purchases', (SELECT count(*) FROM public.purchases),
      'revenue_inr_total', (SELECT COALESCE(sum(paid_amount),0) FROM public.purchases WHERE status = 'verified'),
      'revenue_inr_30d', (SELECT COALESCE(sum(paid_amount),0) FROM public.purchases WHERE status = 'verified' AND created_at > now() - interval '30 days')
    ),
    'ai', jsonb_build_object(
      'cache_entries', (SELECT count(*) FROM public.ai_insights_cache),
      'cache_24h', (SELECT count(*) FROM public.ai_insights_cache WHERE created_at > now() - interval '24 hours')
    ),
    'system', jsonb_build_object(
      'order_runs_24h', (SELECT count(*) FROM public.order_execution_runs WHERE started_at > now() - interval '24 hours'),
      'order_run_errors_24h', (SELECT count(*) FROM public.order_execution_runs WHERE started_at > now() - interval '24 hours' AND status = 'failed'),
      'push_tokens', (SELECT count(*) FROM public.device_tokens),
      'notifications_24h', (SELECT count(*) FROM public.notifications WHERE created_at > now() - interval '24 hours')
    ),
    'credits', jsonb_build_object(
      'subscribers', (SELECT count(*) FROM public.user_subscriptions),
      'avg_balance', (SELECT COALESCE(round(avg(daily_credits + monthly_credits + bonus_credits + purchased_credits)::numeric, 2), 0) FROM public.user_subscriptions)
    ),
    'generated_at', now()
  ) INTO result;
  RETURN result;
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_admin_dashboard_stats() TO authenticated;
GRANT EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_admin(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.current_user_roles() TO authenticated;

-- Seed super_admin: yuvrajsingh99dgh@gmail.com
INSERT INTO public.user_roles (user_id, role)
SELECT id, 'super_admin'::public.app_role FROM auth.users WHERE email = 'yuvrajsingh99dgh@gmail.com'
ON CONFLICT (user_id, role) DO NOTHING;
