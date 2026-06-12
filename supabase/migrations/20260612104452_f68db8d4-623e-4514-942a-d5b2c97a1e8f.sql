
-- 1. Contact requests: add explicit INSERT policy blocking direct client inserts (service role bypasses RLS)
CREATE POLICY "Block direct contact_requests inserts"
  ON public.contact_requests
  FOR INSERT
  TO anon, authenticated
  WITH CHECK (false);

-- 2. Fix mutable search_path on trigger functions
CREATE OR REPLACE FUNCTION public.credit_ledger_immutable()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $function$
BEGIN
  RAISE EXCEPTION 'credit_ledger is append-only' USING errcode = '42501';
END $function$;

CREATE OR REPLACE FUNCTION public.prevent_audit_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $function$
BEGIN
  RAISE EXCEPTION 'admin_audit_logs are immutable' USING ERRCODE = '42501';
END $function$;

-- 3. Restrict stock-logos bucket: remove overly-permissive policies, keep admin/service_role + public read
DROP POLICY IF EXISTS "Authenticated upload stock logos" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated update stock logos" ON storage.objects;

CREATE POLICY "Admins upload stock logos"
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (bucket_id = 'stock-logos' AND public.has_role(auth.uid(), 'admin'));

CREATE POLICY "Admins update stock logos"
  ON storage.objects
  FOR UPDATE
  TO authenticated
  USING (bucket_id = 'stock-logos' AND public.has_role(auth.uid(), 'admin'))
  WITH CHECK (bucket_id = 'stock-logos' AND public.has_role(auth.uid(), 'admin'));

CREATE POLICY "Admins delete stock logos"
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (bucket_id = 'stock-logos' AND public.has_role(auth.uid(), 'admin'));
