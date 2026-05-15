REVOKE EXECUTE ON FUNCTION public.admin_revenue_summary() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_recent_purchases(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_revenue_summary() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_recent_purchases(integer) TO authenticated;