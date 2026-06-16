
-- ===== app_releases =====
CREATE TABLE public.app_releases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  platform text NOT NULL CHECK (platform IN ('android','ios','web')),
  version text NOT NULL,
  build_number integer NOT NULL,
  update_type text NOT NULL DEFAULT 'optional' CHECK (update_type IN ('optional','recommended','mandatory')),
  force_update boolean NOT NULL DEFAULT false,
  minimum_supported_build integer NOT NULL DEFAULT 1,
  release_notes text DEFAULT '',
  activation_date timestamptz NOT NULL DEFAULT now(),
  active boolean NOT NULL DEFAULT false,
  store_url text DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT ON public.app_releases TO anon, authenticated;
GRANT ALL ON public.app_releases TO service_role;

ALTER TABLE public.app_releases ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Public read active releases"
  ON public.app_releases FOR SELECT
  USING (true);

CREATE POLICY "Admins manage releases"
  ON public.app_releases FOR ALL
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

-- Only one active release per platform
CREATE UNIQUE INDEX app_releases_one_active_per_platform
  ON public.app_releases(platform) WHERE active;

CREATE INDEX app_releases_platform_build_idx
  ON public.app_releases(platform, build_number DESC);

-- Auto-deactivate other rows on the same platform when one is activated
CREATE OR REPLACE FUNCTION public.app_releases_single_active()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.active = true THEN
    UPDATE public.app_releases
       SET active = false, updated_at = now()
     WHERE platform = NEW.platform
       AND id <> NEW.id
       AND active = true;
  END IF;
  NEW.updated_at = now();
  RETURN NEW;
END $$;

CREATE TRIGGER app_releases_single_active_trg
  BEFORE INSERT OR UPDATE ON public.app_releases
  FOR EACH ROW EXECUTE FUNCTION public.app_releases_single_active();

-- ===== app_update_events =====
CREATE TABLE public.app_update_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NULL,
  event text NOT NULL,
  platform text NULL,
  client_version text NULL,
  client_build integer NULL,
  latest_build integer NULL,
  update_type text NULL,
  metadata jsonb DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

GRANT INSERT ON public.app_update_events TO anon, authenticated;
GRANT SELECT, DELETE ON public.app_update_events TO authenticated;
GRANT ALL ON public.app_update_events TO service_role;

ALTER TABLE public.app_update_events ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone can insert update events"
  ON public.app_update_events FOR INSERT
  TO anon, authenticated
  WITH CHECK (true);

CREATE POLICY "Admins read update events"
  ON public.app_update_events FOR SELECT
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

CREATE INDEX app_update_events_created_idx
  ON public.app_update_events(created_at DESC);

-- ===== user_update_dismissals =====
CREATE TABLE public.user_update_dismissals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  build_number integer NOT NULL,
  dismissed_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, build_number)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.user_update_dismissals TO authenticated;
GRANT ALL ON public.user_update_dismissals TO service_role;

ALTER TABLE public.user_update_dismissals ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users manage own dismissals"
  ON public.user_update_dismissals FOR ALL
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- ===== Seed initial Android release =====
INSERT INTO public.app_releases
  (platform, version, build_number, update_type, force_update,
   minimum_supported_build, release_notes, active, store_url)
VALUES
  ('android', '5.0.0', 120, 'optional', false, 1,
   'Initial release entry. Edit from Admin → App Updates.', true,
   'https://play.google.com/store/apps/details?id=in.algoinsight.app'),
  ('web', '5.0.0', 120, 'optional', false, 1,
   'Initial web release entry.', true,
   'https://www.algoinsight.in');
