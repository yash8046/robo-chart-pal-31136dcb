
-- Broadcast notifications: one row per shared notification
CREATE TABLE public.broadcast_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  category text NOT NULL,
  title text NOT NULL,
  body text NOT NULL,
  data jsonb DEFAULT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.broadcast_notifications ENABLE ROW LEVEL SECURITY;

-- All authenticated users can read broadcasts
CREATE POLICY "Authenticated read broadcasts"
  ON public.broadcast_notifications FOR SELECT TO authenticated
  USING (true);

-- Only service role can insert/update/delete
CREATE POLICY "Service role manages broadcasts"
  ON public.broadcast_notifications FOR ALL TO public
  USING (auth.role() = 'service_role')
  WITH CHECK (auth.role() = 'service_role');

-- Per-user read tracking for broadcasts
CREATE TABLE public.broadcast_notification_reads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  broadcast_id uuid NOT NULL REFERENCES public.broadcast_notifications(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  read_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (broadcast_id, user_id)
);

ALTER TABLE public.broadcast_notification_reads ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users read own broadcast reads"
  ON public.broadcast_notification_reads FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

CREATE POLICY "Users insert own broadcast reads"
  ON public.broadcast_notification_reads FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

-- Index for fast lookups
CREATE INDEX idx_broadcast_reads_user ON public.broadcast_notification_reads(user_id);
CREATE INDEX idx_broadcast_notifications_created ON public.broadcast_notifications(created_at DESC);

-- Clean up: delete existing duplicated market_insight and education rows from notifications table
DELETE FROM public.notifications WHERE category IN ('market_insight', 'education');

-- Update the cleanup function to also clean broadcast_notifications older than 7 days
CREATE OR REPLACE FUNCTION public.cleanup_old_notifications()
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  DELETE FROM public.notifications WHERE created_at < now() - interval '7 days';
  DELETE FROM public.broadcast_notifications WHERE created_at < now() - interval '7 days';
$$;
