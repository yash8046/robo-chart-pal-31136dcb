CREATE TABLE public.pending_push_notifications (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  token_id UUID NOT NULL REFERENCES public.device_tokens(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 3,
  next_retry_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  last_error TEXT,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

GRANT ALL ON public.pending_push_notifications TO service_role;

ALTER TABLE public.pending_push_notifications ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Service role only"
  ON public.pending_push_notifications FOR ALL
  TO service_role
  USING (true) WITH CHECK (true);

CREATE INDEX idx_pending_push_due ON public.pending_push_notifications(next_retry_at) WHERE attempts < max_attempts;