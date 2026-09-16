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
         p.full_name
    FROM public.account_deletion_requests r
    LEFT JOIN public.profiles p ON p.id = r.user_id
   WHERE (_status IS NULL OR _status = 'all' OR r.status = _status)
   ORDER BY r.scheduled_purge_at ASC;
END;
$function$;