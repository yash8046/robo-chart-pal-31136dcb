-- Phase D: durable webhook inbox
CREATE TABLE IF NOT EXISTS public.billing_provider_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider TEXT NOT NULL CHECK (provider IN ('razorpay','google_play')),
  provider_event_id TEXT,
  event_type TEXT NOT NULL,
  provider_subscription_id TEXT,
  provider_payment_id TEXT,
  user_id UUID,
  status TEXT NOT NULL DEFAULT 'received'
    CHECK (status IN ('received','processing','processed','retry_pending','failed_permanent')),
  attempt_count INT NOT NULL DEFAULT 0,
  next_retry_at TIMESTAMPTZ,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  processed_at TIMESTAMPTZ,
  last_error TEXT,
  last_error_category TEXT
    CHECK (last_error_category IS NULL OR last_error_category IN ('retryable','non_retryable','mapping_pending')),
  payload JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Provider event id uniqueness (only when we have one)
CREATE UNIQUE INDEX IF NOT EXISTS billing_provider_events_provider_event_uidx
  ON public.billing_provider_events (provider, provider_event_id)
  WHERE provider_event_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS billing_provider_events_retry_idx
  ON public.billing_provider_events (status, next_retry_at)
  WHERE status = 'retry_pending';

CREATE INDEX IF NOT EXISTS billing_provider_events_sub_idx
  ON public.billing_provider_events (provider, provider_subscription_id, status);

-- GRANTS. Service role only — this table must never be exposed to clients.
GRANT ALL ON public.billing_provider_events TO service_role;

ALTER TABLE public.billing_provider_events ENABLE ROW LEVEL SECURITY;

-- Deny-all for authenticated/anon: RLS with zero policies rejects everything.
-- service_role bypasses RLS.
CREATE POLICY "no client access"
  ON public.billing_provider_events
  FOR ALL
  TO authenticated, anon
  USING (false)
  WITH CHECK (false);

-- Timestamp trigger (reuses existing helper if present, otherwise define local one).
CREATE OR REPLACE FUNCTION public.billing_provider_events_touch()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS billing_provider_events_touch_trg ON public.billing_provider_events;
CREATE TRIGGER billing_provider_events_touch_trg
  BEFORE UPDATE ON public.billing_provider_events
  FOR EACH ROW EXECUTE FUNCTION public.billing_provider_events_touch();

-- Claim helper: atomically pick a batch of retry_pending events and flip
-- them to 'processing'. Uses SKIP LOCKED so parallel workers don't collide.
CREATE OR REPLACE FUNCTION public.claim_billing_events(_limit INT DEFAULT 25)
RETURNS SETOF public.billing_provider_events
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ids uuid[];
BEGIN
  SELECT ARRAY(
    SELECT id
    FROM public.billing_provider_events
    WHERE status = 'retry_pending'
      AND (next_retry_at IS NULL OR next_retry_at <= now())
    ORDER BY next_retry_at NULLS FIRST, received_at
    LIMIT GREATEST(1, LEAST(_limit, 100))
    FOR UPDATE SKIP LOCKED
  ) INTO v_ids;

  IF array_length(v_ids, 1) IS NULL THEN
    RETURN;
  END IF;

  RETURN QUERY
  UPDATE public.billing_provider_events
     SET status = 'processing',
         attempt_count = attempt_count + 1,
         updated_at = now()
   WHERE id = ANY(v_ids)
   RETURNING *;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_billing_events(INT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.claim_billing_events(INT) TO service_role;