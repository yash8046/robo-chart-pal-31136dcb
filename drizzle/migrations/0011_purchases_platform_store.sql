CREATE OR REPLACE FUNCTION public.purchases_set_platform()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $$
BEGIN
  IF NEW.purchase_token LIKE 'apple:%' THEN
    NEW.platform := 'appstore';
  ELSIF NEW.platform IS NULL THEN
    NEW.platform := CASE WHEN NEW.raw_response->>'provider' = 'razorpay' THEN 'razorpay' ELSE 'playstore' END;
  END IF;
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION public.purchases_set_platform() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_purchases_set_platform ON public.purchases;
CREATE TRIGGER trg_purchases_set_platform BEFORE INSERT OR UPDATE OF purchase_token, platform ON public.purchases
FOR EACH ROW EXECUTE FUNCTION public.purchases_set_platform();
UPDATE public.purchases SET platform = 'appstore' WHERE purchase_token LIKE 'apple:%' AND platform IS DISTINCT FROM 'appstore';
UPDATE public.purchases SET platform = 'playstore' WHERE platform IS NULL AND purchase_token NOT LIKE 'apple:%';