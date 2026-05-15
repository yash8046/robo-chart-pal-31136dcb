GRANT EXECUTE ON FUNCTION public.admin_revenue_summary() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_recent_purchases(integer) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.admin_revenue_summary() FROM anon;
REVOKE EXECUTE ON FUNCTION public.admin_recent_purchases(integer) FROM anon;