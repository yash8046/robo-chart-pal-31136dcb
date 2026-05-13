
BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.user_roles WHERE role IN ('super_admin','admin')) THEN
    RAISE EXCEPTION 'Aborting: no super_admin or admin user exists.';
  END IF;
END $$;

-- Drop existing function variants we are rewriting
DROP FUNCTION IF EXISTS public.admin_send_broadcast(text,text,text,jsonb);
DROP FUNCTION IF EXISTS public.admin_send_broadcast(text,text,text);
DROP FUNCTION IF EXISTS public.admin_send_broadcast(text,text);
DROP FUNCTION IF EXISTS public.admin_unban_user(uuid);
DROP FUNCTION IF EXISTS public.admin_ban_user(uuid,text,timestamptz);
DROP FUNCTION IF EXISTS public.admin_resolve_abuse_report(uuid,text);
DROP FUNCTION IF EXISTS public.admin_grant_credits(uuid,integer,text);

CREATE TABLE IF NOT EXISTS public.role_permissions (
  role public.app_role NOT NULL,
  permission text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (role, permission)
);
ALTER TABLE public.role_permissions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins read role_permissions" ON public.role_permissions;
CREATE POLICY "Admins read role_permissions" ON public.role_permissions FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'super_admin'));

DROP POLICY IF EXISTS "Super admins write role_permissions" ON public.role_permissions;
CREATE POLICY "Super admins write role_permissions" ON public.role_permissions FOR ALL TO authenticated
  USING (public.has_role(auth.uid(),'super_admin'))
  WITH CHECK (public.has_role(auth.uid(),'super_admin'));

CREATE INDEX IF NOT EXISTS idx_role_permissions_role ON public.role_permissions(role);
CREATE INDEX IF NOT EXISTS idx_user_roles_user_role ON public.user_roles(user_id, role);

INSERT INTO public.role_permissions (role, permission) VALUES
  ('super_admin','panel.read.users'),('super_admin','panel.read.audit'),('super_admin','panel.read.abuse'),
  ('super_admin','panel.read.bans'),('super_admin','panel.read.broadcasts'),('super_admin','panel.read.ai_usage'),
  ('super_admin','panel.read.credits'),('super_admin','panel.read.revenue'),('super_admin','panel.read.dashboard'),
  ('super_admin','panel.read.flags'),('super_admin','users.ban'),('super_admin','abuse.resolve'),
  ('super_admin','flags.write'),('super_admin','flags.delete'),('super_admin','credits.grant'),
  ('super_admin','broadcasts.send'),('super_admin','portfolio.reset'),
  ('admin','panel.read.users'),('admin','panel.read.audit'),('admin','panel.read.abuse'),
  ('admin','panel.read.bans'),('admin','panel.read.broadcasts'),('admin','panel.read.ai_usage'),
  ('admin','panel.read.credits'),('admin','panel.read.revenue'),('admin','panel.read.dashboard'),
  ('admin','panel.read.flags'),('admin','users.ban'),('admin','abuse.resolve'),('admin','flags.write'),
  ('moderator','panel.read.users'),('moderator','panel.read.abuse'),('moderator','panel.read.bans'),
  ('moderator','panel.read.dashboard'),('moderator','users.ban'),('moderator','abuse.resolve'),
  ('support','panel.read.users'),('support','panel.read.abuse'),('support','panel.read.bans'),
  ('support','panel.read.broadcasts'),('support','panel.read.credits'),('support','panel.read.dashboard'),
  ('support','abuse.resolve'),
  ('analyst','panel.read.dashboard'),('analyst','panel.read.revenue'),('analyst','panel.read.ai_usage'),
  ('analyst','panel.read.credits'),('analyst','panel.read.audit')
ON CONFLICT DO NOTHING;

CREATE OR REPLACE FUNCTION public.has_permission(_user_id uuid, _permission text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_roles ur
    JOIN public.role_permissions rp ON rp.role = ur.role
    WHERE ur.user_id = _user_id AND rp.permission = _permission
  )
$$;

