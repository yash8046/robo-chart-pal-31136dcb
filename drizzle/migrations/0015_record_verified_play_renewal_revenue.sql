CREATE TABLE public.play_renewal_revenue (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, product_id text NOT NULL,
 order_id text NOT NULL UNIQUE, amount numeric NOT NULL CHECK (amount > 0), currency text NOT NULL CHECK (currency = 'INR'),
 purchase_time timestamptz NOT NULL, date_source text NOT NULL DEFAULT 'previous_google_expiry',
 is_test boolean NOT NULL DEFAULT false, environment text NOT NULL, provider_evidence jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.play_renewal_revenue TO service_role;
ALTER TABLE public.play_renewal_revenue ENABLE ROW LEVEL SECURITY;
CREATE OR REPLACE FUNCTION public.play_renewal_evidence(_old jsonb, _new jsonb, _product text)
RETURNS TABLE(order_id text, amount numeric, purchase_time timestamptz)
LANGUAGE sql IMMUTABLE SET search_path=public AS $$
 WITH items AS (
 SELECT n.value AS current_item, o.value AS previous_item
 FROM jsonb_array_elements(COALESCE(_new->'lineItems','[]'::jsonb)) n
 JOIN jsonb_array_elements(COALESCE(_old->'lineItems','[]'::jsonb)) o ON o.value->>'productId'=n.value->>'productId'
 WHERE n.value->>'productId'=_product
 ), evidence AS (
 SELECT current_item->>'latestSuccessfulOrderId' AS order_id,
 COALESCE((current_item#>>'{autoRenewingPlan,recurringPrice,units}')::numeric,0) + COALESCE((current_item#>>'{autoRenewingPlan,recurringPrice,nanos}')::numeric,0)/1000000000 AS amount,
 (previous_item->>'expiryTime')::timestamptz AS purchase_time,
 (current_item->>'expiryTime')::timestamptz AS expiry,
 previous_item->>'latestSuccessfulOrderId' AS previous_order,
 current_item#>>'{autoRenewingPlan,recurringPrice,currencyCode}' AS currency
 FROM items
 ) SELECT order_id,amount,purchase_time FROM evidence
 WHERE _new->>'subscriptionState'='SUBSCRIPTION_STATE_ACTIVE'
 AND order_id ~ '^GPA\.[0-9-]+\.\.[0-9]+$' AND order_id IS DISTINCT FROM previous_order
 AND expiry>purchase_time AND amount>0 AND currency='INR'
 AND regexp_replace(order_id,'\.\.[0-9]+$','')=regexp_replace(previous_order,'\.\.[0-9]+$','');
$$;
REVOKE ALL ON FUNCTION public.play_renewal_evidence(jsonb,jsonb,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.play_renewal_evidence(jsonb,jsonb,text) TO authenticated,service_role;
CREATE OR REPLACE FUNCTION public.capture_play_renewal_revenue()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF NEW.verified_server_side IS TRUE AND NEW.product_type='subs' THEN
 INSERT INTO public.play_renewal_revenue(user_id,product_id,order_id,amount,currency,purchase_time,is_test,environment,provider_evidence)
 SELECT NEW.user_id,NEW.product_id,e.order_id,e.amount,'INR',e.purchase_time,
 NEW.is_test OR NEW.raw_provider_response ? 'testPurchase',NEW.environment,NEW.raw_provider_response
 FROM public.play_renewal_evidence(COALESCE(OLD.raw_provider_response,OLD.raw_response),NEW.raw_provider_response,NEW.product_id) e
 WHERE NOT EXISTS(SELECT 1 FROM public.purchases p WHERE p.order_id=e.order_id)
 ON CONFLICT(order_id) DO NOTHING;
 END IF;
 RETURN NEW;
END; $$;
REVOKE ALL ON FUNCTION public.capture_play_renewal_revenue() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.capture_play_renewal_revenue() TO service_role;
CREATE TRIGGER capture_play_renewal_revenue AFTER UPDATE OF raw_provider_response ON public.google_play_purchases
FOR EACH ROW EXECUTE FUNCTION public.capture_play_renewal_revenue();
INSERT INTO public.play_renewal_revenue(user_id,product_id,order_id,amount,currency,purchase_time,is_test,environment,provider_evidence)
SELECT g.user_id,g.product_id,e.order_id,e.amount,'INR',e.purchase_time,g.is_test OR g.raw_provider_response ? 'testPurchase',g.environment,g.raw_provider_response
FROM public.google_play_purchases g CROSS JOIN LATERAL public.play_renewal_evidence(g.raw_response,g.raw_provider_response,g.product_id) e
WHERE g.verified_server_side IS TRUE AND g.product_type='subs' AND NOT EXISTS(SELECT 1 FROM public.purchases p WHERE p.order_id=e.order_id)
ON CONFLICT(order_id) DO NOTHING;
DO $patch$
DECLARE def text;
BEGIN
 SELECT pg_get_functiondef('public.admin_revenue_summary(boolean)'::regprocedure) INTO def;
 def:=replace(def,'SELECT product_id, type, revenue_amount, purchase_time, provider_norm FROM confirmed_purchases',
 'SELECT product_id, type, revenue_amount, purchase_time, provider_norm FROM confirmed_purchases
 UNION ALL
 SELECT r.product_id, ''subscription''::text, r.amount, r.purchase_time, ''google_play''::text
 FROM public.play_renewal_revenue r
 WHERE (_include_test OR (NOT r.is_test AND r.environment=''production'' AND NOT EXISTS(SELECT 1 FROM public.purchase_testers pt WHERE pt.user_id=r.user_id)))
 AND NOT EXISTS(SELECT 1 FROM public.purchases p WHERE p.order_id=r.order_id)');
 EXECUTE def;
 SELECT pg_get_functiondef('public.admin_recent_purchases(integer,boolean,text)'::regprocedure) INTO def;
 def:=replace(def,'FROM public.purchases p',
 'FROM (SELECT id,user_id,product_id,type,paid_amount,amount,status,purchase_time,order_id,environment,purchase_type,is_test,verified_server_side,platform,raw_response FROM public.purchases
 UNION ALL SELECT r.id,r.user_id,r.product_id,''subscription'',r.amount,r.amount,''verified'',r.purchase_time,r.order_id,r.environment,CASE WHEN r.is_test THEN ''sandbox'' ELSE ''real'' END,r.is_test,true,''playstore'',r.provider_evidence
 FROM public.play_renewal_revenue r WHERE NOT EXISTS(SELECT 1 FROM public.purchases original WHERE original.order_id=r.order_id)) p');
 EXECUTE def;
END; $patch$;
REVOKE ALL ON FUNCTION public.admin_revenue_summary(boolean) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.admin_revenue_summary(boolean) TO authenticated,service_role;
REVOKE ALL ON FUNCTION public.admin_recent_purchases(integer,boolean,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.admin_recent_purchases(integer,boolean,text) TO authenticated,service_role;