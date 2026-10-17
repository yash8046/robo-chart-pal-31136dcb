CREATE TABLE IF NOT EXISTS public.user_signup_platform (
  user_id uuid PRIMARY KEY,
  platform text NOT NULL,
  first_seen_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.user_signup_platform TO service_role;
ALTER TABLE public.user_signup_platform ENABLE ROW LEVEL SECURITY;

INSERT INTO public.user_signup_platform (user_id, platform, first_seen_at)
SELECT DISTINCT ON (user_id) user_id, lower(platform), created_at FROM public.analytics_events
WHERE user_id IS NOT NULL AND platform IS NOT NULL ORDER BY user_id, created_at
ON CONFLICT (user_id) DO NOTHING;

INSERT INTO public.user_signup_platform (user_id, platform, first_seen_at)
SELECT DISTINCT ON (user_id) user_id, lower(platform), created_at FROM public.device_tokens
WHERE user_id IS NOT NULL AND platform IS NOT NULL ORDER BY user_id, created_at
ON CONFLICT (user_id) DO NOTHING;

CREATE OR REPLACE FUNCTION public.set_user_signup_platform()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NEW.user_id IS NOT NULL AND NEW.platform IS NOT NULL THEN
    INSERT INTO public.user_signup_platform (user_id, platform)
    VALUES (NEW.user_id, lower(NEW.platform)) ON CONFLICT (user_id) DO NOTHING;
  END IF;
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION public.set_user_signup_platform() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_signup_platform_analytics ON public.analytics_events;
CREATE TRIGGER trg_signup_platform_analytics AFTER INSERT ON public.analytics_events
FOR EACH ROW EXECUTE FUNCTION public.set_user_signup_platform();
DROP TRIGGER IF EXISTS trg_signup_platform_devices ON public.device_tokens;
CREATE TRIGGER trg_signup_platform_devices AFTER INSERT ON public.device_tokens
FOR EACH ROW EXECUTE FUNCTION public.set_user_signup_platform();

CREATE OR REPLACE FUNCTION public.admin_list_users(_search text DEFAULT NULL::text, _limit integer DEFAULT 50, _offset integer DEFAULT 0)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE total_count int; rows jsonb;
BEGIN
  PERFORM public.assert_permission('panel.read.users');
  SELECT count(*) INTO total_count FROM auth.users u
    LEFT JOIN public.profiles p ON p.id = u.id
  WHERE _search IS NULL OR u.email ILIKE '%'||_search||'%' OR p.full_name ILIKE '%'||_search||'%' OR u.id::text = _search;
  SELECT COALESCE(jsonb_agg(to_jsonb(t)),'[]'::jsonb) INTO rows FROM (
    SELECT u.id, u.email, u.created_at, u.last_sign_in_at, p.full_name, p.avatar_preset,
      COALESCE(sp.platform, 'unknown') AS signup_platform,
      COALESCE(b.user_id IS NOT NULL,false) AS is_banned, b.reason AS ban_reason,
      CASE
        WHEN s.plan IN ('starter_plus','trader','pro') AND s.billing_cycle_end IS NOT NULL AND s.billing_cycle_end <= now()
          THEN 'starter'
        ELSE COALESCE(NULLIF(s.plan, 'free'), 'starter')
      END AS plan,
      s.billing_cycle_end AS plan_expires_at,
      COALESCE(GREATEST(0, cb.daily_credits) + GREATEST(0, cb.monthly_credits) + GREATEST(0, cb.topup_credits)
        + CASE WHEN cb.bonus_expires_at IS NULL OR cb.bonus_expires_at > now() THEN GREATEST(0, cb.bonus_credits) ELSE 0 END, 0) AS total_credits,
      (SELECT count(*) FROM public.paper_trades pt WHERE pt.user_id = u.id) AS trade_count,
      (SELECT count(*) FROM public.paper_positions pp WHERE pp.user_id = u.id) AS open_positions
    FROM auth.users u
    LEFT JOIN public.profiles p ON p.id = u.id
    LEFT JOIN public.user_signup_platform sp ON sp.user_id = u.id
    LEFT JOIN public.user_bans b ON b.user_id = u.id
    LEFT JOIN public.user_subscriptions s ON s.user_id = u.id
    LEFT JOIN public.user_credit_balances cb ON cb.user_id = u.id
    WHERE _search IS NULL OR u.email ILIKE '%'||_search||'%' OR p.full_name ILIKE '%'||_search||'%' OR u.id::text = _search
    ORDER BY u.created_at DESC
    LIMIT least(_limit,5000) OFFSET greatest(_offset,0)
  ) t;
  RETURN jsonb_build_object('rows', rows, 'total', total_count);
END
$function$;