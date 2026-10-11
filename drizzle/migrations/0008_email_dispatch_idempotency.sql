CREATE TABLE public.email_dispatches (
  idempotency_key text PRIMARY KEY CHECK (char_length(idempotency_key) BETWEEN 8 AND 200),
  template_name text NOT NULL,
  recipient_email text NOT NULL,
  payload_hash text NOT NULL,
  status text NOT NULL CHECK (status IN ('sending','sent','failed','unknown','suppressed','needs_review')),
  owner_token uuid,
  lease_until timestamptz,
  attempts int NOT NULL DEFAULT 0,
  provider_message_id text,
  last_error text,
  first_attempt_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX email_dispatches_recipient_time ON public.email_dispatches (recipient_email, first_attempt_at DESC);
GRANT ALL ON public.email_dispatches TO service_role;
REVOKE ALL ON public.email_dispatches FROM anon, authenticated;
ALTER TABLE public.email_dispatches ENABLE ROW LEVEL SECURITY;

-- Atomically claims the right to send one logical email.
CREATE OR REPLACE FUNCTION public.email_dispatch_claim(
  _key text, _template text, _recipient text, _payload_hash text, _owner uuid, _lease_seconds int DEFAULT 60
) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.email_dispatches%ROWTYPE;
BEGIN
  INSERT INTO email_dispatches(idempotency_key, template_name, recipient_email, payload_hash, status, owner_token, lease_until, attempts)
  VALUES (_key, _template, lower(_recipient), _payload_hash, 'sending', _owner, now() + make_interval(secs => _lease_seconds), 1)
  ON CONFLICT (idempotency_key) DO NOTHING;
  IF FOUND THEN RETURN 'send'; END IF;

  SELECT * INTO r FROM email_dispatches WHERE idempotency_key = _key FOR UPDATE;
  IF r.payload_hash <> _payload_hash OR r.template_name <> _template OR r.recipient_email <> lower(_recipient) THEN RETURN 'conflict'; END IF;
  IF r.status = 'sent' THEN RETURN 'already_sent'; END IF;
  IF r.status IN ('suppressed','needs_review') THEN RETURN r.status; END IF;
  IF r.status = 'sending' AND r.lease_until > now() THEN RETURN 'in_progress'; END IF;
  IF r.attempts >= 5 THEN RETURN 'exhausted'; END IF;
  -- An unknown outcome may already have been delivered. Resend only dedupes
  -- the same key for 24h, so past ~23h a retry could send twice: stop instead.
  IF r.status IN ('unknown','sending') AND r.first_attempt_at < now() - interval '23 hours' THEN
    UPDATE email_dispatches SET status = 'needs_review', owner_token = NULL, updated_at = now() WHERE idempotency_key = _key;
    RETURN 'needs_review';
  END IF;
  UPDATE email_dispatches SET status = 'sending', owner_token = _owner,
    lease_until = now() + make_interval(secs => _lease_seconds), attempts = attempts + 1, updated_at = now()
  WHERE idempotency_key = _key;
  RETURN 'send';
END $$;

CREATE OR REPLACE FUNCTION public.email_dispatch_finish(
  _key text, _owner uuid, _status text, _provider_message_id text DEFAULT NULL, _error text DEFAULT NULL
) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF _status NOT IN ('sent','failed','unknown','suppressed') THEN RAISE EXCEPTION 'bad status'; END IF;
  UPDATE email_dispatches SET status = _status,
    provider_message_id = COALESCE(_provider_message_id, provider_message_id),
    last_error = left(_error, 500), owner_token = NULL, lease_until = NULL,
    sent_at = CASE WHEN _status = 'sent' THEN now() ELSE sent_at END, updated_at = now()
  WHERE idempotency_key = _key AND owner_token = _owner AND status = 'sending';
  RETURN FOUND;
END $$;

REVOKE ALL ON FUNCTION public.email_dispatch_claim(text,text,text,text,uuid,int) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.email_dispatch_finish(text,uuid,text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.email_dispatch_claim(text,text,text,text,uuid,int) TO service_role;
GRANT EXECUTE ON FUNCTION public.email_dispatch_finish(text,uuid,text,text,text) TO service_role;