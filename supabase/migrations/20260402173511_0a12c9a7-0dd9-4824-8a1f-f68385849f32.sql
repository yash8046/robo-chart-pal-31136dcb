-- Explicitly deny all client-side writes to ai_insights_cache
-- Only the service role (used by edge functions) can write
CREATE POLICY "Deny client insert on ai_insights_cache"
ON public.ai_insights_cache
FOR INSERT
TO authenticated, anon
WITH CHECK (false);

CREATE POLICY "Deny client update on ai_insights_cache"
ON public.ai_insights_cache
FOR UPDATE
TO authenticated, anon
USING (false)
WITH CHECK (false);

CREATE POLICY "Deny client delete on ai_insights_cache"
ON public.ai_insights_cache
FOR DELETE
TO authenticated, anon
USING (false);