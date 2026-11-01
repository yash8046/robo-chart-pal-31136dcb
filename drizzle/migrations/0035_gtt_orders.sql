-- lovable-cron-fallback-reviewed: GTT triggers need minute-level evaluation against live prices during market hours; the per-minute job (max ~420 weekday runs) is scheduled only while active GTTs exist and unscheduled after they drain, so idle periods make no calls.
CREATE TYPE public.gtt_type AS ENUM ('single','oco');
CREATE TYPE public.gtt_dir AS ENUM ('above','below');
CREATE TYPE public.gtt_status AS ENUM ('active','triggered','cancelled','expired','rejected');

CREATE TABLE public.gtt_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  group_id uuid NOT NULL,
  gtt_type public.gtt_type NOT NULL,
  instrument text NOT NULL,
  expiry date NOT NULL,
  kind text NOT NULL CHECK (kind IN ('option','future')),
  option_type text CHECK (option_type IN ('CE','PE')),
  strike numeric,
  side text NOT NULL CHECK (side IN ('buy','sell')),
  lots integer NOT NULL CHECK (lots > 0),
  lot_size integer NOT NULL CHECK (lot_size > 0),
  trigger_price numeric NOT NULL CHECK (trigger_price > 0),
  trigger_dir public.gtt_dir NOT NULL,
  limit_price numeric CHECK (limit_price > 0),
  order_type text NOT NULL CHECK (order_type IN ('limit','market')),
  status public.gtt_status NOT NULL DEFAULT 'active',
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  triggered_at timestamptz,
  last_reason text
);
CREATE INDEX gtt_active_idx ON public.gtt_orders (status, instrument) WHERE status = 'active';
CREATE INDEX gtt_user_idx ON public.gtt_orders (user_id, created_at DESC);

GRANT SELECT ON public.gtt_orders TO authenticated;
GRANT ALL ON public.gtt_orders TO service_role;
ALTER TABLE public.gtt_orders ENABLE ROW LEVEL SECURITY;
CREATE POLICY gtt_owner_select ON public.gtt_orders FOR SELECT TO authenticated USING (user_id = auth.uid());

CREATE OR REPLACE FUNCTION public.gtt_validate() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.expires_at <= now() THEN RAISE EXCEPTION 'gtt_expiry_past'; END IF;
  IF NEW.expires_at > now() + interval '1 year' THEN RAISE EXCEPTION 'gtt_expiry_too_far'; END IF;
  IF NEW.order_type = 'limit' AND NEW.limit_price IS NULL THEN RAISE EXCEPTION 'gtt_limit_price_required'; END IF;
  IF NEW.kind = 'option' AND (NEW.option_type IS NULL OR NEW.strike IS NULL) THEN RAISE EXCEPTION 'gtt_option_leg_incomplete'; END IF;
  RETURN NEW;
END; $$;
CREATE TRIGGER gtt_validate BEFORE INSERT OR UPDATE ON public.gtt_orders FOR EACH ROW EXECUTE FUNCTION public.gtt_validate();

INSERT INTO public.feature_flags (key, name, description, category, enabled, value) VALUES
  ('gtt_enabled', 'GTT orders', 'Good-till-triggered practice orders evaluated server-side', 'fno', true, 'null'::jsonb),
  ('gtt_trading_kill', 'GTT kill switch', 'Pause new GTT creation and modification', 'fno', false, 'null'::jsonb),
  ('gtt_max_active_per_user', 'GTT per-user cap', 'Maximum active GTT orders per user', 'fno', true, '20'::jsonb)
ON CONFLICT (key) DO NOTHING;

CREATE OR REPLACE FUNCTION public.gtt_sync_eval_schedule() RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE needed boolean; jid bigint;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('gtt_eval_schedule'));
  SELECT EXISTS(SELECT 1 FROM public.gtt_orders WHERE status = 'active' AND expires_at > now()) INTO needed;
  SELECT jobid INTO jid FROM cron.job WHERE jobname = 'gtt-eval';
  IF needed AND jid IS NULL THEN
    PERFORM cron.schedule('gtt-eval', '* 4-10 * * 1-5', $job$
      SELECT net.http_post(
        url := 'https://wfqgedgfwyfnqporblww.supabase.co/functions/v1/gtt-eval',
        headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', public.get_cron_secret()),
        body := '{}'::jsonb,
        timeout_milliseconds := 50000
      );
    $job$);
  ELSIF NOT needed AND jid IS NOT NULL THEN
    PERFORM cron.unschedule(jid);
  END IF;
END; $$;
CREATE OR REPLACE FUNCTION public.gtt_schedule_changed() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ BEGIN PERFORM public.gtt_sync_eval_schedule(); RETURN NULL; END; $$;
CREATE TRIGGER gtt_eval_wakeup AFTER INSERT OR UPDATE OF status ON public.gtt_orders FOR EACH STATEMENT EXECUTE FUNCTION public.gtt_schedule_changed();

REVOKE ALL ON FUNCTION public.gtt_sync_eval_schedule(), public.gtt_schedule_changed() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gtt_sync_eval_schedule(), public.gtt_schedule_changed() TO service_role;