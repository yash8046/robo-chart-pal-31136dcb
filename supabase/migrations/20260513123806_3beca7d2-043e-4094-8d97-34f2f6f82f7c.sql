-- Permissions
INSERT INTO public.role_permissions(role, permission) VALUES
  ('admin','panel.read.experiments'),
  ('super_admin','panel.read.experiments'),
  ('admin','panel.write.experiments'),
  ('super_admin','panel.write.experiments')
ON CONFLICT DO NOTHING;

-- Tables ---------------------------------------------------
CREATE TABLE public.experiments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key text NOT NULL UNIQUE,
  name text NOT NULL,
  description text,
  hypothesis text,
  status text NOT NULL DEFAULT 'draft',
  traffic_percentage integer NOT NULL DEFAULT 100,
  primary_metric text,
  start_at timestamptz,
  end_at timestamptz,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT experiments_status_chk CHECK (status IN ('draft','running','paused','completed')),
  CONSTRAINT experiments_traffic_chk CHECK (traffic_percentage BETWEEN 0 AND 100),
  CONSTRAINT experiments_key_chk CHECK (key ~ '^[a-z0-9_]{2,64}$')
);

CREATE TABLE public.experiment_variants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  experiment_id uuid NOT NULL REFERENCES public.experiments(id) ON DELETE CASCADE,
  key text NOT NULL,
  name text NOT NULL,
  weight integer NOT NULL DEFAULT 1,
  is_control boolean NOT NULL DEFAULT false,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (experiment_id, key),
  CONSTRAINT experiment_variants_weight_chk CHECK (weight >= 0),
  CONSTRAINT experiment_variants_key_chk CHECK (key ~ '^[a-z0-9_]{1,32}$')
);
CREATE INDEX idx_experiment_variants_exp ON public.experiment_variants(experiment_id);

CREATE TABLE public.experiment_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  experiment_id uuid NOT NULL REFERENCES public.experiments(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  variant_id uuid NOT NULL REFERENCES public.experiment_variants(id) ON DELETE CASCADE,
  assigned_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (experiment_id, user_id)
);
CREATE INDEX idx_experiment_assignments_user ON public.experiment_assignments(user_id);
CREATE INDEX idx_experiment_assignments_variant ON public.experiment_assignments(variant_id);

CREATE TABLE public.experiment_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  experiment_id uuid NOT NULL REFERENCES public.experiments(id) ON DELETE CASCADE,
  variant_id uuid NOT NULL REFERENCES public.experiment_variants(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  event_type text NOT NULL,
  metric_key text,
  value numeric NOT NULL DEFAULT 1,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT experiment_events_type_chk CHECK (event_type IN ('exposure','conversion'))
);
CREATE INDEX idx_experiment_events_exp ON public.experiment_events(experiment_id, event_type);
CREATE INDEX idx_experiment_events_variant ON public.experiment_events(variant_id, event_type);
CREATE UNIQUE INDEX idx_experiment_events_exposure_daily
  ON public.experiment_events(experiment_id, user_id, ((created_at AT TIME ZONE 'UTC')::date))
  WHERE event_type = 'exposure';

-- updated_at trigger function (local)
CREATE OR REPLACE FUNCTION public.experiments_touch_updated_at()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN NEW.updated_at = now(); RETURN NEW; END $$;

CREATE TRIGGER trg_experiments_updated
BEFORE UPDATE ON public.experiments
FOR EACH ROW EXECUTE FUNCTION public.experiments_touch_updated_at();

-- RLS ------------------------------------------------------
ALTER TABLE public.experiments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.experiment_variants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.experiment_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.experiment_events ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins read experiments" ON public.experiments
  FOR SELECT TO authenticated
  USING (public.has_permission(auth.uid(), 'panel.read.experiments'));
CREATE POLICY "Authenticated read running experiments" ON public.experiments
  FOR SELECT TO authenticated USING (status = 'running');
CREATE POLICY "Service role manages experiments" ON public.experiments
  FOR ALL USING (auth.role() = 'service_role') WITH CHECK (auth.role() = 'service_role');

CREATE POLICY "Admins read variants" ON public.experiment_variants
  FOR SELECT TO authenticated
  USING (public.has_permission(auth.uid(), 'panel.read.experiments'));
CREATE POLICY "Authenticated read variants of running experiments" ON public.experiment_variants
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.experiments e WHERE e.id = experiment_id AND e.status = 'running'));
CREATE POLICY "Service role manages variants" ON public.experiment_variants
  FOR ALL USING (auth.role() = 'service_role') WITH CHECK (auth.role() = 'service_role');

