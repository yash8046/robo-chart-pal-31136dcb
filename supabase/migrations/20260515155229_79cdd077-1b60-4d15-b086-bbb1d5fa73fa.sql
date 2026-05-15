
DO $$
BEGIN
  PERFORM set_config('request.jwt.claim.role', 'service_role', true);

  INSERT INTO public.purchase_testers (user_id, note)
  VALUES ('4721380c-54d9-433b-8a5a-1797785abf36', 'Owner/test account')
  ON CONFLICT (user_id) DO NOTHING;

  UPDATE public.purchases
  SET environment = 'test',
      purchase_type = 'sandbox',
      is_test = true,
      verified_server_side = true,
      updated_at = now()
  WHERE user_id = '4721380c-54d9-433b-8a5a-1797785abf36';

  UPDATE public.google_play_purchases
  SET environment = 'test',
      purchase_type = 'sandbox',
      is_test = true,
      verified_server_side = true,
      updated_at = now()
  WHERE user_id = '4721380c-54d9-433b-8a5a-1797785abf36';
END $$;
