
ALTER TABLE public.notification_preferences
  ADD COLUMN IF NOT EXISTS user_timezone text NOT NULL DEFAULT 'Asia/Kolkata',
  ADD COLUMN IF NOT EXISTS notifications_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS selected_notification_markets text[] NOT NULL DEFAULT ARRAY['IN','US','CRYPTO']::text[],
  ADD COLUMN IF NOT EXISTS market_schedule_preferences jsonb NOT NULL DEFAULT jsonb_build_object(
    'IN', jsonb_build_object('pre_open_15', true, 'open', true, 'post_open_30', false, 'hourly', false, 'midday', true, 'pre_close_60', true, 'close', true, 'eod_summary', true),
    'US', jsonb_build_object('pre_open_15', true, 'open', true, 'post_open_30', false, 'hourly', false, 'midday', false, 'pre_close_60', true, 'close', true, 'eod_summary', true),
    'CRYPTO', jsonb_build_object('daily_summary', true)
  ),
  ADD COLUMN IF NOT EXISTS top_gainers_frequency text NOT NULL DEFAULT 'open_close',
  ADD COLUMN IF NOT EXISTS top_losers_frequency text NOT NULL DEFAULT 'off',
  ADD COLUMN IF NOT EXISTS portfolio_updates boolean NOT NULL DEFAULT true;

-- Allowed frequency values
ALTER TABLE public.notification_preferences
  DROP CONSTRAINT IF EXISTS notification_preferences_top_gainers_freq_chk;
ALTER TABLE public.notification_preferences
  ADD CONSTRAINT notification_preferences_top_gainers_freq_chk
  CHECK (top_gainers_frequency IN ('off','open','30m','1h','2h','eod','open_close'));

ALTER TABLE public.notification_preferences
  DROP CONSTRAINT IF EXISTS notification_preferences_top_losers_freq_chk;
ALTER TABLE public.notification_preferences
  ADD CONSTRAINT notification_preferences_top_losers_freq_chk
  CHECK (top_losers_frequency IN ('off','open','30m','1h','2h','eod','open_close'));
