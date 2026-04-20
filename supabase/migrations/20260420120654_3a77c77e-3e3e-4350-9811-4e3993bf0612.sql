-- ─── 1. notifications table (in-app history) ───
CREATE TABLE public.notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('market_insight','education','price_alert','sip','announcement')),
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  data JSONB,
  read BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users read own notifications"
ON public.notifications FOR SELECT TO authenticated
USING (auth.uid() = user_id);

CREATE POLICY "Users update own notifications"
ON public.notifications FOR UPDATE TO authenticated
USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users delete own notifications"
ON public.notifications FOR DELETE TO authenticated
USING (auth.uid() = user_id);

CREATE POLICY "Service role inserts notifications"
ON public.notifications FOR INSERT TO public
WITH CHECK (auth.role() = 'service_role');

CREATE INDEX idx_notifications_user_created ON public.notifications (user_id, created_at DESC);
CREATE INDEX idx_notifications_user_unread  ON public.notifications (user_id, read);

-- ─── 2. extend notification_preferences ───
ALTER TABLE public.notification_preferences
  ADD COLUMN IF NOT EXISTS market_insights   BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS education         BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS quiet_hours_start INTEGER NOT NULL DEFAULT 22 CHECK (quiet_hours_start BETWEEN 0 AND 23),
  ADD COLUMN IF NOT EXISTS quiet_hours_end   INTEGER NOT NULL DEFAULT 7  CHECK (quiet_hours_end   BETWEEN 0 AND 23),
  ADD COLUMN IF NOT EXISTS daily_cap         INTEGER NOT NULL DEFAULT 5  CHECK (daily_cap BETWEEN 1 AND 20);
