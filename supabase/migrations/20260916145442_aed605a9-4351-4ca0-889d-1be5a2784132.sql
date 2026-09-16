
REVOKE ALL ON FUNCTION public.request_account_deletion(TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.cancel_my_account_deletion() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.my_account_deletion_request() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_list_deletion_requests(TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_cancel_deletion_request(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_account_deletion(TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_my_account_deletion() TO authenticated;
GRANT EXECUTE ON FUNCTION public.my_account_deletion_request() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_list_deletion_requests(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_cancel_deletion_request(UUID, TEXT) TO authenticated;
