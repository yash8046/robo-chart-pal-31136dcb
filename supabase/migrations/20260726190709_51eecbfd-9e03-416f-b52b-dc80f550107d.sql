CREATE OR REPLACE FUNCTION public.auto_claim_orphan_play_purchase()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.user_id IS NOT NULL THEN
    UPDATE public.orphan_play_purchases o
    SET claimed_by = NEW.user_id, claimed_at = now(), last_seen_at = now()
    WHERE o.claimed_by IS NULL
      AND (
        (NEW.purchase_token IS NOT NULL AND o.purchase_token = NEW.purchase_token)
        OR (NEW.order_id IS NOT NULL AND o.order_id IS NOT NULL
            AND split_part(o.order_id, '..', 1) = split_part(NEW.order_id, '..', 1))
      );
  END IF;
  RETURN NEW;
END;
$$;