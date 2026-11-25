-- Subscription-based cloud sync (local-first from app versions sending x-sync-policy).
CREATE OR REPLACE FUNCTION public.request_is_local_first()
RETURNS boolean LANGUAGE sql STABLE SET search_path TO 'public'
AS $$
  SELECT COALESCE(NULLIF(current_setting('request.headers', true), '')::json->>'x-sync-policy', '') = 'local-first-v1';
$$;

-- True for older app versions (no marker), service calls, and paid plans.
CREATE OR REPLACE FUNCTION public.can_cloud_sync()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  SELECT NOT public.request_is_local_first()
      OR auth.uid() IS NULL
      OR public.effective_paid_plan(auth.uid()) IS DISTINCT FROM 'starter';
$$;
REVOKE EXECUTE ON FUNCTION public.can_cloud_sync() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_cloud_sync() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.request_is_local_first() TO authenticated, service_role;

-- Gate progress writers: free accounts on local-first versions keep this on the device.
DO $do$
DECLARE f text; def text; gate text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.award_xp(uuid,integer)',
    'public.check_in_streak(uuid)',
    'public.update_mission_progress(uuid,uuid)',
    'public.reroll_daily_mission(uuid,uuid,text,text,text,integer,integer)',
    'public.check_and_increment_xp_cap(uuid,text,integer)'
  ] LOOP
    def := pg_get_functiondef(f::regprocedure);
    IF position('can_cloud_sync' in def) > 0 THEN CONTINUE; END IF;
    gate := CASE WHEN f LIKE '%check_and_increment_xp_cap%'
      THEN E'\n  IF NOT public.can_cloud_sync() THEN RETURN false; END IF;'
      ELSE E'\n  IF NOT public.can_cloud_sync() THEN RETURN jsonb_build_object(''error'', ''local_only''); END IF;' END;
    def := regexp_replace(def, '\nBEGIN', E'\nBEGIN' || gate);
    EXECUTE def;
  END LOOP;

  -- Mission bonus credits stay in the cloud for everyone; local-first free
  -- accounts track missions on the device, so the bonus is claimed for today
  -- (still once per day through the idempotency key).
  def := pg_get_functiondef('public.claim_daily_mission_bonus()'::regprocedure);
  IF position('can_cloud_sync' in def) = 0 THEN
    def := replace(def, 'IF v_date IS NULL THEN',
      'IF NOT public.can_cloud_sync() THEN v_date := (now() AT TIME ZONE ''Asia/Kolkata'')::date; END IF;
  IF v_date IS NULL THEN');
    def := replace(def, 'IF v_total < 3 OR v_done < v_total THEN',
      'IF public.can_cloud_sync() AND (v_total < 3 OR v_done < v_total) THEN');
    EXECUTE def;
  END IF;
END $do$;

-- Direct table writes follow the same rule.
DROP POLICY IF EXISTS "Users insert own missions" ON public.daily_missions;
CREATE POLICY "Users insert own missions" ON public.daily_missions FOR INSERT TO authenticated
WITH CHECK ((auth.uid() = user_id) AND (completed = false) AND (COALESCE(progress, 0) = 0) AND (completed_at IS NULL)
  AND (target >= 1 AND target <= 100)
  AND (mission_date >= ((now() AT TIME ZONE 'UTC')::date - 1)) AND (mission_date <= ((now() AT TIME ZONE 'UTC')::date + 1))
  AND public.can_cloud_sync());

DROP POLICY IF EXISTS "Users insert own starting level" ON public.user_levels;
CREATE POLICY "Users insert own starting level" ON public.user_levels FOR INSERT TO authenticated
WITH CHECK ((auth.uid() = user_id) AND (xp = 0) AND (level = 1) AND public.can_cloud_sync());

DROP POLICY IF EXISTS utc_insert_own ON public.user_tracking_counters;
CREATE POLICY utc_insert_own ON public.user_tracking_counters FOR INSERT TO authenticated
WITH CHECK ((auth.uid() = user_id) AND public.can_cloud_sync());
DROP POLICY IF EXISTS utc_update_own ON public.user_tracking_counters;
CREATE POLICY utc_update_own ON public.user_tracking_counters FOR UPDATE TO authenticated
USING (auth.uid() = user_id) WITH CHECK ((auth.uid() = user_id) AND public.can_cloud_sync());