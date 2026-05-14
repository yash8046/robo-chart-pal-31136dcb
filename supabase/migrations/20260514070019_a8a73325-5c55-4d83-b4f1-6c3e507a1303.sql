CREATE OR REPLACE FUNCTION public.protect_subscription_sensitive_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  -- Allow service_role to change anything
  IF auth.role() = 'service_role' THEN
    RETURN NEW;
  END IF;

  -- Allow admins with the credits.grant permission (covers admin_grant_credits / admin_set_credits)
  IF auth.uid() IS NOT NULL AND public.has_permission(auth.uid(), 'credits.grant') THEN
    RETURN NEW;
  END IF;

  IF NEW.plan IS DISTINCT FROM OLD.plan
     OR NEW.monthly_credits IS DISTINCT FROM OLD.monthly_credits
     OR NEW.daily_credits IS DISTINCT FROM OLD.daily_credits
     OR NEW.bonus_credits IS DISTINCT FROM OLD.bonus_credits
     OR NEW.bonus_credits_expiry IS DISTINCT FROM OLD.bonus_credits_expiry
     OR NEW.billing_cycle_start IS DISTINCT FROM OLD.billing_cycle_start
     OR NEW.billing_cycle_end IS DISTINCT FROM OLD.billing_cycle_end
  THEN
    RAISE EXCEPTION 'Not allowed to modify subscription plan or credit allowances from client';
  END IF;

  RETURN NEW;
END;
$function$;