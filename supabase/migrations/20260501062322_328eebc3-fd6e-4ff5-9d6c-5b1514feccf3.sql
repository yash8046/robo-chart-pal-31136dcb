DELETE FROM public.device_tokens d
USING public.device_tokens d2
WHERE d.user_id = d2.user_id
  AND d.platform = d2.platform
  AND d.id <> d2.id
  AND (
    d.last_seen_at < d2.last_seen_at
    OR (d.last_seen_at = d2.last_seen_at AND d.id < d2.id)
  );