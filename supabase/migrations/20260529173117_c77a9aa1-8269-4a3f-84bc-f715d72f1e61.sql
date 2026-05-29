
-- Region & display currency on profiles
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS user_region TEXT NOT NULL DEFAULT 'INDIA',
  ADD COLUMN IF NOT EXISTS display_currency TEXT NOT NULL DEFAULT 'INR',
  ADD COLUMN IF NOT EXISTS region_chosen_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS notification_markets TEXT[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS notification_timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata';

-- Validation: only supported values for now (extensible)
DO $$ BEGIN
  ALTER TABLE public.profiles
    ADD CONSTRAINT profiles_user_region_check CHECK (user_region IN ('INDIA','GLOBAL'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE public.profiles
    ADD CONSTRAINT profiles_display_currency_check CHECK (display_currency IN ('INR','USD'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Backfill existing users to INDIA / INR (already covered by defaults, just be explicit)
UPDATE public.profiles SET user_region='INDIA', display_currency='INR' WHERE user_region IS NULL OR display_currency IS NULL;

-- Extend notification_preferences
ALTER TABLE public.notification_preferences
  ADD COLUMN IF NOT EXISTS market_open BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS market_close BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS daily_summary BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS watchlist_alerts BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS limit_filled BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS stop_loss_hit BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS take_profit_hit BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS breaking_news BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS major_price_moves BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS notification_schedules JSONB NOT NULL DEFAULT '{}'::jsonb;
