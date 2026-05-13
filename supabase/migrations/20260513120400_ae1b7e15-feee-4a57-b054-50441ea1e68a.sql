
-- =========================================================
-- Migration 2: Credit Ledger + Idempotency (hardened)
-- =========================================================

-- ---------- 1) Credit ledger (append-only) ----------
CREATE TABLE public.credit_ledger (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         uuid NOT NULL,
  delta           integer NOT NULL,
  bucket          text NOT NULL CHECK (bucket IN ('daily','monthly','bonus','topup','mixed')),
  kind            text NOT NULL CHECK (kind IN ('grant','consume','refund','adjust','rollback')),
  source          text NOT NULL,
  reference_id    text,
  idempotency_key text NOT NULL,
  request_hash    text,
  metadata        jsonb NOT NULL DEFAULT '{}'::jsonb,
  balance_after   integer NOT NULL CHECK (balance_after >= 0),
  created_at      timestamptz NOT NULL DEFAULT now(),
  -- Direction integrity: delta sign must match kind
  CONSTRAINT credit_ledger_delta_direction CHECK (
    (kind IN ('grant','refund')   AND delta > 0) OR
    (kind IN ('consume','rollback') AND delta < 0) OR
    (kind = 'adjust') -- adjust may be either direction
  )
);

CREATE UNIQUE INDEX credit_ledger_user_idem_uidx
  ON public.credit_ledger(user_id, idempotency_key);
CREATE INDEX credit_ledger_user_created_idx
  ON public.credit_ledger(user_id, created_at DESC);
CREATE INDEX credit_ledger_source_idx
  ON public.credit_ledger(source, created_at DESC);

ALTER TABLE public.credit_ledger ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users read own ledger" ON public.credit_ledger
  FOR SELECT TO authenticated USING (auth.uid() = user_id);

CREATE POLICY "Admins read all ledger" ON public.credit_ledger
  FOR SELECT TO authenticated USING (has_permission(auth.uid(), 'panel.read.credits'));

CREATE POLICY "Service role manages ledger" ON public.credit_ledger
  FOR ALL TO public
  USING (auth.role() = 'service_role')
  WITH CHECK (auth.role() = 'service_role');

CREATE OR REPLACE FUNCTION public.credit_ledger_immutable()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'credit_ledger is append-only' USING errcode = '42501';
END $$;

CREATE TRIGGER credit_ledger_no_update
  BEFORE UPDATE OR DELETE ON public.credit_ledger
  FOR EACH ROW EXECUTE FUNCTION public.credit_ledger_immutable();

-- ---------- 2) Idempotency keys ----------
CREATE TABLE public.idempotency_keys (
  scope        text NOT NULL,
  key          text NOT NULL,
  user_id      uuid,
  request_hash text,
  status       text NOT NULL DEFAULT 'in_progress'
                CHECK (status IN ('in_progress','succeeded','failed')),
  response     jsonb,
  http_status  integer,
  created_at   timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  expires_at   timestamptz NOT NULL DEFAULT (now() + interval '7 days'),
  PRIMARY KEY (scope, key)
);

CREATE INDEX idempotency_keys_user_idx ON public.idempotency_keys(user_id, created_at DESC);
CREATE INDEX idempotency_keys_expires_idx ON public.idempotency_keys(expires_at);

ALTER TABLE public.idempotency_keys ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Service role manages idempotency" ON public.idempotency_keys
  FOR ALL TO public
  USING (auth.role() = 'service_role')
  WITH CHECK (auth.role() = 'service_role');

-- ---------- 3) Reconciliation failures ----------
CREATE TABLE public.credit_reconciliation_failures (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL,
  ledger_total  integer NOT NULL,
  balance_total integer NOT NULL,
  diff          integer NOT NULL,
  detected_at   timestamptz NOT NULL DEFAULT now(),
  metadata      jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX credit_reconciliation_user_idx
  ON public.credit_reconciliation_failures(user_id, detected_at DESC);

ALTER TABLE public.credit_reconciliation_failures ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins read reconciliation failures"
  ON public.credit_reconciliation_failures
  FOR SELECT TO authenticated
  USING (has_permission(auth.uid(), 'panel.read.credits'));

CREATE POLICY "Service role manages reconciliation failures"
  ON public.credit_reconciliation_failures
  FOR ALL TO public
  USING (auth.role() = 'service_role')
  WITH CHECK (auth.role() = 'service_role');

-- ---------- 4) Helpers ----------

