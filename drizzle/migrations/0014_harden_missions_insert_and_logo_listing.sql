DROP POLICY IF EXISTS "Users insert own missions" ON public.daily_missions;
CREATE POLICY "Users insert own missions" ON public.daily_missions
  FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = user_id
    AND completed = false
    AND COALESCE(progress, 0) = 0
    AND completed_at IS NULL
    AND target BETWEEN 1 AND 100
    AND mission_date BETWEEN (now() AT TIME ZONE 'UTC')::date - 1 AND (now() AT TIME ZONE 'UTC')::date + 1
  );

-- Public bucket files are served by public URL without this rule; it only enabled listing.
DROP POLICY IF EXISTS "Public read stock logo files" ON storage.objects;