
-- Fix 1: Add INSERT policy for portfolio_balance so users can only insert their own rows
CREATE POLICY "Users insert own balance"
  ON public.portfolio_balance
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

-- Fix 2: Remove the overly permissive public INSERT policy on ai_insights_cache
-- The edge function uses the service role key which bypasses RLS, so no INSERT policy is needed
DROP POLICY IF EXISTS "Public insert ai insights cache" ON public.ai_insights_cache;
