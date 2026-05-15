DO $$
BEGIN
  PERFORM set_config('request.jwt.claim.role', 'service_role', true);
  UPDATE public.purchases SET verified_server_side = true
   WHERE status IN ('verified','credited','credited_pending_verification') AND verified_server_side = false;
  UPDATE public.google_play_purchases SET verified_server_side = true
   WHERE consumed = true AND verified_server_side = false;
END $$;