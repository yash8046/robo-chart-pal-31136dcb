INSERT INTO public.role_permissions (role, permission)
VALUES ('super_admin','panel.read.deletions'), ('admin','panel.read.deletions'),
       ('support','panel.read.deletions'), ('moderator','panel.read.deletions'),
       ('super_admin','deletions.revoke'), ('admin','deletions.revoke')
ON CONFLICT DO NOTHING;

CREATE OR REPLACE FUNCTION public.admin_list_deletion_requests(_status text DEFAULT 'pending'::text)
 RETURNS TABLE(id uuid, user_id uuid, email text, reason text, status text, requested_at timestamp with time zone, scheduled_purge_at timestamp with time zone, cancelled_at timestamp with time zone, completed_at timestamp with time zone, platform text, days_remaining integer, display_name text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM public.assert_permission('panel.read.deletions');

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
$function$;

CREATE OR REPLACE FUNCTION public.admin_cancel_deletion_request(_request_id uuid, _reason text DEFAULT NULL::text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE _n INT;
BEGIN
  PERFORM public.assert_permission('deletions.revoke');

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
$function$;