CREATE OR REPLACE FUNCTION public.reroll_daily_mission(
  _user_id uuid,
  _mission_db_id uuid,
  _new_mission_id text,
  _new_title text,
  _new_description text,
  _new_target integer,
  _new_xp_reward integer
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _mission record;
BEGIN
  IF auth.uid() IS DISTINCT FROM _user_id THEN
    RETURN jsonb_build_object('error', 'forbidden');
  END IF;

  SELECT * INTO _mission FROM daily_missions
  WHERE id = _mission_db_id AND user_id = _user_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'not found');
  END IF;

  -- Only allow reroll if mission has no progress and is not completed
  IF _mission.completed OR _mission.progress > 0 THEN
    RETURN jsonb_build_object('error', 'cannot reroll started mission');
  END IF;

  UPDATE daily_missions
  SET mission_id = _new_mission_id,
      title = _new_title,
      description = _new_description,
      target = _new_target,
      xp_reward = _new_xp_reward,
      progress = 0,
      completed = false,
      completed_at = NULL
  WHERE id = _mission_db_id AND user_id = _user_id;

  RETURN jsonb_build_object('success', true);
END;
$$;