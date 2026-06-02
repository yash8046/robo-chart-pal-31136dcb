-- Promo campaigns: admin-managed popup ads users see once per day per campaign.
CREATE TABLE public.promo_campaigns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  enabled boolean NOT NULL DEFAULT false,
  title text NOT NULL,
  body text NOT NULL,
  image_url text,
  badge text,
  cta_label text,
  cta_url text,
  target_plan text NOT NULL DEFAULT 'all',     -- 'all' | 'free' | 'pro'
  target_region text NOT NULL DEFAULT 'all',   -- 'all' | 'IN' | 'US'
  priority int NOT NULL DEFAULT 0,
  starts_at timestamptz,
  ends_at timestamptz,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT promo_target_plan_chk CHECK (target_plan IN ('all','free','pro')),
  CONSTRAINT promo_target_region_chk CHECK (target_region IN ('all','IN','US'))
);

GRANT SELECT ON public.promo_campaigns TO authenticated;
GRANT ALL ON public.promo_campaigns TO service_role;

ALTER TABLE public.promo_campaigns ENABLE ROW LEVEL SECURITY;

-- Users see only enabled campaigns within their active window; admins see all.
CREATE POLICY "Active promos readable by authenticated"
ON public.promo_campaigns FOR SELECT TO authenticated
USING (
  enabled = true
  AND (starts_at IS NULL OR starts_at <= now())
  AND (ends_at IS NULL OR ends_at >= now())
);

CREATE POLICY "Admins manage promos"
ON public.promo_campaigns FOR ALL TO authenticated
USING (is_admin(auth.uid()))
WITH CHECK (is_admin(auth.uid()));

CREATE TRIGGER trg_promo_campaigns_updated_at
BEFORE UPDATE ON public.promo_campaigns
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE INDEX idx_promo_campaigns_active
  ON public.promo_campaigns (enabled, priority DESC, created_at DESC);