-- Stable, collision-resistant advisory lock from a uuid
CREATE OR REPLACE FUNCTION public._uuid_advisory_key(_id uuid)
RETURNS bigint LANGUAGE sql IMMUTABLE AS $$
  SELECT ('x' || substr(md5(_id::text), 1, 16))::bit(64)::bigint;
$$;

-- ---------- 5) Ledger-aware grant/consume (additive) ----------

CREATE OR REPLACE FUNCTION public.grant_credits_v2(
  _user_id uuid,
  _bucket text,
  _amount integer,
  _source text,
  _reference_id text,
  _idempotency_key text,
  _request_hash text DEFAULT NULL,
  _metadata jsonb DEFAULT '{}'::jsonb
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _existing public.credit_ledger%ROWTYPE;
  _balance public.user_credit_balances%ROWTYPE;
  _total integer;
BEGIN
  IF auth.role() <> 'service_role' THEN
    RAISE EXCEPTION 'forbidden' USING errcode = '42501';
  END IF;
  IF _amount <= 0 THEN
    RETURN jsonb_build_object('error','invalid_amount');
  END IF;
  IF _idempotency_key IS NULL OR length(_idempotency_key) < 8 THEN
    RETURN jsonb_build_object('error','missing_idempotency_key');
  END IF;

  -- Lock FIRST, then check replay (prevents race window)
  PERFORM pg_advisory_xact_lock(public._uuid_advisory_key(_user_id));

  SELECT * INTO _existing FROM public.credit_ledger
   WHERE user_id = _user_id AND idempotency_key = _idempotency_key;
  IF FOUND THEN
    -- Defensive: if same key arrives with a different payload, reject hard
    IF _request_hash IS NOT NULL
       AND _existing.request_hash IS NOT NULL
       AND _existing.request_hash <> _request_hash THEN
      RETURN jsonb_build_object('error','idempotency_key_reuse_with_different_payload');
    END IF;
    RETURN jsonb_build_object('replayed', true, 'delta', _existing.delta,
                              'balance_after', _existing.balance_after);
  END IF;

  PERFORM ensure_credit_balance(_user_id);

  PERFORM public.grant_credits(_user_id, _bucket, _bucket, _amount,
                               _source, _reference_id, _metadata);

  SELECT * INTO _balance FROM public.user_credit_balances WHERE user_id = _user_id;
  _total := _balance.daily_credits + _balance.monthly_credits
          + _balance.bonus_credits + _balance.topup_credits;

  BEGIN
    INSERT INTO public.credit_ledger(user_id, delta, bucket, kind, source,
                                     reference_id, idempotency_key, request_hash,
                                     metadata, balance_after)
    VALUES (_user_id, _amount, _bucket, 'grant', _source,
            _reference_id, _idempotency_key, _request_hash, _metadata, _total);
  EXCEPTION WHEN unique_violation THEN
    -- Concurrent winner already inserted; treat as replay
    SELECT * INTO _existing FROM public.credit_ledger
     WHERE user_id = _user_id AND idempotency_key = _idempotency_key;
    RETURN jsonb_build_object('replayed', true, 'delta', _existing.delta,
                              'balance_after', _existing.balance_after);
  END;

  RETURN jsonb_build_object('result','success','delta',_amount,'balance_after',_total);
END $$;

CREATE OR REPLACE FUNCTION public.consume_credits_v2(
  _user_id uuid,
  _amount integer,
  _source text,
  _reference_id text,
  _idempotency_key text,
  _request_hash text DEFAULT NULL,
  _metadata jsonb DEFAULT '{}'::jsonb
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _existing public.credit_ledger%ROWTYPE;
  _result jsonb;
  _balance public.user_credit_balances%ROWTYPE;
  _total integer;
BEGIN
  IF auth.role() <> 'service_role' THEN
    RAISE EXCEPTION 'forbidden' USING errcode = '42501';
  END IF;
  IF _amount <= 0 THEN
    RETURN jsonb_build_object('error','invalid_amount');
  END IF;
  IF _idempotency_key IS NULL OR length(_idempotency_key) < 8 THEN
    RETURN jsonb_build_object('error','missing_idempotency_key');
  END IF;

  PERFORM pg_advisory_xact_lock(public._uuid_advisory_key(_user_id));

  SELECT * INTO _existing FROM public.credit_ledger
   WHERE user_id = _user_id AND idempotency_key = _idempotency_key;
  IF FOUND THEN
    IF _request_hash IS NOT NULL
       AND _existing.request_hash IS NOT NULL
       AND _existing.request_hash <> _request_hash THEN
      RETURN jsonb_build_object('error','idempotency_key_reuse_with_different_payload');
    END IF;
    RETURN jsonb_build_object('replayed', true, 'delta', _existing.delta,
                              'balance_after', _existing.balance_after);
  END IF;

  _result := public.consume_credits(_user_id, _amount, _source, _reference_id, _metadata);
  IF (_result ->> 'error') IS NOT NULL THEN
    RETURN _result;
  END IF;

  SELECT * INTO _balance FROM public.user_credit_balances WHERE user_id = _user_id;
  _total := _balance.daily_credits + _balance.monthly_credits
          + _balance.bonus_credits + _balance.topup_credits;

  BEGIN
    INSERT INTO public.credit_ledger(user_id, delta, bucket, kind, source,
                                     reference_id, idempotency_key, request_hash,
                                     metadata, balance_after)
    VALUES (_user_id, -_amount, 'mixed', 'consume', _source,
            _reference_id, _idempotency_key, _request_hash, _metadata, _total);
  EXCEPTION WHEN unique_violation THEN
    SELECT * INTO _existing FROM public.credit_ledger
     WHERE user_id = _user_id AND idempotency_key = _idempotency_key;
    RETURN jsonb_build_object('replayed', true, 'delta', _existing.delta,
                              'balance_after', _existing.balance_after);
  END;

  RETURN jsonb_build_object('result','success','delta',-_amount,'balance_after',_total);
END $$;

-- ---------- 6) Read helper ----------
CREATE OR REPLACE FUNCTION public.user_credit_history(_user_id uuid, _limit int DEFAULT 50)
RETURNS SETOF public.credit_ledger
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT * FROM public.credit_ledger
   WHERE user_id = _user_id
     AND (auth.uid() = _user_id OR has_permission(auth.uid(), 'panel.read.credits'))
   ORDER BY created_at DESC
   LIMIT GREATEST(_limit, 1);
$$;

-- ---------- 7) Reconciliation ----------
CREATE OR REPLACE FUNCTION public.reconcile_credit_balances(_limit int DEFAULT 5000)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _checked int := 0;
  _failed  int := 0;
  _row record;
