DO $migration$
DECLARE
  fn record;
  original_definition text;
  corrected_definition text;
BEGIN
  FOR fn IN
    SELECT p.oid, p.proname, pg_get_function_identity_arguments(p.oid) AS args
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN ('admin_revenue_summary', 'get_admin_dashboard_stats')
  LOOP
    original_definition := pg_get_functiondef(fn.oid);
    corrected_definition := replace(
      original_definition,
      'NULLIF(p.amount, 0),',
      'NULLIF(public.admin_product_revenue_amount(p.product_id), 0),
        NULLIF(p.amount, 0),'
    );

    IF corrected_definition = original_definition THEN
      RAISE EXCEPTION 'Expected revenue expression was not found in function %(%)', fn.proname, fn.args;
    END IF;

    EXECUTE corrected_definition;
  END LOOP;
END
$migration$;