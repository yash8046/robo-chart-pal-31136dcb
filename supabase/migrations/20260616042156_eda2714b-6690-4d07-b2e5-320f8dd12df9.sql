-- Step 1: delete ALL duplicates first (not just last 7 days) so the unique
-- index can be created without conflict.
DELETE FROM public.notifications n
USING public.notifications n2
WHERE n.id > n2.id
  AND n.user_id = n2.user_id
  AND n.category = n2.category
  AND (n.data->>'dedupe_key') IS NOT NULL
  AND (n.data->>'dedupe_key') = (n2.data->>'dedupe_key');

DELETE FROM public.broadcast_notifications b
USING public.broadcast_notifications b2
WHERE b.id > b2.id
  AND b.category = b2.category
  AND (b.data->>'dedupe_key') IS NOT NULL
  AND (b.data->>'dedupe_key') = (b2.data->>'dedupe_key');

-- Step 2: create the unique partial indexes.
CREATE UNIQUE INDEX IF NOT EXISTS notifications_user_dedupe_key_uidx
  ON public.notifications (user_id, category, (data->>'dedupe_key'))
  WHERE data ? 'dedupe_key';

CREATE UNIQUE INDEX IF NOT EXISTS broadcast_notifications_dedupe_key_uidx
  ON public.broadcast_notifications (category, (data->>'dedupe_key'))
  WHERE data ? 'dedupe_key';