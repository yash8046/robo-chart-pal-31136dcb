-- 1) Canonical INR price map used by revenue everywhere.
CREATE OR REPLACE FUNCTION public.product_inr_price(_product_id text)
RETURNS numeric
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT CASE _product_id
    WHEN 'credits_25'      THEN 49::numeric
    WHEN 'credits_60'      THEN 99::numeric
    WHEN 'credits_150'     THEN 199::numeric
    WHEN 'algo_99'         THEN 99::numeric
    WHEN 'algo_299'        THEN 299::numeric
    WHEN 'algo_499'        THEN 499::numeric
    WHEN 'algo_99_yearly'  THEN 999::numeric
    WHEN 'algo_299_yearly' THEN 2999::numeric
    WHEN 'algo_499_yearly' THEN 4999::numeric
    WHEN 'base_yearly'     THEN 999::numeric
    WHEN 'pro_yearly'      THEN 2999::numeric
    WHEN 'elite_yearly'    THEN 4999::numeric
    ELSE 0::numeric
  END
$$;

REVOKE ALL ON FUNCTION public.product_inr_price(text) FROM public;
GRANT EXECUTE ON FUNCTION public.product_inr_price(text) TO authenticated, service_role;

-- 2) Backfill paid_amount on every historical purchase where we can resolve a
--    canonical price. Idempotent: only overwrites rows whose paid_amount is
--    NULL or 0. Never touches rows for unknown product_ids.
UPDATE public.purchases p
SET paid_amount = public.product_inr_price(p.product_id) * GREATEST(COALESCE(p.quantity, 1), 1),
    updated_at  = now()
WHERE (p.paid_amount IS NULL OR p.paid_amount = 0)
  AND public.product_inr_price(p.product_id) > 0;

-- 3) Patch process_google_play_payment (2nd overload — the one actually called
--    by the edge function) so every INSERT into public.purchases records the
--    canonical INR price in paid_amount. Uses dynamic rewrite so we only touch
--    the one INSERT line and preserve every other code path.
DO $patch$
DECLARE
  fn record;
  src text;
  new_src text;
  needle text := 'INSERT INTO public.purchases (user_id, product_id, purchase_token, order_id, type, amount, quantity, purchase_time, expiry_time, status, raw_response)';
  replacement text := 'INSERT INTO public.purchases (user_id, product_id, purchase_token, order_id, type, amount, paid_amount, quantity, purchase_time, expiry_time, status, raw_response)';
  vneedle text := 'VALUES (_user_id, _verified_product_id, _purchase_token, _order_id, _purchase_kind, _credits_added, _safe_quantity, _effective_purchase_time,';
  vreplace text := 'VALUES (_user_id, _verified_product_id, _purchase_token, _order_id, _purchase_kind, _credits_added, public.product_inr_price(_verified_product_id) * _safe_quantity, _safe_quantity, _effective_purchase_time,';
BEGIN
  FOR fn IN
    SELECT p.oid, pg_get_function_identity_arguments(p.oid) AS args
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname='public' AND p.proname='process_google_play_payment'
  LOOP
    src := pg_get_functiondef(fn.oid);
    new_src := replace(replace(src, needle, replacement), vneedle, vreplace);
    IF new_src <> src THEN
      EXECUTE new_src;
      RAISE NOTICE 'patched process_google_play_payment(%)', fn.args;
    ELSE
      RAISE NOTICE 'no change needed for process_google_play_payment(%) — insert signature not found', fn.args;
    END IF;
  END LOOP;
END
$patch$;