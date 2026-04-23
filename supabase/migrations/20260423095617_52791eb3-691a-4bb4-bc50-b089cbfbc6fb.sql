-- Remove client INSERT/UPDATE policies that allow cap manipulation
DROP POLICY IF EXISTS "Users insert own caps" ON public.daily_xp_caps;
DROP POLICY IF EXISTS "Users update own caps" ON public.daily_xp_caps;

-- Create a security definer function to safely check and increment caps
CREATE OR REPLACE FUNCTION public.check_and_increment_xp_cap(
  _user_id uuid,
  _action_type text,
  _cap integer
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _today date := CURRENT_DATE;
  _current_count integer;
BEGIN
  -- Only allow users to check their own caps
  IF auth.uid() IS DISTINCT FROM _user_id THEN
    RETURN FALSE;
  END IF;

  -- Try to get existing record
  SELECT count INTO _current_count
  FROM daily_xp_caps
  WHERE user_id = _user_id AND cap_date = _today AND action_type = _action_type;

  IF NOT FOUND THEN
    -- First action today, insert with count=1
    INSERT INTO daily_xp_caps (user_id, cap_date, action_type, count)
    VALUES (_user_id, _today, _action_type, 1);
    RETURN TRUE;
  END IF;

  IF _current_count >= _cap THEN
    RETURN FALSE;
  END IF;

  -- Increment
  UPDATE daily_xp_caps
  SET count = _current_count + 1, updated_at = now()
  WHERE user_id = _user_id AND cap_date = _today AND action_type = _action_type;

  RETURN TRUE;
END;
$$;