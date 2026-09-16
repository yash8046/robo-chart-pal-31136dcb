CREATE OR REPLACE FUNCTION public.claim_daily_mission_bonus()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_date date := (now() + interval '5 hours 30 minutes')::date;
  v_total int;
  v_done int;
  v_result jsonb;
BEGIN
  IF v_user IS NULL THEN
    RETURN jsonb_build_object('error', 'not_authenticated');
  END IF;

  SELECT count(*), count(*) FILTER (WHERE completed)
    INTO v_total, v_done
  FROM public.daily_missions
  WHERE user_id = v_user
    AND mission_date IN (v_date, (v_date - 1));

  IF v_done < 3 THEN
    RETURN jsonb_build_object('error', 'missions_incomplete', 'completed', v_done);
  END IF;

  PERFORM public.ensure_credit_balance(v_user);

  SELECT public.grant_credits_v2(
    v_user,
    'bonus',
    2,
    'daily_mission_bonus',
    'mission_bonus:' || v_date::text,
    'mission_bonus:' || v_user::text || ':' || v_date::text,
    'mission_bonus:' || v_user::text || ':' || v_date::text,
    jsonb_build_object('mission_date', v_date)
  ) INTO v_result;

  PERFORM public.sync_legacy_credit_balance(v_user);

  RETURN jsonb_build_object(
    'success', true,
    'awarded', 2,
    'replayed', coalesce((v_result->>'replayed')::boolean, false),
    'mission_date', v_date
  );
END;
$$;

REVOKE ALL ON FUNCTION public.claim_daily_mission_bonus() FROM public;
GRANT EXECUTE ON FUNCTION public.claim_daily_mission_bonus() TO authenticated;