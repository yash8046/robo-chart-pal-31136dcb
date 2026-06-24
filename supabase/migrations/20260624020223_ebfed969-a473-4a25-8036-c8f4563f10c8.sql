
-- 1) profiles: watermark columns
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS highest_achievement_profit numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS current_achievement_profit numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS achievement_profit_last_recalc timestamptz;

-- 2) per-user tracking counters (cloud replacement for localStorage)
CREATE TABLE IF NOT EXISTS public.user_tracking_counters (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  key text NOT NULL,
  value bigint NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, key)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.user_tracking_counters TO authenticated;
GRANT ALL ON public.user_tracking_counters TO service_role;
ALTER TABLE public.user_tracking_counters ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "utc_select_own" ON public.user_tracking_counters;
DROP POLICY IF EXISTS "utc_insert_own" ON public.user_tracking_counters;
DROP POLICY IF EXISTS "utc_update_own" ON public.user_tracking_counters;
DROP POLICY IF EXISTS "utc_admin_all" ON public.user_tracking_counters;
CREATE POLICY "utc_select_own" ON public.user_tracking_counters FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "utc_insert_own" ON public.user_tracking_counters FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "utc_update_own" ON public.user_tracking_counters FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "utc_admin_all" ON public.user_tracking_counters FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'super_admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'super_admin'));

-- 3) daily mission state
CREATE TABLE IF NOT EXISTS public.user_daily_missions_state (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  mission_date date NOT NULL,
  mission_id text NOT NULL,
  progress integer NOT NULL DEFAULT 0,
  target integer NOT NULL DEFAULT 1,
  completed_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, mission_date, mission_id)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.user_daily_missions_state TO authenticated;
GRANT ALL ON public.user_daily_missions_state TO service_role;
ALTER TABLE public.user_daily_missions_state ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "udms_select_own" ON public.user_daily_missions_state;
DROP POLICY IF EXISTS "udms_insert_own" ON public.user_daily_missions_state;
DROP POLICY IF EXISTS "udms_update_own" ON public.user_daily_missions_state;
DROP POLICY IF EXISTS "udms_admin_all" ON public.user_daily_missions_state;
CREATE POLICY "udms_select_own" ON public.user_daily_missions_state FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "udms_insert_own" ON public.user_daily_missions_state FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "udms_update_own" ON public.user_daily_missions_state FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "udms_admin_all" ON public.user_daily_missions_state FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'super_admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'super_admin'));

-- 4) Recalc RPC — returns named columns aliased to avoid PL/pgSQL ambiguity.
CREATE OR REPLACE FUNCTION public.recalc_achievement_profit(
  _user_id uuid,
  _extra_realized numeric DEFAULT 0,
  _extra_unrealized numeric DEFAULT 0
)
RETURNS TABLE (
  out_highest numeric,
  out_current numeric,
  out_last_recalc timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_realized numeric := 0;
  v_unrealized numeric := 0;
  v_current numeric := 0;
BEGIN
  SELECT COALESCE(SUM(pt.realized_pnl), 0) INTO v_realized
    FROM public.paper_trades pt
    WHERE pt.user_id = _user_id AND pt.realized_pnl IS NOT NULL;

  SELECT COALESCE(SUM(
    CASE
      WHEN LOWER(COALESCE(pp.side,'long')) IN ('short','sell') THEN (pp.entry_price - pp.current_price) * pp.quantity
      ELSE (pp.current_price - pp.entry_price) * pp.quantity
    END
  ), 0) INTO v_unrealized
    FROM public.paper_positions pp
    WHERE pp.user_id = _user_id AND pp.current_price IS NOT NULL AND pp.entry_price IS NOT NULL;

  v_current := v_realized + COALESCE(_extra_realized, 0) + v_unrealized + COALESCE(_extra_unrealized, 0);

  UPDATE public.profiles AS pr
    SET current_achievement_profit = v_current,
        highest_achievement_profit = GREATEST(COALESCE(pr.highest_achievement_profit, 0), v_current),
        achievement_profit_last_recalc = now()
    WHERE pr.id = _user_id;

  RETURN QUERY
    SELECT pr.highest_achievement_profit, pr.current_achievement_profit, pr.achievement_profit_last_recalc
    FROM public.profiles pr WHERE pr.id = _user_id;
END;
$$;
GRANT EXECUTE ON FUNCTION public.recalc_achievement_profit(uuid, numeric, numeric) TO authenticated, service_role;

-- 5) Bulk recalc — admin only
CREATE OR REPLACE FUNCTION public.recalc_achievement_profit_all()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid;
  v_count integer := 0;
BEGIN
  IF NOT (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'super_admin')) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;
  FOR v_uid IN SELECT id FROM public.profiles LOOP
    PERFORM public.recalc_achievement_profit(v_uid, 0, 0);
    v_count := v_count + 1;
  END LOOP;
  RETURN v_count;
END;
$$;
GRANT EXECUTE ON FUNCTION public.recalc_achievement_profit_all() TO authenticated, service_role;

-- 6) Admin overrides
CREATE OR REPLACE FUNCTION public.admin_force_unlock_achievement(_user_id uuid, _achievement_id text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'super_admin')) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;
  INSERT INTO public.user_achievements (user_id, achievement_id, unlocked_at)
    VALUES (_user_id, _achievement_id, now())
    ON CONFLICT (user_id, achievement_id) DO NOTHING;
END;
$$;
GRANT EXECUTE ON FUNCTION public.admin_force_unlock_achievement(uuid, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.admin_reset_achievement(_user_id uuid, _achievement_id text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'super_admin')) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;
  DELETE FROM public.user_achievements WHERE user_id = _user_id AND achievement_id = _achievement_id;
END;
$$;
GRANT EXECUTE ON FUNCTION public.admin_reset_achievement(uuid, text) TO authenticated, service_role;

-- 7) Trigger: recalc watermark on paper_trades change
CREATE OR REPLACE FUNCTION public.trg_recalc_achievement_on_trade()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.recalc_achievement_profit(NEW.user_id, 0, 0);
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_recalc_achievement_profit_paper_trades ON public.paper_trades;
CREATE TRIGGER trg_recalc_achievement_profit_paper_trades
  AFTER INSERT OR UPDATE OF realized_pnl ON public.paper_trades
  FOR EACH ROW EXECUTE FUNCTION public.trg_recalc_achievement_on_trade();

-- 8) Backfill watermark for all existing users
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT id FROM public.profiles LOOP
    PERFORM public.recalc_achievement_profit(r.id, 0, 0);
  END LOOP;
END $$;