BEGIN
  IF auth.role() <> 'service_role' THEN
    RAISE EXCEPTION 'forbidden' USING errcode = '42501';
  END IF;

  FOR _row IN
    SELECT b.user_id,
           (b.daily_credits + b.monthly_credits + b.bonus_credits + b.topup_credits) AS bal_total,
           COALESCE((SELECT SUM(delta) FROM public.credit_ledger l WHERE l.user_id = b.user_id), 0) AS led_total
      FROM public.user_credit_balances b
      ORDER BY b.updated_at DESC
      LIMIT _limit
  LOOP
    _checked := _checked + 1;
    -- Only flag if the user has any ledger activity at all (skip pre-ledger users)
    IF EXISTS (SELECT 1 FROM public.credit_ledger WHERE user_id = _row.user_id)
       AND _row.bal_total <> _row.led_total THEN
      INSERT INTO public.credit_reconciliation_failures(
        user_id, ledger_total, balance_total, diff, metadata
      ) VALUES (
        _row.user_id, _row.led_total, _row.bal_total,
        _row.bal_total - _row.led_total,
        jsonb_build_object('detected_via','reconcile_credit_balances')
      );
      _failed := _failed + 1;
    END IF;
  END LOOP;

  RETURN jsonb_build_object('checked', _checked, 'failed', _failed);
END $$;

-- ---------- 8) Idempotency cleanup ----------
CREATE OR REPLACE FUNCTION public.cleanup_expired_idempotency_keys()
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _deleted int;
BEGIN
  IF auth.role() <> 'service_role' THEN
    RAISE EXCEPTION 'forbidden' USING errcode = '42501';
  END IF;
  DELETE FROM public.idempotency_keys WHERE expires_at < now();
  GET DIAGNOSTICS _deleted = ROW_COUNT;
  RETURN _deleted;
END $$;

-- ---------- 9) Permissions ----------
INSERT INTO public.role_permissions(role, permission) VALUES
  ('super_admin','panel.read.credits'),
  ('admin','panel.read.credits'),
  ('analyst','panel.read.credits')
ON CONFLICT DO NOTHING;

GRANT EXECUTE ON FUNCTION public.grant_credits_v2 TO service_role;
GRANT EXECUTE ON FUNCTION public.consume_credits_v2 TO service_role;
GRANT EXECUTE ON FUNCTION public.reconcile_credit_balances TO service_role;
GRANT EXECUTE ON FUNCTION public.cleanup_expired_idempotency_keys TO service_role;
GRANT EXECUTE ON FUNCTION public.user_credit_history TO authenticated;
