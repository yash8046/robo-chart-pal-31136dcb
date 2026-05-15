
-- Tester list
CREATE TABLE IF NOT EXISTS public.purchase_testers (
  user_id uuid PRIMARY KEY,
  note text,
  added_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.purchase_testers ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins read testers" ON public.purchase_testers
  FOR SELECT TO authenticated USING (is_admin(auth.uid()));
CREATE POLICY "Admins manage testers" ON public.purchase_testers
  FOR ALL TO authenticated USING (is_admin(auth.uid())) WITH CHECK (is_admin(auth.uid()));
CREATE POLICY "Service role manages testers" ON public.purchase_testers
  FOR ALL TO public USING (auth.role() = 'service_role') WITH CHECK (auth.role() = 'service_role');

-- Auto-classify purchases from tester users as test
CREATE OR REPLACE FUNCTION public.tag_tester_purchase()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.purchase_testers WHERE user_id = NEW.user_id) THEN
    NEW.environment := 'test';
    NEW.purchase_type := 'sandbox';
    NEW.is_test := true;
    NEW.verified_server_side := true;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_tag_tester_purchases ON public.purchases;
CREATE TRIGGER trg_tag_tester_purchases
  BEFORE INSERT OR UPDATE ON public.purchases
  FOR EACH ROW EXECUTE FUNCTION public.tag_tester_purchase();

DROP TRIGGER IF EXISTS trg_tag_tester_gpp ON public.google_play_purchases;
CREATE TRIGGER trg_tag_tester_gpp
  BEFORE INSERT OR UPDATE ON public.google_play_purchases
  FOR EACH ROW EXECUTE FUNCTION public.tag_tester_purchase();
