
-- ============ FEATURE FLAGS ============
CREATE TABLE public.feature_flags (
  key text PRIMARY KEY,
  name text NOT NULL,
  description text,
  category text NOT NULL DEFAULT 'general',
  enabled boolean NOT NULL DEFAULT false,
  rollout_percentage integer NOT NULL DEFAULT 100 CHECK (rollout_percentage BETWEEN 0 AND 100),
  value jsonb NOT NULL DEFAULT 'null'::jsonb,
  target_roles text[] NOT NULL DEFAULT '{}',
  is_kill_switch boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES auth.users(id)
);

ALTER TABLE public.feature_flags ENABLE ROW LEVEL SECURITY;

CREATE POLICY "All authenticated read flags" ON public.feature_flags FOR SELECT TO authenticated USING (true);
CREATE POLICY "Admins insert flags" ON public.feature_flags FOR INSERT TO authenticated
  WITH CHECK (public.is_admin(auth.uid()));
CREATE POLICY "Admins update flags" ON public.feature_flags FOR UPDATE TO authenticated
  USING (public.is_admin(auth.uid())) WITH CHECK (public.is_admin(auth.uid()));
CREATE POLICY "Super admins delete flags" ON public.feature_flags FOR DELETE TO authenticated
  USING (public.has_role(auth.uid(), 'super_admin'));

ALTER PUBLICATION supabase_realtime ADD TABLE public.feature_flags;
ALTER TABLE public.feature_flags REPLICA IDENTITY FULL;

CREATE OR REPLACE FUNCTION public.touch_feature_flag()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  NEW.updated_at := now();
  NEW.updated_by := auth.uid();
  RETURN NEW;
END;
$$;

CREATE TRIGGER feature_flags_touch BEFORE UPDATE ON public.feature_flags
  FOR EACH ROW EXECUTE FUNCTION public.touch_feature_flag();

-- Seed core flags
INSERT INTO public.feature_flags (key, name, description, category, enabled, value, is_kill_switch) VALUES
  ('ad_mode', 'Ad Frequency Mode', 'Controls global ad serving frequency: normal, medium, aggressive.', 'monetization', true, '"normal"'::jsonb, false),
  ('ai_global_kill', 'Global AI Kill Switch', 'Disables all AI-powered features instantly.', 'ai', false, 'null'::jsonb, true),
  ('paper_trading_kill', 'Paper Trading Kill Switch', 'Disables placing new paper trades.', 'trading', false, 'null'::jsonb, true),
  ('crypto_enabled', 'Crypto Section', 'Show crypto markets and trading.', 'trading', true, 'null'::jsonb, false),
  ('us_market_enabled', 'US Market Access', 'Enable US stocks for all users.', 'trading', true, 'null'::jsonb, false),
  ('algo_bot_enabled', 'AlgoBot Assistant', 'In-app conversational AI assistant.', 'ai', true, 'null'::jsonb, false),
  ('explain_chart_enabled', 'Explain Chart AI', 'AI explanation of chart context.', 'ai', true, 'null'::jsonb, false),
  ('signup_enabled', 'New Signups', 'Allow new account creation.', 'auth', true, 'null'::jsonb, true),
  ('push_notifications_enabled', 'Push Notifications', 'Allow sending push notifications.', 'notifications', true, 'null'::jsonb, false),
  ('experimental_ui', 'Experimental UI', 'Beta UI changes, opt-in via rollout %.', 'ui', false, 'null'::jsonb, false)
ON CONFLICT (key) DO NOTHING;

-- ============ USER BANS ============
CREATE TABLE public.user_bans (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  reason text,
  banned_at timestamptz NOT NULL DEFAULT now(),
  banned_by uuid REFERENCES auth.users(id),
  expires_at timestamptz
);

ALTER TABLE public.user_bans ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins read bans" ON public.user_bans FOR SELECT TO authenticated
  USING (public.is_admin(auth.uid()) OR user_id = auth.uid());
CREATE POLICY "Admins write bans" ON public.user_bans FOR ALL TO authenticated
  USING (public.is_admin(auth.uid())) WITH CHECK (public.is_admin(auth.uid()));

CREATE OR REPLACE FUNCTION public.is_user_banned(_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_bans
    WHERE user_id = _user_id AND (expires_at IS NULL OR expires_at > now())
  )
