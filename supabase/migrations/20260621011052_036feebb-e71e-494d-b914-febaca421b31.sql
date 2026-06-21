DROP POLICY IF EXISTS "Admins manage releases" ON public.app_releases;
CREATE POLICY "Admins manage releases" ON public.app_releases
  FOR ALL TO authenticated
  USING (public.is_admin(auth.uid()))
  WITH CHECK (public.is_admin(auth.uid()));