-- Allow public clients to read feature flag states so app-level gates work before login
-- and immediately during startup. Admin write/delete policies remain unchanged.
DROP POLICY IF EXISTS "All authenticated read flags" ON public.feature_flags;
DROP POLICY IF EXISTS "Anyone can read feature flags" ON public.feature_flags;

CREATE POLICY "Anyone can read feature flags"
ON public.feature_flags
FOR SELECT
TO anon, authenticated
USING (true);