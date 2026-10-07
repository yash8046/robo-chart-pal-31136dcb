-- Idempotent per-device delivery tracking for all-user (broadcast) sends.
CREATE TABLE public.push_alerts (
  alert_key text PRIMARY KEY,
  category text,
  status text NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress','partial','completed','failed')),
  attempts integer NOT NULL DEFAULT 1,
  last_error text,
  stats jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);
GRANT ALL ON public.push_alerts TO service_role;
ALTER TABLE public.push_alerts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins read push alerts" ON public.push_alerts FOR SELECT TO authenticated USING (public.is_admin(auth.uid()));
GRANT SELECT ON public.push_alerts TO authenticated;

CREATE TABLE public.push_deliveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  alert_key text NOT NULL REFERENCES public.push_alerts(alert_key) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  device_id uuid NOT NULL,
  status text NOT NULL CHECK (status IN ('sent','failed','stale')),
  attempt_count integer NOT NULL DEFAULT 1,
  provider_message_id text,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz,
  CONSTRAINT push_deliveries_alert_user_device_key UNIQUE (alert_key, user_id, device_id)
);
CREATE INDEX push_deliveries_alert_device_idx ON public.push_deliveries (alert_key, device_id);
CREATE INDEX push_deliveries_created_idx ON public.push_deliveries (created_at);
GRANT ALL ON public.push_deliveries TO service_role;
GRANT SELECT ON public.push_deliveries TO authenticated;
ALTER TABLE public.push_deliveries ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins read push deliveries" ON public.push_deliveries FOR SELECT TO authenticated USING (public.is_admin(auth.uid()));