CREATE POLICY "Admins read assignments" ON public.experiment_assignments
  FOR SELECT TO authenticated
  USING (public.has_permission(auth.uid(), 'panel.read.experiments'));
CREATE POLICY "Users read own assignments" ON public.experiment_assignments
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "Service role manages assignments" ON public.experiment_assignments
  FOR ALL USING (auth.role() = 'service_role') WITH CHECK (auth.role() = 'service_role');

CREATE POLICY "Admins read events" ON public.experiment_events
  FOR SELECT TO authenticated
  USING (public.has_permission(auth.uid(), 'panel.read.experiments'));
CREATE POLICY "Service role manages events" ON public.experiment_events
  FOR ALL USING (auth.role() = 'service_role') WITH CHECK (auth.role() = 'service_role');

-- =========================================================
-- RPCs
-- =========================================================

CREATE OR REPLACE FUNCTION public.admin_list_experiments()
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
DECLARE result jsonb;
BEGIN
  PERFORM public.assert_permission('panel.read.experiments');
  SELECT COALESCE(jsonb_agg(row), '[]'::jsonb) INTO result FROM (
    SELECT
      e.id, e.key, e.name, e.description, e.hypothesis, e.status,
      e.traffic_percentage, e.primary_metric,
      e.start_at, e.end_at, e.created_at, e.updated_at,
      (SELECT count(*) FROM public.experiment_variants v WHERE v.experiment_id = e.id) AS variant_count,
      (SELECT count(*) FROM public.experiment_assignments a WHERE a.experiment_id = e.id) AS assigned_count,
      (SELECT count(*) FROM public.experiment_events ev WHERE ev.experiment_id = e.id AND ev.event_type='exposure') AS exposure_count,
      (SELECT count(*) FROM public.experiment_events ev WHERE ev.experiment_id = e.id AND ev.event_type='conversion') AS conversion_count
    FROM public.experiments e
    ORDER BY e.created_at DESC
  ) row;
  RETURN result;
END $$;