$$;

-- ============ ADMIN AUDIT HELPER ============
CREATE OR REPLACE FUNCTION public.write_admin_audit(_action text, _target_type text, _target_id text, _metadata jsonb DEFAULT '{}'::jsonb)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO public.admin_audit_logs (actor_id, action, target_type, target_id, metadata)
  VALUES (auth.uid(), _action, _target_type, _target_id, _metadata);
$$;

-- ============ ADMIN: list users ============
CREATE OR REPLACE FUNCTION public.admin_list_users(_search text DEFAULT NULL, _limit int DEFAULT 50, _offset int DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  total_count int;
  rows jsonb;
BEGIN
  IF NOT public.is_admin(auth.uid()) THEN RAISE EXCEPTION 'forbidden'; END IF;

  SELECT count(*) INTO total_count FROM auth.users u
    LEFT JOIN public.profiles p ON p.id = u.id
  WHERE _search IS NULL OR u.email ILIKE '%' || _search || '%' OR p.full_name ILIKE '%' || _search || '%';

  SELECT COALESCE(jsonb_agg(row_to_jsonb(t)), '[]'::jsonb) INTO rows FROM (
    SELECT
      u.id,
      u.email,
      u.created_at,
      u.last_sign_in_at,
      p.full_name,
      p.avatar_preset,
      COALESCE(b.user_id IS NOT NULL, false) AS is_banned,
      b.reason AS ban_reason,
      COALESCE(s.plan, 'free') AS plan,
      COALESCE(s.daily_credits + s.monthly_credits + s.bonus_credits + s.purchased_credits, 0) AS total_credits,
      (SELECT count(*) FROM public.paper_trades pt WHERE pt.user_id = u.id) AS trade_count,
      (SELECT count(*) FROM public.paper_positions pp WHERE pp.user_id = u.id) AS open_positions,
      EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = u.id) AS is_admin_user
    FROM auth.users u
    LEFT JOIN public.profiles p ON p.id = u.id
    LEFT JOIN public.user_bans b ON b.user_id = u.id
    LEFT JOIN public.user_subscriptions s ON s.user_id = u.id
    WHERE _search IS NULL OR u.email ILIKE '%' || _search || '%' OR p.full_name ILIKE '%' || _search || '%'
    ORDER BY u.created_at DESC
    LIMIT _limit OFFSET _offset
  ) t;

  RETURN jsonb_build_object('total', total_count, 'users', rows);
END;
$$;