CREATE OR REPLACE FUNCTION public.assert_permission(_permission text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'unauthenticated' USING ERRCODE = '42501'; END IF;
  IF NOT public.has_permission(auth.uid(), _permission) THEN
    RAISE EXCEPTION 'missing permission: %', _permission USING ERRCODE = '42501';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.is_admin(_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role IN ('super_admin','admin'))
$$;

CREATE OR REPLACE FUNCTION public.admin_list_users(_search text DEFAULT NULL, _limit integer DEFAULT 50, _offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE total_count int; rows jsonb;
BEGIN
  PERFORM public.assert_permission('panel.read.users');
  SELECT count(*) INTO total_count FROM auth.users u
    LEFT JOIN public.profiles p ON p.id = u.id
  WHERE _search IS NULL OR u.email ILIKE '%'||_search||'%' OR p.full_name ILIKE '%'||_search||'%';
  SELECT COALESCE(jsonb_agg(to_jsonb(t)),'[]'::jsonb) INTO rows FROM (
    SELECT u.id, u.email, u.created_at, u.last_sign_in_at, p.full_name, p.avatar_preset,
      COALESCE(b.user_id IS NOT NULL,false) AS is_banned, b.reason AS ban_reason,
      COALESCE(s.plan,'free') AS plan,
      COALESCE(s.daily_credits + s.monthly_credits + s.bonus_credits + s.purchased_credits, 0) AS total_credits,
      (SELECT count(*) FROM public.paper_trades pt WHERE pt.user_id = u.id) AS trade_count,
      (SELECT count(*) FROM public.paper_positions pp WHERE pp.user_id = u.id) AS open_positions
    FROM auth.users u
    LEFT JOIN public.profiles p ON p.id = u.id
    LEFT JOIN public.user_bans b ON b.user_id = u.id
    LEFT JOIN public.user_subscriptions s ON s.user_id = u.id
    WHERE _search IS NULL OR u.email ILIKE '%'||_search||'%' OR p.full_name ILIKE '%'||_search||'%'
    ORDER BY u.created_at DESC
    LIMIT least(_limit,500) OFFSET greatest(_offset,0)
  ) t;
  RETURN jsonb_build_object('rows', rows, 'total', total_count);
END $$;

CREATE OR REPLACE FUNCTION public.admin_list_audit_logs(_limit integer DEFAULT 100, _offset integer DEFAULT 0, _action text DEFAULT NULL, _actor uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE rows jsonb; total_count int;
BEGIN
  PERFORM public.assert_permission('panel.read.audit');
  SELECT count(*) INTO total_count FROM admin_audit_logs
   WHERE (_action IS NULL OR action = _action) AND (_actor IS NULL OR actor_id = _actor);
  SELECT coalesce(jsonb_agg(r),'[]'::jsonb) INTO rows FROM (
    SELECT a.id, a.created_at, a.actor_id, u.email::text AS actor_email,
      a.action, a.target_type, a.target_id, a.ip_address, a.metadata
    FROM admin_audit_logs a LEFT JOIN auth.users u ON u.id = a.actor_id
    WHERE (_action IS NULL OR a.action = _action) AND (_actor IS NULL OR a.actor_id = _actor)
    ORDER BY a.created_at DESC LIMIT least(_limit,500) OFFSET greatest(_offset,0)
  ) r;
  RETURN jsonb_build_object('rows', rows, 'total', total_count);
END $$;

CREATE OR REPLACE FUNCTION public.admin_list_abuse_reports(_status text DEFAULT NULL, _limit integer DEFAULT 100)
RETURNS TABLE(id uuid, created_at timestamptz, reporter_id uuid, reporter_email text, target_user_id uuid, target_email text, category text, reason text, context jsonb, status text, resolution_notes text, resolved_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.assert_permission('panel.read.abuse');
  RETURN QUERY
  SELECT r.id, r.created_at, r.reporter_id, ru.email::text,
    r.target_user_id, tu.email::text, r.category, r.reason,
    r.context, r.status, r.resolution_notes, r.resolved_at
  FROM abuse_reports r
  LEFT JOIN auth.users ru ON ru.id = r.reporter_id
  LEFT JOIN auth.users tu ON tu.id = r.target_user_id
  WHERE (_status IS NULL OR r.status = _status)
  ORDER BY r.created_at DESC LIMIT least(_limit,500);
END $$;

CREATE OR REPLACE FUNCTION public.admin_list_bans(_limit integer DEFAULT 100)
RETURNS TABLE(user_id uuid, email text, banned_at timestamptz, expires_at timestamptz, reason text, banned_by uuid, banned_by_email text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.assert_permission('panel.read.bans');
  RETURN QUERY
  SELECT b.user_id, u.email::text, b.banned_at, b.expires_at, b.reason,
    b.banned_by, bu.email::text
  FROM user_bans b
  LEFT JOIN auth.users u ON u.id = b.user_id
  LEFT JOIN auth.users bu ON bu.id = b.banned_by
  ORDER BY b.banned_at DESC LIMIT least(_limit,500);
END $$;

CREATE OR REPLACE FUNCTION public.admin_list_broadcasts(_limit integer DEFAULT 50)
RETURNS TABLE(id uuid, created_at timestamptz, title text, body text, category text, data jsonb, read_count bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.assert_permission('panel.read.broadcasts');
  RETURN QUERY
  SELECT b.id, b.created_at, b.title, b.body, b.category, b.data,
    (SELECT count(*) FROM broadcast_notification_reads r WHERE r.broadcast_id = b.id) AS read_count
  FROM broadcast_notifications b
  ORDER BY b.created_at DESC LIMIT least(_limit,200);
END $$;

CREATE OR REPLACE FUNCTION public.admin_revenue_summary()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE result jsonb;
BEGIN
  PERFORM public.assert_permission('panel.read.revenue');
  SELECT jsonb_build_object(
    'total_revenue', COALESCE((SELECT sum(paid_amount) FROM public.purchases WHERE status='verified'), 0),
    'revenue_30d',   COALESCE((SELECT sum(paid_amount) FROM public.purchases WHERE status='verified' AND purchase_time > now() - interval '30 days'), 0),
    'revenue_7d',    COALESCE((SELECT sum(paid_amount) FROM public.purchases WHERE status='verified' AND purchase_time > now() - interval '7 days'), 0),
    'total_orders',  (SELECT count(*) FROM public.purchases WHERE status='verified'),
    'paying_users',  (SELECT count(DISTINCT user_id) FROM public.purchases WHERE status='verified'),
    'by_product', (SELECT COALESCE(jsonb_agg(to_jsonb(p)),'[]'::jsonb) FROM (
        SELECT product_id, type, count(*) AS orders, COALESCE(sum(paid_amount),0) AS revenue
        FROM public.purchases WHERE status='verified'
        GROUP BY product_id, type ORDER BY revenue DESC LIMIT 20) p),
    'plans', (SELECT COALESCE(jsonb_agg(to_jsonb(pl)),'[]'::jsonb) FROM (
        SELECT plan, count(*) AS users FROM public.user_subscriptions GROUP BY plan ORDER BY users DESC) pl)
  ) INTO result;
  RETURN result;
END $$;

CREATE OR REPLACE FUNCTION public.admin_recent_purchases(_limit integer DEFAULT 50)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE result jsonb;
BEGIN
  PERFORM public.assert_permission('panel.read.revenue');
  SELECT COALESCE(jsonb_agg(to_jsonb(t)),'[]'::jsonb) INTO result FROM (
    SELECT p.id, p.user_id, u.email, p.product_id, p.type, p.paid_amount, p.amount, p.status, p.purchase_time, p.order_id
    FROM public.purchases p LEFT JOIN auth.users u ON u.id = p.user_id
    ORDER BY p.purchase_time DESC NULLS LAST LIMIT _limit
  ) t;
  RETURN result;
END $$;

CREATE OR REPLACE FUNCTION public.admin_credits_summary()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE result jsonb;
BEGIN
  PERFORM public.assert_permission('panel.read.credits');
  SELECT jsonb_build_object(
    'total_users', (SELECT count(*) FROM public.user_subscriptions),
    'total_daily', COALESCE((SELECT sum(daily_credits) FROM public.user_subscriptions), 0),
    'total_monthly', COALESCE((SELECT sum(monthly_credits) FROM public.user_subscriptions), 0),
    'total_bonus', COALESCE((SELECT sum(bonus_credits) FROM public.user_subscriptions), 0),
    'total_purchased', COALESCE((SELECT sum(purchased_credits) FROM public.user_subscriptions), 0),
    'used_today', COALESCE((SELECT sum(daily_credits_used) FROM public.user_subscriptions), 0),
    'used_month', COALESCE((SELECT sum(monthly_credits_used) FROM public.user_subscriptions), 0),
    'plans', (SELECT COALESCE(jsonb_agg(to_jsonb(p)),'[]'::jsonb) FROM (
        SELECT plan, count(*) AS users FROM public.user_subscriptions GROUP BY plan ORDER BY count(*) DESC) p)
  ) INTO result;
  RETURN result;
END $$;

CREATE FUNCTION public.admin_ban_user(_user_id uuid, _reason text DEFAULT NULL, _expires_at timestamptz DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.assert_permission('users.ban');
  IF public.has_role(_user_id,'super_admin') THEN RAISE EXCEPTION 'cannot ban super admin'; END IF;
  INSERT INTO public.user_bans (user_id, reason, banned_by, expires_at)
  VALUES (_user_id, _reason, auth.uid(), _expires_at)
  ON CONFLICT (user_id) DO UPDATE SET reason=EXCLUDED.reason, banned_by=EXCLUDED.banned_by, expires_at=EXCLUDED.expires_at, banned_at=now();
  PERFORM public.write_admin_audit('ban_user','user',_user_id::text, jsonb_build_object('reason',_reason,'expires_at',_expires_at));
  RETURN jsonb_build_object('ok', true);
END $$;

CREATE FUNCTION public.admin_unban_user(_user_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.assert_permission('users.ban');
  DELETE FROM public.user_bans WHERE user_id = _user_id;
  PERFORM public.write_admin_audit('unban_user','user',_user_id::text,'{}'::jsonb);
  RETURN jsonb_build_object('ok', true);
END $$;

CREATE FUNCTION public.admin_resolve_abuse_report(_id uuid, _notes text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.assert_permission('abuse.resolve');
  UPDATE public.abuse_reports
     SET status='resolved', resolution_notes=_notes, resolved_by=auth.uid(), resolved_at=now()
   WHERE id = _id;
  PERFORM public.write_admin_audit('resolve_abuse','abuse_report',_id::text, jsonb_build_object('notes',_notes));
  RETURN jsonb_build_object('ok', true);
END $$;

CREATE FUNCTION public.admin_grant_credits(_user_id uuid, _amount integer, _reason text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.assert_permission('credits.grant');
  IF _amount = 0 THEN RAISE EXCEPTION 'amount must be non-zero'; END IF;
  INSERT INTO public.user_subscriptions (user_id, bonus_credits)
  VALUES (_user_id, GREATEST(_amount, 0))
  ON CONFLICT (user_id) DO UPDATE SET bonus_credits = GREATEST(public.user_subscriptions.bonus_credits + _amount, 0), updated_at = now();
  INSERT INTO public.admin_audit_logs (actor_id, action, target_type, target_id, metadata)
  VALUES (auth.uid(),'grant_credits','user',_user_id::text, jsonb_build_object('amount',_amount,'reason',_reason));
  RETURN jsonb_build_object('ok', true);
END $$;

CREATE FUNCTION public.admin_send_broadcast(_title text, _body text, _category text DEFAULT 'announcement', _data jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE new_id uuid;
BEGIN
  PERFORM public.assert_permission('broadcasts.send');
  INSERT INTO public.broadcast_notifications (title, body, category, data)
  VALUES (_title, _body, _category, _data) RETURNING id INTO new_id;
  PERFORM public.write_admin_audit('send_broadcast','broadcast', new_id::text,
    jsonb_build_object('title',_title,'category',_category));
  RETURN jsonb_build_object('ok', true, 'id', new_id);
END $$;

CREATE OR REPLACE FUNCTION public.prevent_audit_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'admin_audit_logs are immutable' USING ERRCODE = '42501';
END $$;

DROP TRIGGER IF EXISTS audit_logs_no_update ON public.admin_audit_logs;
DROP TRIGGER IF EXISTS audit_logs_no_delete ON public.admin_audit_logs;
CREATE TRIGGER audit_logs_no_update BEFORE UPDATE ON public.admin_audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.prevent_audit_mutation();
CREATE TRIGGER audit_logs_no_delete BEFORE DELETE ON public.admin_audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.prevent_audit_mutation();

ALTER TABLE public.feature_flags ADD COLUMN IF NOT EXISTS is_internal boolean NOT NULL DEFAULT false;
UPDATE public.feature_flags SET is_internal = true WHERE is_kill_switch = true AND is_internal = false;

DROP POLICY IF EXISTS "Anyone can read feature flags" ON public.feature_flags;
DROP POLICY IF EXISTS "Public reads non-internal flags" ON public.feature_flags;
CREATE POLICY "Public reads non-internal flags" ON public.feature_flags FOR SELECT TO anon, authenticated
  USING (is_internal = false);

DROP POLICY IF EXISTS "Admins read all flags" ON public.feature_flags;
CREATE POLICY "Admins read all flags" ON public.feature_flags FOR SELECT TO authenticated
  USING (public.has_permission(auth.uid(),'panel.read.flags'));

ALTER TABLE public.broadcast_notifications ADD COLUMN IF NOT EXISTS published boolean NOT NULL DEFAULT true;
DROP POLICY IF EXISTS "Authenticated read broadcasts" ON public.broadcast_notifications;
DROP POLICY IF EXISTS "Authenticated read published broadcasts" ON public.broadcast_notifications;
CREATE POLICY "Authenticated read published broadcasts" ON public.broadcast_notifications FOR SELECT TO authenticated
  USING (published = true);

DROP POLICY IF EXISTS "Admins read all broadcasts" ON public.broadcast_notifications;
CREATE POLICY "Admins read all broadcasts" ON public.broadcast_notifications FOR SELECT TO authenticated
  USING (public.has_permission(auth.uid(),'panel.read.broadcasts'));

DROP POLICY IF EXISTS "Authenticated users read execution runs" ON public.order_execution_runs;
DROP POLICY IF EXISTS "Admins read execution runs" ON public.order_execution_runs;
CREATE POLICY "Admins read execution runs" ON public.order_execution_runs FOR SELECT TO authenticated
  USING (public.has_permission(auth.uid(),'panel.read.dashboard'));

CREATE UNIQUE INDEX IF NOT EXISTS device_tokens_token_unique ON public.device_tokens(token);

COMMIT;