CREATE OR REPLACE FUNCTION public.admin_experiment_results(_id uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  exp jsonb;
  variants jsonb;
  control_rate numeric;
BEGIN
  PERFORM public.assert_permission('panel.read.experiments');

  SELECT to_jsonb(e) INTO exp FROM public.experiments e WHERE e.id = _id;
  IF exp IS NULL THEN RAISE EXCEPTION 'experiment not found'; END IF;

  SELECT
    CASE WHEN sum(assigned) FILTER (WHERE is_control) > 0
      THEN sum(conversions) FILTER (WHERE is_control)::numeric / sum(assigned) FILTER (WHERE is_control)
    END
  INTO control_rate
  FROM (
    SELECT v.is_control,
      (SELECT count(*) FROM public.experiment_assignments a WHERE a.variant_id = v.id) AS assigned,
      (SELECT count(*) FROM public.experiment_events ev WHERE ev.variant_id = v.id AND ev.event_type='conversion') AS conversions
    FROM public.experiment_variants v WHERE v.experiment_id = _id
  ) t;

  SELECT COALESCE(jsonb_agg(row ORDER BY row->>'is_control' DESC, row->>'key'), '[]'::jsonb) INTO variants FROM (
    SELECT jsonb_build_object(
      'id', v.id,
      'key', v.key,
      'name', v.name,
      'weight', v.weight,
      'is_control', v.is_control,
      'payload', v.payload,
      'assigned', (SELECT count(*) FROM public.experiment_assignments a WHERE a.variant_id = v.id),
      'exposures', (SELECT count(*) FROM public.experiment_events ev WHERE ev.variant_id = v.id AND ev.event_type='exposure'),
      'conversions', (SELECT count(*) FROM public.experiment_events ev WHERE ev.variant_id = v.id AND ev.event_type='conversion'),
      'conversion_rate', CASE
        WHEN (SELECT count(*) FROM public.experiment_assignments a WHERE a.variant_id = v.id) > 0
        THEN (SELECT count(*) FROM public.experiment_events ev WHERE ev.variant_id = v.id AND ev.event_type='conversion')::numeric
             / (SELECT count(*) FROM public.experiment_assignments a WHERE a.variant_id = v.id)
        ELSE NULL END,
      'lift_pct', CASE
        WHEN control_rate IS NULL OR control_rate = 0 OR v.is_control THEN NULL
        WHEN (SELECT count(*) FROM public.experiment_assignments a WHERE a.variant_id = v.id) = 0 THEN NULL
        ELSE round(((
          (SELECT count(*) FROM public.experiment_events ev WHERE ev.variant_id = v.id AND ev.event_type='conversion')::numeric
          / (SELECT count(*) FROM public.experiment_assignments a WHERE a.variant_id = v.id)
        ) - control_rate) / control_rate * 100, 2)
      END
    ) AS row
    FROM public.experiment_variants v WHERE v.experiment_id = _id
  ) t;

  RETURN jsonb_build_object('experiment', exp, 'variants', variants, 'control_rate', control_rate);
END $$;

CREATE OR REPLACE FUNCTION public.admin_upsert_experiment(_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  _id uuid;
  _key text := _payload->>'key';
  _is_new boolean;
  v jsonb;
  keep_keys text[] := ARRAY[]::text[];
BEGIN
  PERFORM public.assert_permission('panel.write.experiments');
  IF _key IS NULL THEN RAISE EXCEPTION 'key required'; END IF;

  _id := NULLIF(_payload->>'id','')::uuid;

  IF _id IS NULL THEN
    INSERT INTO public.experiments(key,name,description,hypothesis,status,traffic_percentage,primary_metric,start_at,end_at,created_by)
    VALUES (
      _key,
      COALESCE(_payload->>'name',_key),
      _payload->>'description',
      _payload->>'hypothesis',
      COALESCE(_payload->>'status','draft'),
      COALESCE((_payload->>'traffic_percentage')::int,100),
      _payload->>'primary_metric',
      NULLIF(_payload->>'start_at','')::timestamptz,
      NULLIF(_payload->>'end_at','')::timestamptz,
      auth.uid()
    ) RETURNING id INTO _id;
    _is_new := true;
  ELSE
    UPDATE public.experiments SET
      key = _key,
      name = COALESCE(_payload->>'name', name),
      description = _payload->>'description',
      hypothesis = _payload->>'hypothesis',
      status = COALESCE(_payload->>'status', status),
      traffic_percentage = COALESCE((_payload->>'traffic_percentage')::int, traffic_percentage),
      primary_metric = _payload->>'primary_metric',
      start_at = NULLIF(_payload->>'start_at','')::timestamptz,
      end_at = NULLIF(_payload->>'end_at','')::timestamptz
    WHERE id = _id;
    _is_new := false;
  END IF;

  IF jsonb_typeof(_payload->'variants') = 'array' THEN
    FOR v IN SELECT * FROM jsonb_array_elements(_payload->'variants') LOOP
      keep_keys := keep_keys || (v->>'key');
      INSERT INTO public.experiment_variants(experiment_id,key,name,weight,is_control,payload)
      VALUES (
        _id,
        v->>'key',
        COALESCE(v->>'name', v->>'key'),
        COALESCE((v->>'weight')::int, 1),
        COALESCE((v->>'is_control')::boolean, false),
        COALESCE(v->'payload','{}'::jsonb)
      )
      ON CONFLICT (experiment_id, key) DO UPDATE SET
        name = EXCLUDED.name,
        weight = EXCLUDED.weight,
        is_control = EXCLUDED.is_control,
        payload = EXCLUDED.payload;
    END LOOP;

    DELETE FROM public.experiment_variants v
    WHERE v.experiment_id = _id
      AND NOT (v.key = ANY(keep_keys))
      AND NOT EXISTS (SELECT 1 FROM public.experiment_assignments a WHERE a.variant_id = v.id);
  END IF;

  INSERT INTO public.admin_audit_logs(actor_id, action, target_type, target_id, metadata)
  VALUES (auth.uid(), CASE WHEN _is_new THEN 'experiment.create' ELSE 'experiment.update' END,
          'experiment', _id::text, jsonb_build_object('key',_key));

  RETURN jsonb_build_object('id', _id, 'is_new', _is_new);
END $$;

CREATE OR REPLACE FUNCTION public.admin_set_experiment_status(_id uuid, _status text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  PERFORM public.assert_permission('panel.write.experiments');
  IF _status NOT IN ('draft','running','paused','completed') THEN
    RAISE EXCEPTION 'invalid status %', _status;
  END IF;
  UPDATE public.experiments SET status = _status,
    start_at = CASE WHEN _status='running' AND start_at IS NULL THEN now() ELSE start_at END,
    end_at = CASE WHEN _status='completed' THEN now() ELSE end_at END
  WHERE id = _id;
  INSERT INTO public.admin_audit_logs(actor_id, action, target_type, target_id, metadata)
  VALUES (auth.uid(), 'experiment.status', 'experiment', _id::text, jsonb_build_object('status',_status));
END $$;

CREATE OR REPLACE FUNCTION public.admin_delete_experiment(_id uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF NOT public.has_role(auth.uid(),'super_admin') THEN
    RAISE EXCEPTION 'super_admin required';
  END IF;
  DELETE FROM public.experiments WHERE id = _id;
  INSERT INTO public.admin_audit_logs(actor_id, action, target_type, target_id)
  VALUES (auth.uid(), 'experiment.delete', 'experiment', _id::text);
END $$;

CREATE OR REPLACE FUNCTION public.assign_experiment_variant(_key text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  _uid uuid := auth.uid();
  _exp public.experiments;
  _existing_variant public.experiment_variants;
  _variants public.experiment_variants[];
  _total_weight int := 0;
  _bucket int;
  _trait_bucket int;
  _running int := 0;
  _chosen public.experiment_variants;
  v public.experiment_variants;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'auth required'; END IF;

  SELECT * INTO _exp FROM public.experiments WHERE key = _key AND status = 'running';
  IF _exp.id IS NULL THEN RETURN NULL; END IF;

  SELECT v.* INTO _existing_variant
  FROM public.experiment_assignments a
  JOIN public.experiment_variants v ON v.id = a.variant_id
  WHERE a.experiment_id = _exp.id AND a.user_id = _uid;
  IF FOUND THEN
    RETURN jsonb_build_object('experiment_key',_key,'variant_key',_existing_variant.key,'payload',_existing_variant.payload);
  END IF;

  _trait_bucket := (('x' || substr(md5(_uid::text || ':traffic:' || _exp.id::text), 1, 8))::bit(32)::int & 2147483647) % 100;
  IF _trait_bucket >= _exp.traffic_percentage THEN
    RETURN NULL;
  END IF;

  SELECT array_agg(v ORDER BY v.key) INTO _variants
  FROM public.experiment_variants v WHERE v.experiment_id = _exp.id;
  IF _variants IS NULL OR array_length(_variants,1) = 0 THEN RETURN NULL; END IF;

  FOREACH v IN ARRAY _variants LOOP _total_weight := _total_weight + GREATEST(v.weight,0); END LOOP;
  IF _total_weight <= 0 THEN RETURN NULL; END IF;

  _bucket := (('x' || substr(md5(_uid::text || ':variant:' || _exp.id::text), 1, 8))::bit(32)::int & 2147483647) % _total_weight;
  FOREACH v IN ARRAY _variants LOOP
    _running := _running + GREATEST(v.weight,0);
    IF _bucket < _running THEN _chosen := v; EXIT; END IF;
  END LOOP;

  INSERT INTO public.experiment_assignments(experiment_id,user_id,variant_id)
  VALUES (_exp.id, _uid, _chosen.id)
  ON CONFLICT (experiment_id, user_id) DO NOTHING;

  RETURN jsonb_build_object('experiment_key',_key,'variant_key',_chosen.key,'payload',_chosen.payload);
END $$;

CREATE OR REPLACE FUNCTION public.record_experiment_event(
  _experiment_key text,
  _event_type text,
  _metric_key text DEFAULT NULL,
  _value numeric DEFAULT 1,
  _metadata jsonb DEFAULT '{}'::jsonb
)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  _uid uuid := auth.uid();
  _exp_id uuid;
  _variant_id uuid;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'auth required'; END IF;
  IF _event_type NOT IN ('exposure','conversion') THEN RAISE EXCEPTION 'invalid event_type'; END IF;

  SELECT id INTO _exp_id FROM public.experiments WHERE key = _experiment_key AND status = 'running';
  IF _exp_id IS NULL THEN RETURN; END IF;

  SELECT variant_id INTO _variant_id FROM public.experiment_assignments
  WHERE experiment_id = _exp_id AND user_id = _uid;
  IF _variant_id IS NULL THEN RETURN; END IF;

  BEGIN
    INSERT INTO public.experiment_events(experiment_id,variant_id,user_id,event_type,metric_key,value,metadata)
    VALUES (_exp_id,_variant_id,_uid,_event_type,_metric_key,COALESCE(_value,1),COALESCE(_metadata,'{}'::jsonb));
  EXCEPTION WHEN unique_violation THEN
    NULL;
  END;
END $$;