
-- Ledger-only writer for paths where the balance mutation already happened
-- inside another RPC (e.g. process_google_play_payment).
CREATE OR REPLACE FUNCTION public.record_ledger_entry(
  _user_id uuid,
  _delta integer,
  _bucket text,
  _kind text,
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
  IF _idempotency_key IS NULL OR length(_idempotency_key) < 8 THEN
    RETURN jsonb_build_object('error', 'missing_idempotency_key');
  END IF;
  IF _delta = 0 THEN
    RETURN jsonb_build_object('error', 'invalid_delta');
  END IF;

  PERFORM pg_advisory_xact_lock(public._uuid_advisory_key(_user_id));

  SELECT * INTO _existing FROM public.credit_ledger
   WHERE user_id = _user_id AND idempotency_key = _idempotency_key;
  IF FOUND THEN
    IF _request_hash IS NOT NULL
       AND _existing.request_hash IS NOT NULL
       AND _existing.request_hash <> _request_hash THEN
      RETURN jsonb_build_object('error', 'idempotency_key_reuse_with_different_payload');
    END IF;
    RETURN jsonb_build_object(
      'replayed', true,
      'delta', _existing.delta,
      'balance_after', _existing.balance_after,
      'original_processed_at', _existing.created_at
    );
  END IF;

  PERFORM ensure_credit_balance(_user_id);
  SELECT * INTO _balance FROM public.user_credit_balances WHERE user_id = _user_id;
  _total := _balance.daily_credits + _balance.monthly_credits
          + _balance.bonus_credits + _balance.topup_credits;

  BEGIN
    INSERT INTO public.credit_ledger(user_id, delta, bucket, kind, source,
                                     reference_id, idempotency_key, request_hash,
                                     metadata, balance_after)
    VALUES (_user_id, _delta, _bucket, _kind, _source,
            _reference_id, _idempotency_key, _request_hash, _metadata, _total);
  EXCEPTION WHEN unique_violation THEN
    SELECT * INTO _existing FROM public.credit_ledger
     WHERE user_id = _user_id AND idempotency_key = _idempotency_key;
    RETURN jsonb_build_object(
      'replayed', true,
      'delta', _existing.delta,
      'balance_after', _existing.balance_after,
      'original_processed_at', _existing.created_at
    );
  END;

  RETURN jsonb_build_object('result', 'success', 'delta', _delta, 'balance_after', _total);
END $$;

GRANT EXECUTE ON FUNCTION public.record_ledger_entry TO service_role;

-- Make reconciliation overlap-safe with an advisory lock + statement timeout.
CREATE OR REPLACE FUNCTION public.reconcile_credit_balances(_limit int DEFAULT 5000)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _checked int := 0;
  _failed  int := 0;
  _row record;
  _got_lock boolean;
BEGIN
  IF auth.role() <> 'service_role' THEN
    RAISE EXCEPTION 'forbidden' USING errcode = '42501';
  END IF;

  -- Single-flight: if another reconciliation is running, return immediately.
  _got_lock := pg_try_advisory_xact_lock(hashtext('reconcile_credit_balances'));
  IF NOT _got_lock THEN
    RETURN jsonb_build_object('skipped', true, 'reason', 'already_running');
  END IF;

  PERFORM set_config('statement_timeout', '120000', true);

  FOR _row IN
    SELECT b.user_id,
           (b.daily_credits + b.monthly_credits + b.bonus_credits + b.topup_credits) AS bal_total,
           COALESCE((SELECT SUM(delta) FROM public.credit_ledger l WHERE l.user_id = b.user_id), 0) AS led_total
      FROM public.user_credit_balances b
      ORDER BY b.updated_at DESC
      LIMIT _limit
  LOOP
    _checked := _checked + 1;
    IF EXISTS (SELECT 1 FROM public.credit_ledger WHERE user_id = _row.user_id)
       AND _row.bal_total <> _row.led_total THEN
      INSERT INTO public.credit_reconciliation_failures(
        user_id, ledger_total, balance_total, diff, metadata
      ) VALUES (
        _row.user_id, _row.led_total, _row.bal_total,
        _row.bal_total - _row.led_total,
        jsonb_build_object(
          'detected_via','reconcile_credit_balances',
          'severity', CASE
            WHEN _row.bal_total < 0 THEN 'critical'
            WHEN abs(_row.bal_total - _row.led_total) > 100 THEN 'high'
            ELSE 'low'
          END
        )
      );
      _failed := _failed + 1;
    END IF;
  END LOOP;

  RETURN jsonb_build_object('checked', _checked, 'failed', _failed);
END $$;
