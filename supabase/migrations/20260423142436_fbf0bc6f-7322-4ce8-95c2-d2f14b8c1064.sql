
CREATE OR REPLACE FUNCTION public.award_xp(_user_id uuid, _amount integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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

  -- Calculate level from XP: threshold = 50 * level^1.5, NO cap
  _new_level := 1;
  LOOP
    _xp_for_level := 50.0 * power(_new_level::numeric, 1.5);
    EXIT WHEN _new_xp < _xp_for_level;
    _new_level := _new_level + 1;
  END LOOP;

  -- Determine tag with extended tiers for infinite progression
  _new_tag := CASE
    WHEN _new_level >= 200 THEN 'Immortal'
    WHEN _new_level >= 150 THEN 'Mythic'
    WHEN _new_level >= 100 THEN 'Grandmaster'
    WHEN _new_level >= 75 THEN 'Master'
    WHEN _new_level >= 50 THEN 'Expert'
    WHEN _new_level >= 30 THEN 'Pro'
    WHEN _new_level >= 15 THEN 'Intermediate'
    WHEN _new_level >= 8  THEN 'Amateur'
    WHEN _new_level >= 3  THEN 'Rookie'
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
$function$;
