DO $patch$
DECLARE def text;
BEGIN
 SELECT pg_get_functiondef('public.admin_revenue_summary(boolean)'::regprocedure) INTO def;
 IF position('public.play_renewal_revenue' in def)=0 THEN
  IF position('SELECT product_id, type, revenue_amount, purchase_time, provider_norm FROM confirmed_purchases' in def)=0 THEN RAISE EXCEPTION 'Revenue summary shape changed'; END IF;
  def:=replace(def,'SELECT product_id, type, revenue_amount, purchase_time, provider_norm FROM confirmed_purchases','SELECT product_id, type, revenue_amount, purchase_time, provider_norm FROM confirmed_purchases
   UNION ALL SELECT r.product_id, ''subscription''::text, r.amount, r.purchase_time, ''google_play''::text
   FROM public.play_renewal_revenue r
   WHERE (_include_test OR (NOT r.is_test AND r.environment=''production'' AND NOT EXISTS(SELECT 1 FROM public.purchase_testers pt WHERE pt.user_id=r.user_id)))
   AND NOT EXISTS(SELECT 1 FROM public.purchases p WHERE p.order_id=r.order_id)');
  EXECUTE def;
 END IF;
END $patch$;
CREATE OR REPLACE FUNCTION public.admin_revenue_summary()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$ SELECT public.admin_revenue_summary(false); $$;
REVOKE ALL ON FUNCTION public.admin_revenue_summary() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.admin_revenue_summary() TO authenticated,service_role;
REVOKE ALL ON FUNCTION public.admin_revenue_summary(boolean) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.admin_revenue_summary(boolean) TO authenticated,service_role;