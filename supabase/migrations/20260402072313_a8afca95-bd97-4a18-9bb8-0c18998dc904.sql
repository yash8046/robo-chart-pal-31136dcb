
-- Fix: Restrict ai_insights_cache reads to authenticated users only
DROP POLICY IF EXISTS "Public read ai insights cache" ON public.ai_insights_cache;
CREATE POLICY "Authenticated read ai insights cache"
  ON public.ai_insights_cache
  FOR SELECT
  TO authenticated
  USING (expires_at > now());
