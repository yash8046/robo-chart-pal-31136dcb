
CREATE OR REPLACE FUNCTION public.admin_list_user_regions(
  _search text DEFAULT NULL,
  _region text DEFAULT NULL,
  _limit int DEFAULT 50,
  _offset int DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE total_count int; rows jsonb;
BEGIN
  PERFORM public.assert_permission('panel.read.users');

  SELECT count(*) INTO total_count
  FROM auth.users u
  LEFT JOIN public.profiles p ON p.id = u.id
  WHERE (_search IS NULL OR u.email ILIKE '%'||_search||'%' OR p.full_name ILIKE '%'||_search||'%')
    AND (_region IS NULL OR COALESCE(p.user_region,'INDIA') = _region);

  SELECT COALESCE(jsonb_agg(to_jsonb(t)),'[]'::jsonb) INTO rows FROM (
    SELECT
      u.id,
      u.email,
      u.created_at,
      u.last_sign_in_at,
      p.full_name,
      p.country,
      p.contact_number,
      p.gender,
      p.preferred_language,
      p.theme_preference,
      COALESCE(p.user_region, 'INDIA') AS user_region,
      COALESCE(p.display_currency, 'INR') AS display_currency,
      p.region_chosen_at,
      COALESCE(p.notification_markets, ARRAY[]::text[]) AS notification_markets,
      COALESCE(p.notification_timezone, 'Asia/Kolkata') AS notification_timezone,
      COALESCE(p.onboarding_completed, false) AS onboarding_completed,
      p.onboarding_completed_at
    FROM auth.users u
    LEFT JOIN public.profiles p ON p.id = u.id
    WHERE (_search IS NULL OR u.email ILIKE '%'||_search||'%' OR p.full_name ILIKE '%'||_search||'%')
      AND (_region IS NULL OR COALESCE(p.user_region,'INDIA') = _region)
    ORDER BY u.created_at DESC
    LIMIT least(_limit, 5000) OFFSET greatest(_offset, 0)
  ) t;

  RETURN jsonb_build_object('rows', rows, 'total', total_count);
END $$;

REVOKE EXECUTE ON FUNCTION public.admin_list_user_regions(text, text, int, int) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_list_user_regions(text, text, int, int) TO service_role;

CREATE OR REPLACE FUNCTION public.admin_user_region_stats()
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE result jsonb;
BEGIN
  PERFORM public.assert_permission('panel.read.users');
  SELECT jsonb_build_object(
    'total_users', (SELECT count(*) FROM auth.users),
    'by_region', (
      SELECT COALESCE(jsonb_object_agg(region, c),'{}'::jsonb)
      FROM (
        SELECT COALESCE(p.user_region,'UNSET') AS region, count(*)::int AS c
        FROM auth.users u LEFT JOIN public.profiles p ON p.id = u.id
        GROUP BY 1
      ) x
    ),
    'by_currency', (
      SELECT COALESCE(jsonb_object_agg(cur, c),'{}'::jsonb)
      FROM (
        SELECT COALESCE(p.display_currency,'UNSET') AS cur, count(*)::int AS c
        FROM auth.users u LEFT JOIN public.profiles p ON p.id = u.id
        GROUP BY 1
      ) x
    ),
    'by_market', (
      SELECT COALESCE(jsonb_object_agg(mkt, c),'{}'::jsonb)
      FROM (
        SELECT unnest(COALESCE(p.notification_markets, ARRAY[]::text[])) AS mkt, count(*)::int AS c
        FROM public.profiles p
        GROUP BY 1
      ) x
    ),
    'onboarded', (SELECT count(*)::int FROM public.profiles WHERE onboarding_completed = true),
    'region_chosen', (SELECT count(*)::int FROM public.profiles WHERE region_chosen_at IS NOT NULL)
  ) INTO result;
  RETURN result;
END $$;

REVOKE EXECUTE ON FUNCTION public.admin_user_region_stats() FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_user_region_stats() TO service_role;
