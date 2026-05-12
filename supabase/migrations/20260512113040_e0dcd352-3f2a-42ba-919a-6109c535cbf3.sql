
REVOKE EXECUTE ON FUNCTION public.admin_ai_usage_summary(integer) FROM public, anon;
REVOKE EXECUTE ON FUNCTION public.admin_recent_ai_usage(integer, text) FROM public, anon;
REVOKE EXECUTE ON FUNCTION public.admin_send_broadcast(text, text, text, jsonb) FROM public, anon;
REVOKE EXECUTE ON FUNCTION public.admin_list_broadcasts(integer) FROM public, anon;
REVOKE EXECUTE ON FUNCTION public.admin_list_audit_logs(integer, integer, text, uuid) FROM public, anon;
REVOKE EXECUTE ON FUNCTION public.admin_list_abuse_reports(text, integer) FROM public, anon;
REVOKE EXECUTE ON FUNCTION public.admin_resolve_abuse_report(uuid, text, text) FROM public, anon;
REVOKE EXECUTE ON FUNCTION public.admin_list_bans(integer) FROM public, anon;

GRANT EXECUTE ON FUNCTION public.admin_ai_usage_summary(integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_recent_ai_usage(integer, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_send_broadcast(text, text, text, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_list_broadcasts(integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_list_audit_logs(integer, integer, text, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_list_abuse_reports(text, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_resolve_abuse_report(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_list_bans(integer) TO authenticated;