-- ============ ADMIN: user detail ============
CREATE OR REPLACE FUNCTION public.admin_user_detail(_user_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE result jsonb;
BEGIN
  IF NOT public.is_admin(auth.uid()) THEN RAISE EXCEPTION 'forbidden'; END IF;

  SELECT jsonb_build_object(
    'user', jsonb_build_object(
      'id', u.id, 'email', u.email, 'created_at', u.created_at, 'last_sign_in_at', u.last_sign_in_at,
      'full_name', p.full_name, 'avatar_preset', p.avatar_preset
    ),
    'subscription', to_jsonb(s.*),
    'entitlement', to_jsonb(e.*),
    'ban', to_jsonb(b.*),
    'roles', COALESCE((SELECT jsonb_agg(role) FROM public.user_roles WHERE user_id = u.id), '[]'::jsonb),
    'stats', jsonb_build_object(
      'trades', (SELECT count(*) FROM public.paper_trades WHERE user_id = u.id),
      'positions', (SELECT count(*) FROM public.paper_positions WHERE user_id = u.id),
      'open_orders', (SELECT count(*) FROM public.limit_orders WHERE user_id = u.id AND status IN ('pending','open','executing')),
      'total_pnl', (SELECT COALESCE(sum(pnl), 0) FROM public.paper_trades WHERE user_id = u.id)
    )
  ) INTO result
  FROM auth.users u
    LEFT JOIN public.profiles p ON p.id = u.id
    LEFT JOIN public.user_subscriptions s ON s.user_id = u.id
    LEFT JOIN public.user_entitlements e ON e.user_id = u.id
    LEFT JOIN public.user_bans b ON b.user_id = u.id
  WHERE u.id = _user_id;

  RETURN result;
END;
$$;

-- ============ ADMIN: set credits ============
CREATE OR REPLACE FUNCTION public.admin_set_credits(
  _user_id uuid, _daily int, _monthly int, _bonus int, _purchased int
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_admin(auth.uid()) THEN RAISE EXCEPTION 'forbidden'; END IF;

  INSERT INTO public.user_subscriptions (user_id, daily_credits, monthly_credits, bonus_credits, purchased_credits)
  VALUES (_user_id, _daily, _monthly, _bonus, _purchased)
  ON CONFLICT (user_id) DO UPDATE SET
    daily_credits = EXCLUDED.daily_credits,
    monthly_credits = EXCLUDED.monthly_credits,
    bonus_credits = EXCLUDED.bonus_credits,
    purchased_credits = EXCLUDED.purchased_credits,
    updated_at = now();

  PERFORM public.write_admin_audit('set_credits', 'user', _user_id::text,
    jsonb_build_object('daily', _daily, 'monthly', _monthly, 'bonus', _bonus, 'purchased', _purchased));

  RETURN jsonb_build_object('ok', true);
END;
$$;

-- user_subscriptions needs unique constraint on user_id for upsert
CREATE UNIQUE INDEX IF NOT EXISTS user_subscriptions_user_id_uniq ON public.user_subscriptions(user_id);

-- ============ ADMIN: ban / unban ============
CREATE OR REPLACE FUNCTION public.admin_ban_user(_user_id uuid, _reason text DEFAULT NULL, _expires_at timestamptz DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_admin(auth.uid()) THEN RAISE EXCEPTION 'forbidden'; END IF;
  IF public.has_role(_user_id, 'super_admin') THEN RAISE EXCEPTION 'cannot ban super admin'; END IF;

  INSERT INTO public.user_bans (user_id, reason, banned_by, expires_at)
  VALUES (_user_id, _reason, auth.uid(), _expires_at)
  ON CONFLICT (user_id) DO UPDATE SET reason = EXCLUDED.reason, banned_by = EXCLUDED.banned_by, expires_at = EXCLUDED.expires_at, banned_at = now();

  PERFORM public.write_admin_audit('ban_user', 'user', _user_id::text,
    jsonb_build_object('reason', _reason, 'expires_at', _expires_at));
  RETURN jsonb_build_object('ok', true);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_unban_user(_user_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_admin(auth.uid()) THEN RAISE EXCEPTION 'forbidden'; END IF;
  DELETE FROM public.user_bans WHERE user_id = _user_id;
  PERFORM public.write_admin_audit('unban_user', 'user', _user_id::text, '{}'::jsonb);
  RETURN jsonb_build_object('ok', true);
END;
$$;

-- ============ ADMIN: reset portfolio ============
CREATE OR REPLACE FUNCTION public.admin_reset_portfolio(_user_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  trades_count int; positions_count int; orders_count int;
BEGIN
  IF NOT public.is_admin(auth.uid()) THEN RAISE EXCEPTION 'forbidden'; END IF;

  SELECT count(*) INTO trades_count FROM public.paper_trades WHERE user_id = _user_id;
  SELECT count(*) INTO positions_count FROM public.paper_positions WHERE user_id = _user_id;
  SELECT count(*) INTO orders_count FROM public.limit_orders WHERE user_id = _user_id;

  DELETE FROM public.paper_trades WHERE user_id = _user_id;
  DELETE FROM public.paper_positions WHERE user_id = _user_id;
  DELETE FROM public.limit_orders WHERE user_id = _user_id;

  UPDATE public.portfolio_balance SET balance = initial_balance, locked_balance = 0, updated_at = now()
   WHERE user_id = _user_id;

  PERFORM public.write_admin_audit('reset_portfolio', 'user', _user_id::text,
    jsonb_build_object('trades_deleted', trades_count, 'positions_deleted', positions_count, 'orders_deleted', orders_count));
  RETURN jsonb_build_object('ok', true, 'trades_deleted', trades_count, 'positions_deleted', positions_count, 'orders_deleted', orders_count);
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_list_users(text, int, int) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_user_detail(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_set_credits(uuid, int, int, int, int) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_ban_user(uuid, text, timestamptz) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_unban_user(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_reset_portfolio(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_user_banned(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.write_admin_audit(text, text, text, jsonb) TO authenticated;
