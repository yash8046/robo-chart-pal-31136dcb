
CREATE OR REPLACE FUNCTION public.check_in_streak(_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  today_ist date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  yesterday_ist date := today_ist - 1;
  cur_streak int := 1;
  best_streak int := 1;
  last_check date;
BEGIN
  PERFORM public.assert_not_banned(_user_id);
  IF _user_id <> auth.uid() AND NOT public.is_admin(auth.uid()) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  SELECT current_streak, longest_streak, last_login_date
    INTO cur_streak, best_streak, last_check
  FROM public.user_streaks
  WHERE user_id = _user_id;

  IF last_check = today_ist THEN
    RETURN jsonb_build_object(
      'already_checked_in', true,
      'current_streak', COALESCE(cur_streak, 1),
      'longest_streak', COALESCE(best_streak, 1)
    );
  END IF;

  IF last_check = yesterday_ist THEN
    cur_streak := COALESCE(cur_streak, 0) + 1;
  ELSE
    cur_streak := 1;
  END IF;
  best_streak := GREATEST(COALESCE(best_streak, 0), cur_streak);

  INSERT INTO public.user_streaks (user_id, current_streak, longest_streak, last_login_date)
  VALUES (_user_id, cur_streak, best_streak, today_ist)
  ON CONFLICT (user_id) DO UPDATE SET
    current_streak = EXCLUDED.current_streak,
    longest_streak = EXCLUDED.longest_streak,
    last_login_date = EXCLUDED.last_login_date,
    updated_at = now();

  RETURN jsonb_build_object(
    'already_checked_in', false,
    'current_streak', cur_streak,
    'longest_streak', best_streak
  );
END;
$function$;
