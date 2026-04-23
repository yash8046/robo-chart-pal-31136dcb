-- ============================================================
-- 1. user_credits: Remove client UPDATE (managed via edge fn)
-- ============================================================
DROP POLICY IF EXISTS "Users update own credits" ON public.user_credits;

-- ============================================================
-- 2. user_levels: Remove client UPDATE, add server-side RPC
-- ============================================================
DROP POLICY IF EXISTS "Users update own level" ON public.user_levels;

CREATE OR REPLACE FUNCTION public.award_xp(
  _user_id uuid,
  _amount integer
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _current_xp integer;
  _current_level integer;
  _new_xp integer;
  _new_level integer;
  _new_tag text;
  _xp_for_level numeric;
BEGIN
  IF auth.uid() IS DISTINCT FROM _user_id THEN
    RETURN jsonb_build_object('error', 'forbidden');
  END IF;
  IF _amount <= 0 THEN
    RETURN jsonb_build_object('error', 'invalid amount');
  END IF;

  SELECT xp, level INTO _current_xp, _current_level
  FROM user_levels WHERE user_id = _user_id;

  IF NOT FOUND THEN
    INSERT INTO user_levels (user_id, xp, level, tag)
    VALUES (_user_id, _amount, 1, 'Beginner');
    _current_xp := 0;
    _current_level := 1;
  END IF;

  _new_xp := COALESCE(_current_xp, 0) + _amount;

  -- Calculate level from XP: threshold = 50 * level^1.5
  _new_level := 1;
  LOOP
    _xp_for_level := 50.0 * power(_new_level::numeric, 1.5);
    EXIT WHEN _new_xp < _xp_for_level OR _new_level >= 100;
    _new_level := _new_level + 1;
  END LOOP;

  -- Determine tag
  _new_tag := CASE
    WHEN _new_level >= 90 THEN 'Legend'
    WHEN _new_level >= 70 THEN 'Expert'
    WHEN _new_level >= 50 THEN 'Pro'
    WHEN _new_level >= 30 THEN 'Intermediate'
    WHEN _new_level >= 15 THEN 'Amateur'
    WHEN _new_level >= 5  THEN 'Rookie'
    ELSE 'Beginner'
  END;

  UPDATE user_levels
  SET xp = _new_xp, level = _new_level, tag = _new_tag, updated_at = now()
  WHERE user_id = _user_id;

  RETURN jsonb_build_object(
    'xp', _new_xp, 'level', _new_level, 'tag', _new_tag,
    'prev_level', COALESCE(_current_level, 1)
  );
END;
$$;

-- ============================================================
-- 3. user_streaks: Remove client UPDATE, add server-side RPC
-- ============================================================
DROP POLICY IF EXISTS "Users update own streak" ON public.user_streaks;

CREATE OR REPLACE FUNCTION public.check_in_streak(_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _data record;
  _today date := CURRENT_DATE;
  _yesterday date := CURRENT_DATE - 1;
  _new_streak integer;
  _new_longest integer;
BEGIN
  IF auth.uid() IS DISTINCT FROM _user_id THEN
    RETURN jsonb_build_object('error', 'forbidden');
  END IF;

  SELECT * INTO _data FROM user_streaks WHERE user_id = _user_id;

  IF NOT FOUND THEN
    INSERT INTO user_streaks (user_id, current_streak, longest_streak, last_login_date)
    VALUES (_user_id, 1, 1, _today);
    RETURN jsonb_build_object('current_streak', 1, 'longest_streak', 1, 'already_checked_in', false);
  END IF;

  IF _data.last_login_date = _today THEN
    RETURN jsonb_build_object(
      'current_streak', _data.current_streak,
      'longest_streak', _data.longest_streak,
      'already_checked_in', true
    );
  END IF;

  IF _data.last_login_date = _yesterday THEN
    _new_streak := _data.current_streak + 1;
  ELSE
    _new_streak := 1;
  END IF;

  _new_longest := GREATEST(_data.longest_streak, _new_streak);

  UPDATE user_streaks
  SET current_streak = _new_streak, longest_streak = _new_longest,
      last_login_date = _today, updated_at = now()
  WHERE user_id = _user_id;

  RETURN jsonb_build_object(
    'current_streak', _new_streak,
    'longest_streak', _new_longest,
    'already_checked_in', false
  );
END;
$$;

-- ============================================================
-- 4. daily_missions: Remove client UPDATE, add server-side RPC
-- ============================================================
DROP POLICY IF EXISTS "Users update own missions" ON public.daily_missions;

CREATE OR REPLACE FUNCTION public.update_mission_progress(
  _user_id uuid,
  _mission_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _mission record;
  _new_progress integer;
  _just_completed boolean;
BEGIN
  IF auth.uid() IS DISTINCT FROM _user_id THEN
    RETURN jsonb_build_object('error', 'forbidden');
  END IF;

  SELECT * INTO _mission FROM daily_missions
  WHERE id = _mission_id AND user_id = _user_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'not found');
  END IF;

  IF _mission.completed THEN
    RETURN jsonb_build_object('already_completed', true, 'progress', _mission.progress);
  END IF;

  _new_progress := LEAST(_mission.progress + 1, _mission.target);
  _just_completed := _new_progress >= _mission.target;

  UPDATE daily_missions
  SET progress = _new_progress,
      completed = _just_completed,
      completed_at = CASE WHEN _just_completed THEN now() ELSE NULL END
  WHERE id = _mission_id AND user_id = _user_id;

  RETURN jsonb_build_object(
    'progress', _new_progress,
    'completed', _just_completed,
    'xp_reward', CASE WHEN _just_completed THEN _mission.xp_reward ELSE 0 END
  );
END;
$$;

-- ============================================================
-- 5. user_subscriptions: Already has protect_subscription_sensitive_fields trigger
--    but let's also tighten to only allow usage counter columns
-- ============================================================
-- The existing trigger already blocks plan/credits changes from non-service-role.
-- No additional changes needed since the trigger provides the protection.