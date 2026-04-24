CREATE OR REPLACE FUNCTION public.enforce_sip_plan_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _plan text;
  _active_count integer;
BEGIN
  SELECT plan INTO _plan
  FROM public.user_subscriptions
  WHERE user_id = NEW.user_id
  LIMIT 1;

  IF COALESCE(_plan, 'starter') = 'starter' THEN
    SELECT count(*) INTO _active_count
    FROM public.sip_plans
    WHERE user_id = NEW.user_id
      AND status = 'active';

    IF _active_count >= 5 AND NEW.status = 'active' THEN
      RAISE EXCEPTION 'Free plan limit reached. Upgrade for unlimited SIPs.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS enforce_sip_plan_limit_before_insert ON public.sip_plans;
CREATE TRIGGER enforce_sip_plan_limit_before_insert
BEFORE INSERT ON public.sip_plans
FOR EACH ROW
EXECUTE FUNCTION public.enforce_sip_plan_limit();