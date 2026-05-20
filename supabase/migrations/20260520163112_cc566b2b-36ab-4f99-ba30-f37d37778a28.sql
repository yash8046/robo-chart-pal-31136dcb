-- Allow users to update their own broadcast read rows (defensive for upserts)
CREATE POLICY "Users update own broadcast reads"
ON public.broadcast_notification_reads
FOR UPDATE
TO authenticated
USING (auth.uid() = user_id)
WITH CHECK (auth.uid() = user_id);

-- Strip non-actionable urls from existing broadcasts
UPDATE public.broadcast_notifications
SET data = data - 'url'
WHERE data ? 'url'
  AND COALESCE(trim(data->>'url'), '') IN ('', '/', '#', '#/');
