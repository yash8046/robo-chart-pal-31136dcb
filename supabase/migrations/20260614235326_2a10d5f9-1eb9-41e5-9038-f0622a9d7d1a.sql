ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS chart_ui_prefs jsonb NOT NULL DEFAULT '{}'::jsonb;