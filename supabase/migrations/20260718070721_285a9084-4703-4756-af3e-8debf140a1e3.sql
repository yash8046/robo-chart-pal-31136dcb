DO $migration$
DECLARE
  fn record;
  src text;
  new_src text;
BEGIN
  FOR fn IN
    SELECT p.oid, p.proname, pg_get_function_identity_arguments(p.oid) AS args
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN ('admin_revenue_summary','admin_statistics_overview','get_admin_dashboard_stats')
  LOOP
    src := pg_get_functiondef(fn.oid);
    new_src := src;
    -- Expand the confirmed-revenue status set to include verified_duplicate_credit
    -- and duplicate_verified (real paid purchases that hit the "credits capped /
    -- token re-verified" branch). Handles both spaced and unspaced list variants.
    new_src := replace(new_src,
      '''verified'', ''credited'', ''credits_granted'', ''captured'', ''paid'', ''completed'', ''success'', ''succeeded''',
      '''verified'', ''credited'', ''credits_granted'', ''captured'', ''paid'', ''completed'', ''success'', ''succeeded'', ''verified_duplicate_credit'', ''duplicate_verified''');
    new_src := replace(new_src,
      '''verified'',''credited'',''credits_granted'',''captured'',''paid'',''completed'',''success'',''succeeded''',
      '''verified'',''credited'',''credits_granted'',''captured'',''paid'',''completed'',''success'',''succeeded'',''verified_duplicate_credit'',''duplicate_verified''');
    new_src := replace(new_src,
      '''captured'', ''paid'', ''completed'', ''success'', ''succeeded'', ''verified'', ''credited'', ''credits_granted''',
      '''captured'', ''paid'', ''completed'', ''success'', ''succeeded'', ''verified'', ''credited'', ''credits_granted'', ''verified_duplicate_credit'', ''duplicate_verified''');

    IF new_src = src THEN
      RAISE NOTICE 'no replacement applied for %(%)', fn.proname, fn.args;
    ELSE
      EXECUTE new_src;
      RAISE NOTICE 'patched %(%)', fn.proname, fn.args;
    END IF;
  END LOOP;
END
$migration$;