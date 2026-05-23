
CREATE TABLE IF NOT EXISTS public.ad_system_config (
  id integer PRIMARY KEY DEFAULT 1,
  config jsonb NOT NULL DEFAULT '{}'::jsonb,
  version integer NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid,
  CONSTRAINT ad_system_config_singleton CHECK (id = 1)
);

ALTER TABLE public.ad_system_config ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone authenticated reads ad config"
  ON public.ad_system_config FOR SELECT
  TO authenticated, anon
  USING (true);

CREATE POLICY "Admins insert ad config"
  ON public.ad_system_config FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin(auth.uid()));

CREATE POLICY "Admins update ad config"
  ON public.ad_system_config FOR UPDATE
  TO authenticated
  USING (public.is_admin(auth.uid()))
  WITH CHECK (public.is_admin(auth.uid()));

CREATE POLICY "Service role manages ad config"
  ON public.ad_system_config FOR ALL
  TO public
  USING (auth.role() = 'service_role')
  WITH CHECK (auth.role() = 'service_role');

INSERT INTO public.ad_system_config (id, config, version)
VALUES (1, '{}'::jsonb, 1)
ON CONFLICT (id) DO NOTHING;

ALTER PUBLICATION supabase_realtime ADD TABLE public.ad_system_config;
