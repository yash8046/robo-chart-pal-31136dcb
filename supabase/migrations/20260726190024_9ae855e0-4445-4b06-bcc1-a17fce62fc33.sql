CREATE TABLE IF NOT EXISTS public.orphan_play_purchases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  purchase_token text NOT NULL UNIQUE,
  product_id text NOT NULL,
  product_type text NOT NULL DEFAULT 'subs',
  order_id text,
  notification_type integer,
  region_code text,
  currency_code text,
  estimated_amount numeric,
  purchase_time timestamptz,
  expiry_time timestamptz,
  play_state text,
  raw jsonb NOT NULL DEFAULT '{}'::jsonb,
  claimed_by uuid,
  claimed_at timestamptz,
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_orphan_play_unclaimed ON public.orphan_play_purchases (last_seen_at DESC) WHERE claimed_by IS NULL;

GRANT SELECT ON public.orphan_play_purchases TO authenticated;
GRANT ALL ON public.orphan_play_purchases TO service_role;

ALTER TABLE public.orphan_play_purchases ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Revenue admins can view orphan purchases"
ON public.orphan_play_purchases FOR SELECT TO authenticated
USING (public.has_permission(auth.uid(), 'panel.read.revenue'));

CREATE OR REPLACE FUNCTION public.record_orphan_play_purchase(
  _purchase_token text,
  _product_id text,
  _product_type text DEFAULT 'subs',
  _order_id text DEFAULT NULL,
  _notification_type integer DEFAULT NULL,
  _region_code text DEFAULT NULL,
  _purchase_time timestamptz DEFAULT NULL,
  _expiry_time timestamptz DEFAULT NULL,
  _play_state text DEFAULT NULL,
  _raw jsonb DEFAULT '{}'::jsonb
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_amount numeric;
  v_currency text;
BEGIN
  SELECT amount, currency_code INTO v_amount, v_currency
  FROM public.plan_prices
  WHERE play_product_id = _product_id
    AND active
    AND country_code = COALESCE(_region_code, 'IN')
  LIMIT 1;

  IF v_amount IS NULL THEN
    SELECT amount, currency_code INTO v_amount, v_currency
    FROM public.plan_prices
    WHERE play_product_id = _product_id AND active AND country_code = 'IN'
    LIMIT 1;
  END IF;

  INSERT INTO public.orphan_play_purchases AS o (
    purchase_token, product_id, product_type, order_id, notification_type,
    region_code, currency_code, estimated_amount, purchase_time, expiry_time, play_state, raw
  ) VALUES (
    _purchase_token, _product_id, COALESCE(_product_type, 'subs'), _order_id, _notification_type,
    _region_code, v_currency, v_amount, _purchase_time, _expiry_time, _play_state, COALESCE(_raw, '{}'::jsonb)
  )
  ON CONFLICT (purchase_token) DO UPDATE SET
    product_id = EXCLUDED.product_id,
    order_id = COALESCE(EXCLUDED.order_id, o.order_id),
    notification_type = COALESCE(EXCLUDED.notification_type, o.notification_type),
    region_code = COALESCE(EXCLUDED.region_code, o.region_code),
    currency_code = COALESCE(EXCLUDED.currency_code, o.currency_code),
    estimated_amount = COALESCE(EXCLUDED.estimated_amount, o.estimated_amount),
    purchase_time = COALESCE(EXCLUDED.purchase_time, o.purchase_time),
    expiry_time = COALESCE(EXCLUDED.expiry_time, o.expiry_time),
    play_state = COALESCE(EXCLUDED.play_state, o.play_state),
    raw = COALESCE(EXCLUDED.raw, o.raw),
    last_seen_at = now();
END;
$$;

CREATE OR REPLACE FUNCTION public.claim_orphan_play_purchase(_purchase_token text, _user_id uuid)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE public.orphan_play_purchases
  SET claimed_by = _user_id, claimed_at = now(), last_seen_at = now()
  WHERE purchase_token = _purchase_token AND claimed_by IS NULL;
$$;

CREATE OR REPLACE FUNCTION public.admin_orphan_revenue()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE result jsonb;
BEGIN
  PERFORM public.assert_permission('panel.read.revenue');
  SELECT jsonb_build_object(
    'unattributed_orders', COUNT(*) FILTER (WHERE claimed_by IS NULL),
    'unattributed_revenue', COALESCE(SUM(estimated_amount) FILTER (WHERE claimed_by IS NULL), 0),
    'recovered_orders', COUNT(*) FILTER (WHERE claimed_by IS NOT NULL),
    'items', COALESCE((
      SELECT jsonb_agg(to_jsonb(x)) FROM (
        SELECT purchase_token, product_id, order_id, estimated_amount, currency_code,
               purchase_time, expiry_time, play_state, claimed_by, last_seen_at
        FROM public.orphan_play_purchases
        ORDER BY last_seen_at DESC
        LIMIT 50
      ) x
    ), '[]'::jsonb)
  ) INTO result
  FROM public.orphan_play_purchases;
  RETURN result;
END;
$$;

REVOKE ALL ON FUNCTION public.record_orphan_play_purchase(text,text,text,text,integer,text,timestamptz,timestamptz,text,jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.claim_orphan_play_purchase(text,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_orphan_revenue() TO authenticated;