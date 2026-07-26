CREATE OR REPLACE FUNCTION public.auto_claim_orphan_play_purchase()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.user_id IS NOT NULL AND NEW.purchase_token IS NOT NULL THEN
    UPDATE public.orphan_play_purchases
    SET claimed_by = NEW.user_id, claimed_at = now(), last_seen_at = now()
    WHERE purchase_token = NEW.purchase_token AND claimed_by IS NULL;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_auto_claim_orphan_play ON public.google_play_purchases;
CREATE TRIGGER trg_auto_claim_orphan_play
AFTER INSERT OR UPDATE OF user_id ON public.google_play_purchases
FOR EACH ROW EXECUTE FUNCTION public.auto_claim_orphan_play_purchase();