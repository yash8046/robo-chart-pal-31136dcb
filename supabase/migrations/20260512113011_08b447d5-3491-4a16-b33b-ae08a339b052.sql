
-- ============ AI USAGE LOGGING ============
CREATE TABLE IF NOT EXISTS public.ai_usage (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid,
  function_name text NOT NULL,
  model text,
  mode text,
  status text NOT NULL DEFAULT 'success',
  error text,
  prompt_tokens integer,
  completion_tokens integer,
  total_tokens integer,
  credits_cost integer DEFAULT 0,
  latency_ms integer,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ai_usage_created ON public.ai_usage(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_usage_user ON public.ai_usage(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_usage_fn ON public.ai_usage(function_name, created_at DESC);

ALTER TABLE public.ai_usage ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Service role manages ai_usage"
  ON public.ai_usage FOR ALL TO public
  USING (auth.role() = 'service_role')
  WITH CHECK (auth.role() = 'service_role');

CREATE POLICY "Admins read ai_usage"
  ON public.ai_usage FOR SELECT TO authenticated
  USING (is_admin(auth.uid()));

CREATE POLICY "Users read own ai_usage"
  ON public.ai_usage FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

-- ============ ABUSE REPORTS ============
CREATE TABLE IF NOT EXISTS public.abuse_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id uuid,
  target_user_id uuid,
  category text NOT NULL DEFAULT 'other',
  reason text NOT NULL,
  context jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'open',
  resolution_notes text,
  resolved_by uuid,
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_abuse_reports_status ON public.abuse_reports(status, created_at DESC);

ALTER TABLE public.abuse_reports ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users insert own reports"
  ON public.abuse_reports FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = reporter_id);

CREATE POLICY "Users read own reports"
  ON public.abuse_reports FOR SELECT TO authenticated
  USING (auth.uid() = reporter_id OR is_admin(auth.uid()));

CREATE POLICY "Admins update reports"
  ON public.abuse_reports FOR UPDATE TO authenticated
  USING (is_admin(auth.uid())) WITH CHECK (is_admin(auth.uid()));

-- ============ RPCs ============

-- AI usage aggregate summary (last 7 days by default)
CREATE OR REPLACE FUNCTION public.admin_ai_usage_summary(_days integer DEFAULT 7)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  result jsonb;
BEGIN
  IF NOT is_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;
  WITH base AS (
    SELECT * FROM ai_usage
    WHERE created_at >= now() - (_days || ' days')::interval
  ),
  totals AS (
    SELECT
      count(*)::int AS calls,
      coalesce(sum(total_tokens),0)::int AS tokens,
      coalesce(sum(credits_cost),0)::int AS credits,
      count(*) FILTER (WHERE status <> 'success')::int AS errors,
      coalesce(avg(latency_ms),0)::int AS avg_latency_ms
    FROM base
  ),
  by_fn AS (
    SELECT function_name, count(*)::int AS calls,
      coalesce(sum(total_tokens),0)::int AS tokens,
      coalesce(sum(credits_cost),0)::int AS credits,
      count(*) FILTER (WHERE status <> 'success')::int AS errors
    FROM base GROUP BY function_name ORDER BY calls DESC
  ),
  by_model AS (
    SELECT coalesce(model,'unknown') AS model, count(*)::int AS calls,
      coalesce(sum(total_tokens),0)::int AS tokens
    FROM base GROUP BY model ORDER BY calls DESC
  ),
  by_day AS (
    SELECT date_trunc('day', created_at)::date AS day,
      count(*)::int AS calls,
      coalesce(sum(total_tokens),0)::int AS tokens,
      coalesce(sum(credits_cost),0)::int AS credits
    FROM base GROUP BY 1 ORDER BY 1
  ),
  top_users AS (
    SELECT user_id, count(*)::int AS calls,
      coalesce(sum(credits_cost),0)::int AS credits
    FROM base WHERE user_id IS NOT NULL
    GROUP BY user_id ORDER BY calls DESC LIMIT 10
  )
  SELECT jsonb_build_object(
    'totals', (SELECT row_to_json(totals) FROM totals),
    'by_function', (SELECT coalesce(jsonb_agg(by_fn), '[]') FROM by_fn),
    'by_model', (SELECT coalesce(jsonb_agg(by_model), '[]') FROM by_model),
    'by_day', (SELECT coalesce(jsonb_agg(by_day), '[]') FROM by_day),
    'top_users', (SELECT coalesce(jsonb_agg(top_users), '[]') FROM top_users)
  ) INTO result;
  RETURN result;
END $$;

-- Recent AI usage rows
CREATE OR REPLACE FUNCTION public.admin_recent_ai_usage(_limit integer DEFAULT 100, _function text DEFAULT NULL)
RETURNS TABLE (
  id uuid, created_at timestamptz, user_id uuid, user_email text,
  function_name text, model text, mode text, status text,
  total_tokens integer, credits_cost integer, latency_ms integer, error text
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF NOT is_admin(auth.uid()) THEN RAISE EXCEPTION 'Forbidden'; END IF;
  RETURN QUERY
  SELECT a.id, a.created_at, a.user_id, u.email::text, a.function_name, a.model,
    a.mode, a.status, a.total_tokens, a.credits_cost, a.latency_ms, a.error
  FROM ai_usage a LEFT JOIN auth.users u ON u.id = a.user_id
  WHERE (_function IS NULL OR a.function_name = _function)
  ORDER BY a.created_at DESC LIMIT least(_limit, 500);
END $$;

-- Broadcast composer
CREATE OR REPLACE FUNCTION public.admin_send_broadcast(
  _title text, _body text, _category text DEFAULT 'announcement', _data jsonb DEFAULT '{}'::jsonb
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE new_id uuid;
BEGIN
  IF NOT is_admin(auth.uid()) THEN RAISE EXCEPTION 'Forbidden'; END IF;
  IF coalesce(trim(_title),'') = '' OR coalesce(trim(_body),'') = '' THEN
    RAISE EXCEPTION 'Title and body required';
  END IF;
  INSERT INTO broadcast_notifications (title, body, category, data)
  VALUES (_title, _body, _category, _data) RETURNING id INTO new_id;
  INSERT INTO admin_audit_logs (actor_id, action, target_type, target_id, metadata)
  VALUES (auth.uid(), 'broadcast.send', 'broadcast', new_id::text,
    jsonb_build_object('title', _title, 'category', _category));
  RETURN new_id;
END $$;

CREATE OR REPLACE FUNCTION public.admin_list_broadcasts(_limit integer DEFAULT 50)
RETURNS TABLE (id uuid, created_at timestamptz, title text, body text, category text, data jsonb, read_count bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF NOT is_admin(auth.uid()) THEN RAISE EXCEPTION 'Forbidden'; END IF;
  RETURN QUERY
  SELECT b.id, b.created_at, b.title, b.body, b.category, b.data,
    (SELECT count(*) FROM broadcast_notification_reads r WHERE r.broadcast_id = b.id) AS read_count
  FROM broadcast_notifications b
  ORDER BY b.created_at DESC LIMIT least(_limit, 200);
END $$;

-- Audit log viewer
CREATE OR REPLACE FUNCTION public.admin_list_audit_logs(
  _limit integer DEFAULT 100, _offset integer DEFAULT 0,
  _action text DEFAULT NULL, _actor uuid DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
DECLARE rows jsonb; total_count int;
BEGIN
  IF NOT is_admin(auth.uid()) THEN RAISE EXCEPTION 'Forbidden'; END IF;
  SELECT count(*) INTO total_count FROM admin_audit_logs
   WHERE (_action IS NULL OR action = _action)
     AND (_actor IS NULL OR actor_id = _actor);
  SELECT coalesce(jsonb_agg(r), '[]'::jsonb) INTO rows FROM (
    SELECT a.id, a.created_at, a.actor_id, u.email::text AS actor_email,
      a.action, a.target_type, a.target_id, a.ip_address, a.metadata
    FROM admin_audit_logs a LEFT JOIN auth.users u ON u.id = a.actor_id
    WHERE (_action IS NULL OR a.action = _action)
      AND (_actor IS NULL OR a.actor_id = _actor)
    ORDER BY a.created_at DESC
    LIMIT least(_limit, 500) OFFSET greatest(_offset, 0)
  ) r;
  RETURN jsonb_build_object('rows', rows, 'total', total_count);
END $$;

-- Abuse reports
CREATE OR REPLACE FUNCTION public.admin_list_abuse_reports(_status text DEFAULT NULL, _limit integer DEFAULT 100)
RETURNS TABLE (
  id uuid, created_at timestamptz, reporter_id uuid, reporter_email text,
  target_user_id uuid, target_email text, category text, reason text,
  context jsonb, status text, resolution_notes text, resolved_at timestamptz
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF NOT is_admin(auth.uid()) THEN RAISE EXCEPTION 'Forbidden'; END IF;
  RETURN QUERY
  SELECT r.id, r.created_at, r.reporter_id, ru.email::text,
    r.target_user_id, tu.email::text, r.category, r.reason,
    r.context, r.status, r.resolution_notes, r.resolved_at
  FROM abuse_reports r
  LEFT JOIN auth.users ru ON ru.id = r.reporter_id
  LEFT JOIN auth.users tu ON tu.id = r.target_user_id
  WHERE (_status IS NULL OR r.status = _status)
  ORDER BY r.created_at DESC LIMIT least(_limit, 500);
END $$;

CREATE OR REPLACE FUNCTION public.admin_resolve_abuse_report(_id uuid, _status text, _notes text DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF NOT is_admin(auth.uid()) THEN RAISE EXCEPTION 'Forbidden'; END IF;
  IF _status NOT IN ('open','reviewing','resolved','dismissed') THEN
    RAISE EXCEPTION 'Invalid status';
  END IF;
  UPDATE abuse_reports SET status = _status, resolution_notes = _notes,
    resolved_by = auth.uid(),
    resolved_at = CASE WHEN _status IN ('resolved','dismissed') THEN now() ELSE NULL END
  WHERE id = _id;
  INSERT INTO admin_audit_logs (actor_id, action, target_type, target_id, metadata)
  VALUES (auth.uid(), 'abuse.update', 'abuse_report', _id::text,
    jsonb_build_object('status', _status));
END $$;

-- Bans listing
CREATE OR REPLACE FUNCTION public.admin_list_bans(_limit integer DEFAULT 100)
RETURNS TABLE (
  user_id uuid, email text, banned_at timestamptz, expires_at timestamptz,
  reason text, banned_by uuid, banned_by_email text
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF NOT is_admin(auth.uid()) THEN RAISE EXCEPTION 'Forbidden'; END IF;
  RETURN QUERY
  SELECT b.user_id, u.email::text, b.banned_at, b.expires_at, b.reason,
    b.banned_by, bu.email::text
  FROM user_bans b
  LEFT JOIN auth.users u ON u.id = b.user_id
  LEFT JOIN auth.users bu ON bu.id = b.banned_by
  ORDER BY b.banned_at DESC LIMIT least(_limit, 500);
END $$;
