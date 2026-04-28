CREATE TABLE IF NOT EXISTS public.purchases (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id uuid NOT NULL,
  product_id text NOT NULL,
  purchase_token text NOT NULL UNIQUE,
  order_id text,
  type text NOT NULL,
  amount numeric,
  purchase_time timestamp with time zone NOT NULL,
  expiry_time timestamp with time zone,
  status text NOT NULL DEFAULT 'verified',
  raw_response jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT purchases_type_check CHECK (type IN ('one_time', 'subscription'))
);

CREATE INDEX IF NOT EXISTS idx_purchases_user_id ON public.purchases(user_id);
CREATE INDEX IF NOT EXISTS idx_purchases_expiry_time ON public.purchases(expiry_time) WHERE expiry_time IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_purchases_order_id ON public.purchases(order_id) WHERE order_id IS NOT NULL;

ALTER TABLE public.purchases ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users read own purchases" ON public.purchases;
CREATE POLICY "Users read own purchases"
ON public.purchases
FOR SELECT
TO authenticated
USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Service role manages purchases" ON public.purchases;
CREATE POLICY "Service role manages purchases"
ON public.purchases
FOR ALL
TO public
USING (auth.role() = 'service_role')
WITH CHECK (auth.role() = 'service_role');

CREATE OR REPLACE FUNCTION public.update_purchases_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS update_purchases_updated_at ON public.purchases;
CREATE TRIGGER update_purchases_updated_at
BEFORE UPDATE ON public.purchases
FOR EACH ROW
EXECUTE FUNCTION public.update_purchases_updated_at();

CREATE OR REPLACE FUNCTION public.sync_expired_google_play_entitlement(_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _now timestamptz := now();
  _entitlement record;
BEGIN
  IF auth.uid() IS DISTINCT FROM _user_id AND auth.role() <> 'service_role' THEN
    RETURN jsonb_build_object('error', 'forbidden');
  END IF;

  SELECT * INTO _entitlement
  FROM public.user_entitlements
  WHERE user_id = _user_id
  LIMIT 1;

  IF FOUND AND _entitlement.status IN ('active', 'grace')
     AND _entitlement.current_period_end IS NOT NULL
     AND _entitlement.current_period_end <= _now THEN
    UPDATE public.user_entitlements
    SET status = 'expired', updated_at = _now
    WHERE id = _entitlement.id;

    UPDATE public.user_subscriptions
    SET plan = 'starter',
        monthly_credits = 0,
        monthly_credits_used = 0,
        daily_credits = 0,
        daily_credits_used = 0,
        billing_cycle_end = _entitlement.current_period_end,
        updated_at = _now
    WHERE user_id = _user_id
      AND billing_cycle_end IS NOT NULL
      AND billing_cycle_end <= _now;

    RETURN jsonb_build_object('subscriptionActive', false, 'expired', true, 'expiryDate', _entitlement.current_period_end);
  END IF;

  RETURN jsonb_build_object(
    'subscriptionActive', FOUND AND _entitlement.status IN ('active', 'grace') AND (_entitlement.current_period_end IS NULL OR _entitlement.current_period_end > _now),
    'expired', false,
    'expiryDate', CASE WHEN FOUND THEN _entitlement.current_period_end ELSE NULL END
  );
END;
$$;