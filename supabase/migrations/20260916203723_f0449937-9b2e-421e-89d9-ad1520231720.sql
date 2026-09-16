CREATE OR REPLACE FUNCTION public.claim_daily_mission_bonus()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_date date;
  v_total int;
  v_done int;
  v_result jsonb;
BEGIN
  IF v_user IS NULL THEN
    RETURN jsonb_build_object('error', 'not_authenticated');
  END IF;

  -- The client stores missions under its own local date; use the newest set
  -- that is not in the future relative to IST tomorrow.
  SELECT max(mission_date) INTO v_date
  FROM public.daily_missions
  WHERE user_id = v_user
    AND mission_date <= ((now() + interval '5 hours 30 minutes')::date + 1);

  IF v_date IS NULL THEN
    RETURN jsonb_build_object('error', 'no_missions');
  END IF;

  SELECT count(*), count(*) FILTER (WHERE completed)
    INTO v_total, v_done
  FROM public.daily_missions
  WHERE user_id = v_user
    AND mission_date = v_date;

  IF v_total < 3 OR v_done < v_total THEN
    RETURN jsonb_build_object('error', 'missions_incomplete', 'completed', v_done, 'total', v_total);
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