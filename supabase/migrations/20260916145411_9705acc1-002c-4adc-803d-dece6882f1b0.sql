
CREATE TABLE IF NOT EXISTS public.account_deletion_requests (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT,
  reason TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  scheduled_purge_at TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '30 days'),
  cancelled_at TIMESTAMPTZ,
  cancelled_by UUID,
  cancel_reason TEXT,
  completed_at TIMESTAMPTZ,
  platform TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT account_deletion_requests_status_chk CHECK (status IN ('pending','cancelled','completed'))
);

CREATE UNIQUE INDEX IF NOT EXISTS account_deletion_requests_one_pending
  ON public.account_deletion_requests (user_id) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS account_deletion_requests_due
  ON public.account_deletion_requests (scheduled_purge_at) WHERE status = 'pending';

GRANT SELECT, INSERT ON public.account_deletion_requests TO authenticated;
GRANT ALL ON public.account_deletion_requests TO service_role;

ALTER TABLE public.account_deletion_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users view own deletion requests" ON public.account_deletion_requests;
CREATE POLICY "Users view own deletion requests"
  ON public.account_deletion_requests FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'moderator') OR public.has_role(auth.uid(), 'support'));

CREATE OR REPLACE FUNCTION public.request_account_deletion(_reason TEXT DEFAULT NULL, _platform TEXT DEFAULT NULL)
RETURNS public.account_deletion_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _uid UUID := auth.uid();
  _row public.account_deletion_requests;
  _email TEXT;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;

  SELECT r.* INTO _row FROM public.account_deletion_requests r
   WHERE r.user_id = _uid AND r.status = 'pending' LIMIT 1;
  IF FOUND THEN RETURN _row; END IF;

  SELECT u.email INTO _email FROM auth.users u WHERE u.id = _uid;

  INSERT INTO public.account_deletion_requests (user_id, email, reason, platform)
  VALUES (_uid, _email, NULLIF(btrim(coalesce(_reason,'')), ''), NULLIF(btrim(coalesce(_platform,'')), ''))
  RETURNING * INTO _row;

  RETURN _row;
END;
$$;

CREATE OR REPLACE FUNCTION public.cancel_my_account_deletion()
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _uid UUID := auth.uid();
  _n INT;
BEGIN
  IF _uid IS NULL THEN RETURN FALSE; END IF;
  UPDATE public.account_deletion_requests
     SET status = 'cancelled', cancelled_at = now(), cancelled_by = _uid,
         cancel_reason = 'Cancelled by user', updated_at = now()
   WHERE user_id = _uid AND status = 'pending';
  GET DIAGNOSTICS _n = ROW_COUNT;
  RETURN _n > 0;
END;
$$;

CREATE OR REPLACE FUNCTION public.my_account_deletion_request()
RETURNS public.account_deletion_requests
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT r.* FROM public.account_deletion_requests r
   WHERE r.user_id = auth.uid() AND r.status = 'pending'
   ORDER BY r.requested_at DESC LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.admin_list_deletion_requests(_status TEXT DEFAULT 'pending')
RETURNS TABLE (
  id UUID, user_id UUID, email TEXT, reason TEXT, status TEXT,
  requested_at TIMESTAMPTZ, scheduled_purge_at TIMESTAMPTZ,
  cancelled_at TIMESTAMPTZ, completed_at TIMESTAMPTZ, platform TEXT,
  days_remaining INT, display_name TEXT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'moderator') OR public.has_role(auth.uid(), 'support')) THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;

  RETURN QUERY
  SELECT r.id, r.user_id, r.email, r.reason, r.status,
         r.requested_at, r.scheduled_purge_at, r.cancelled_at, r.completed_at, r.platform,
         GREATEST(0, CEIL(EXTRACT(EPOCH FROM (r.scheduled_purge_at - now())) / 86400.0))::INT,
         p.display_name
    FROM public.account_deletion_requests r
    LEFT JOIN public.profiles p ON p.user_id = r.user_id
   WHERE (_status IS NULL OR _status = 'all' OR r.status = _status)
   ORDER BY r.scheduled_purge_at ASC;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_cancel_deletion_request(_request_id UUID, _reason TEXT DEFAULT NULL)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE _n INT;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Forbidden'; END IF;

  UPDATE public.account_deletion_requests
     SET status = 'cancelled', cancelled_at = now(), cancelled_by = auth.uid(),
         cancel_reason = coalesce(NULLIF(btrim(coalesce(_reason,'')),''), 'Cancelled by admin'),
         updated_at = now()
   WHERE id = _request_id AND status = 'pending';
  GET DIAGNOSTICS _n = ROW_COUNT;

  IF _n > 0 THEN
    INSERT INTO public.admin_audit_logs (actor_id, action, target_type, target_id, metadata)
    VALUES (auth.uid(), 'account_deletion.cancel', 'account_deletion_request', _request_id::text,
            jsonb_build_object('reason', _reason));
  END IF;
  RETURN _n > 0;
END;
$$;

REVOKE ALL ON FUNCTION public.request_account_deletion(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.request_account_deletion(TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_my_account_deletion() TO authenticated;
GRANT EXECUTE ON FUNCTION public.my_account_deletion_request() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_list_deletion_requests(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_cancel_deletion_request(UUID, TEXT) TO authenticated;
