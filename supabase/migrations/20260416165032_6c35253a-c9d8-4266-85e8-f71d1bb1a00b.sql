
-- Add avatar_preset column to profiles
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS avatar_preset text DEFAULT 'default';

-- Daily streak tracking
CREATE TABLE public.user_streaks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  current_streak integer NOT NULL DEFAULT 0,
  longest_streak integer NOT NULL DEFAULT 0,
  last_login_date date NOT NULL DEFAULT CURRENT_DATE,
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

ALTER TABLE public.user_streaks ENABLE ROW LEVEL SECURITY;

CREATE UNIQUE INDEX idx_user_streaks_user_id ON public.user_streaks(user_id);

CREATE POLICY "Users read own streak" ON public.user_streaks FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "Users insert own streak" ON public.user_streaks FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users update own streak" ON public.user_streaks FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- Daily missions
CREATE TABLE public.daily_missions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  mission_date date NOT NULL DEFAULT CURRENT_DATE,
  mission_id text NOT NULL,
  title text NOT NULL,
  description text NOT NULL,
  target integer NOT NULL DEFAULT 1,
  progress integer NOT NULL DEFAULT 0,
  xp_reward integer NOT NULL DEFAULT 20,
  completed boolean NOT NULL DEFAULT false,
  completed_at timestamp with time zone,
  created_at timestamp with time zone NOT NULL DEFAULT now()
);

ALTER TABLE public.daily_missions ENABLE ROW LEVEL SECURITY;

CREATE INDEX idx_daily_missions_user_date ON public.daily_missions(user_id, mission_date);

CREATE POLICY "Users read own missions" ON public.daily_missions FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "Users insert own missions" ON public.daily_missions FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users update own missions" ON public.daily_missions FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- Daily XP caps tracking
CREATE TABLE public.daily_xp_caps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  cap_date date NOT NULL DEFAULT CURRENT_DATE,
  action_type text NOT NULL,
  count integer NOT NULL DEFAULT 0,
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

ALTER TABLE public.daily_xp_caps ENABLE ROW LEVEL SECURITY;

CREATE UNIQUE INDEX idx_daily_xp_caps_unique ON public.daily_xp_caps(user_id, cap_date, action_type);

CREATE POLICY "Users read own caps" ON public.daily_xp_caps FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "Users insert own caps" ON public.daily_xp_caps FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users update own caps" ON public.daily_xp_caps FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
